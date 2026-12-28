// Cobros con Paddle: compra, renovación, baja, reembolso y avisos.
// Lo usa api/payments.ts. Nada se entrega por lo que diga el navegador: solo
// por la transacción que devuelve Paddle o por un aviso con firma válida.

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  cancelPaddleSubscription,
  createPaddleTransaction,
  getPaddleSubscription,
  getPaddleTransaction,
  paddlePortalUrl,
  readCharge,
  refundPaddleTransaction,
  refundShare,
  toCents,
  verifyPaddleSignature,
  type PaddleConfig,
} from "./paddle.js";

type Db = SupabaseClient<any, any, any>;
const httpError = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });
const PURPOSE: Record<string, string> = { BOOK: "BOOK", CREDIT_PACK: "CREDITS", SUBSCRIPTION: "SUBSCRIPTION" };

async function rpc(db: Db, name: string, args: Record<string, unknown>): Promise<any> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
}

async function one(db: Db, table: string, match: Record<string, unknown>): Promise<any> {
  const { data, error } = await db.from(table).select("*").match(match).maybeSingle();
  if (error) throw new Error(`No se pudo leer ${table} (¿migración 20261230 aplicada?): ${error.message}`);
  return data;
}

export async function createCheckout(db: Db, cfg: PaddleConfig, uid: string, code: unknown) {
  const c = await one(db, "pricing_catalog", { code: String(code || ""), active: true });
  if (!c || !PURPOSE[c.kind] || !(Number(c.price_usd) > 0)) throw httpError(404, "Producto no disponible");
  const subscription = c.kind === "SUBSCRIPTION";
  if (subscription) {
    const { data, error } = await db.from("payment_subscriptions").select("id").eq("user_id", uid).in("status", ["active", "trialing", "past_due", "paused"]).is("cancel_at", null).limit(1);
    if (error) throw new Error(`No se pudieron leer las suscripciones (¿migración 20261230 aplicada?): ${error.message}`);
    if (data?.length) throw httpError(409, "Ya tienes una suscripción activa. Para cambiar de plan, cancela la actual en «Mis pagos» y contrata la nueva.");
  }
  const { data: pay, error } = await db
    .from("payment_orders")
    .insert({ user_id: uid, purpose: PURPOSE[c.kind], kind: subscription ? "RECURRING" : "ONE_TIME", amount: Number(c.price_usd), currency: "USD", status: "PENDING", provider: "PADDLE", catalog_code: c.code, credits: c.credits, idempotency_key: `PADDLE:${crypto.randomUUID()}` })
    .select("id")
    .single();
  if (error || !pay) throw new Error(`No se pudo crear el pedido: ${error?.message}`);
  const transactionId = await createPaddleTransaction(cfg, {
    paymentOrderId: pay.id,
    name: `GeneLibros: ${c.name}`,
    amount: Number(c.price_usd),
    interval: subscription ? (c.billing_interval === "year" ? "year" : "month") : null,
  });
  const { error: linkError } = await db.from("payment_orders").update({ provider_order_id: transactionId }).eq("id", pay.id);
  if (linkError) throw new Error(`No se pudo guardar la transacción: ${linkError.message}`); // sin este enlace no se podría entregar
  return { transactionId };
}

/** Guarda la suscripción. `paymentId` solo hace falta la primera vez. */
async function syncSubscription(db: Db, s: any, paymentId: string | null): Promise<boolean> {
  return rpc(db, "sync_provider_subscription", {
    p_provider: "PADDLE",
    p_subscription_id: s.id,
    p_payment_id: paymentId,
    p_customer_id: s.customer_id ?? null,
    p_status: s.status,
    p_period_end: s.current_billing_period?.ends_at ?? null,
    p_cancel_at: s.scheduled_change?.action === "cancel" ? s.scheduled_change.effective_at : null,
    p_updated_at: s.updated_at,
  });
}

/** Registra un cobro completado (primera compra o renovación). Repetirlo no entrega dos veces. */
async function settle(db: Db, cfg: PaddleConfig, transaction: any): Promise<"PAID" | "PENDING"> {
  const charge = readCharge(transaction);
  if (!charge.completed) return "PENDING";
  const order = await one(db, "payment_orders", { provider: "PADDLE", provider_order_id: charge.id });
  if (!order) {
    if (charge.origin !== "subscription_recurring" || !charge.subscriptionId) return "PENDING"; // no es de esta web
    if (charge.priceUsd == null) throw new Error(`Renovación ${charge.id} con artículos inesperados`);
    const known = await one(db, "payment_subscriptions", { provider: "PADDLE", provider_subscription_id: charge.subscriptionId });
    if (!known) throw new Error(`Renovación ${charge.id} de una suscripción aún desconocida`); // 500: Paddle reintenta
    await rpc(db, "record_subscription_renewal", { p_provider: "PADDLE", p_subscription_id: charge.subscriptionId, p_transaction_id: charge.id, p_amount: charge.priceUsd, p_currency: "USD", p_raw: charge.raw });
    return "PAID";
  }
  if (charge.priceUsd == null || toCents(charge.priceUsd) !== toCents(Number(order.amount))) throw httpError(409, "El cobro no coincide con el pedido. Escríbenos y lo revisamos.");
  await rpc(db, "record_provider_payment", { p_payment_id: order.id, p_provider: "PADDLE", p_transaction_id: charge.id, p_amount: Number(order.amount), p_currency: order.currency, p_raw: charge.raw });
  // Las renovaciones repetidas ya tienen su suscripción guardada.
  if (charge.subscriptionId && charge.origin !== "subscription_recurring") await syncSubscription(db, await getPaddleSubscription(cfg, charge.subscriptionId), order.id);
  return "PAID";
}

/** El navegador avisa de que terminó: se comprueba en Paddle. */
export async function confirmCheckout(db: Db, cfg: PaddleConfig, uid: string, transactionId: unknown) {
  if (typeof transactionId !== "string" || !/^txn_\w+$/.test(transactionId)) throw httpError(400, "Transacción inválida");
  const order = await one(db, "payment_orders", { provider: "PADDLE", provider_order_id: transactionId });
  if (!order || order.user_id !== uid) throw httpError(404, "Pedido no encontrado");
  if (order.status === "PAID") return { status: "PAID" };
  return { status: await settle(db, cfg, await getPaddleTransaction(cfg, transactionId)) };
}

async function ownSubscription(db: Db, uid: string, id: unknown) {
  const s = await one(db, "payment_subscriptions", { provider: "PADDLE", provider_subscription_id: String(id || "") });
  if (!s || s.user_id !== uid) throw httpError(404, "Suscripción no encontrada");
  return s;
}

export async function cancelSubscription(db: Db, cfg: PaddleConfig, uid: string, id: unknown) {
  const s = await ownSubscription(db, uid, id);
  if (s.status === "canceled" || s.cancel_at) return { cancelAt: s.cancel_at };
  // Con un cobro pendiente no hay periodo pagado que respetar.
  const updated = await cancelPaddleSubscription(cfg, s.provider_subscription_id, s.status !== "active");
  await syncSubscription(db, updated, null);
  return { cancelAt: updated.scheduled_change?.effective_at ?? null };
}

export async function manageSubscription(db: Db, cfg: PaddleConfig, uid: string, id: unknown) {
  const s = await ownSubscription(db, uid, id);
  if (!s.provider_customer_id) throw httpError(409, "Paddle aún no terminó de crear la suscripción. Prueba en un minuto.");
  return { url: await paddlePortalUrl(cfg, s.provider_customer_id, s.provider_subscription_id) };
}

/** Registra un ajuste de Paddle si ya devolvió el dinero (reembolso aprobado o contracargo). */
async function recordAdjustment(db: Db, a: any, actor: string | null): Promise<string> {
  if (a?.status !== "approved" || !["refund", "chargeback"].includes(a.action)) return "PENDING";
  const charge = await one(db, "payment_transactions", { provider: "PADDLE", kind: "CHARGE", provider_transaction_id: a.transaction_id });
  if (!charge) {
    // ¿Es de un pedido nuestro cuyo cobro aún no llegó? Entonces Paddle debe reintentar.
    if (await one(db, "payment_orders", { provider: "PADDLE", provider_order_id: a.transaction_id })) throw new Error(`Ajuste ${a.id} anterior a su cobro`);
    return "IGNORED";
  }
  const order = await one(db, "payment_orders", { id: charge.payment_order_id });
  const done = await one(db, "payment_transactions", { provider: "PADDLE", kind: "REFUND", provider_transaction_id: a.id });
  if (done) return order.status;
  const state = { amount: Number(order.amount), refunded: Number(order.refunded_amount) || 0 };
  const amount = a.type === "full" ? Math.round((state.amount - state.refunded) * 100) / 100 : refundShare(state, Number(charge.raw?.charged_cents), Number(a.totals?.total));
  if (!(amount > 0)) return order.status;
  return rpc(db, "apply_payment_refund", { p_payment_id: order.id, p_provider: "PADDLE", p_refund_id: a.id, p_amount: amount, p_currency: order.currency, p_actor: actor, p_raw: { action: a.action, currency: a.currency_code, total_cents: a.totals?.total } });
}

/** Admin: pide el reembolso de `amount` (USD del pedido). `full` = todo lo que queda y nada devuelto antes. */
export async function refundOrder(db: Db, cfg: PaddleConfig, actor: string, order: any, amount: number, transactionId: string) {
  const transaction = await getPaddleTransaction(cfg, transactionId);
  const total = Number(order.amount);
  const full = !(Number(order.refunded_amount) > 0) && toCents(amount) === toCents(total);
  const cents = full ? null : Math.round((readCharge(transaction).raw.charged_cents * amount) / total);
  return recordAdjustment(db, await refundPaddleTransaction(cfg, { transaction, cents }), actor);
}

/** Cuerpo tal como llegó: la firma se calcula sobre él. */
export async function rawBody(req: any): Promise<string> {
  if (typeof req?.on !== "function") return typeof req?.body === "string" ? req.body : JSON.stringify(req?.body ?? {});
  // Vercel repone el cuerpo solo para los eventos "data" y "end".
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer | string) => chunks.push(Buffer.from(c)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export async function handleNotification(db: () => Db, cfg: PaddleConfig, signature: string, raw: string): Promise<boolean> {
  if (!verifyPaddleSignature(cfg.webhookSecret, signature, raw)) return false;
  const event = JSON.parse(raw);
  const type = String(event?.event_type || "");
  if (type === "transaction.completed") await settle(db(), cfg, event.data);
  else if (type === "adjustment.created" || type === "adjustment.updated") await recordAdjustment(db(), event.data, null);
  else if (type.startsWith("subscription.")) {
    const order = event.data.transaction_id ? await one(db(), "payment_orders", { provider: "PADDLE", provider_order_id: event.data.transaction_id }) : null;
    // Si aún no se conoce, la creará transaction.completed con su estado al día.
    await syncSubscription(db(), event.data, order?.id ?? null);
  }
  return true;
}
