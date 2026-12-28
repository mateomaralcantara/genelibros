import type { ErrorLike } from "../src/lib/error-like.js";
// Pagos de LibroSeller.
//   GET  /api/payments?action=config            → métodos disponibles (con las claves públicas)
//   POST /api/payments?action=paddle-create     → crea el pedido y la transacción de Paddle (usuario)
//   POST /api/payments?action=paddle-confirm    → comprueba el pago en Paddle y entrega (usuario)
//   POST /api/payments?action=paddle-cancel     → da de baja la renovación (usuario)
//   POST /api/payments?action=paddle-manage     → enlace a Paddle para cambiar la tarjeta (usuario)
//   POST /api/payments?action=paddle-webhook    → avisos firmados: cobros, renovaciones, bajas y reembolsos
//   POST /api/payments?action=paypal-create     → crea el pedido y la orden de PayPal (usuario)
//   POST /api/payments?action=paypal-capture    → captura en el servidor y entrega (usuario)
//   POST /api/payments?action=refund            → reembolso total o parcial en PayPal o Paddle (admin)
//   POST /api/payments?action=paypal-webhook    → respaldo firmado por PayPal (cobros y reembolsos)
//
// Un pedido nunca se marca pagado por una redirección del navegador: solo
// cuando el proveedor confirma el cobro (respuesta del servidor o webhook firmado).
// El importe sale del catálogo o de la propuesta editorial, nunca del cliente.

import { createClient } from "@supabase/supabase-js";
import { requireUserOrWorker } from "../src/server/request-auth.js";
import { capturePaypalOrder, createPaypalOrder, paypalConfig, readCapture, readRefundEvent, refundPaypalCapture, verifyPaypalWebhook, PaypalError } from "../src/server/paypal.js";
import { paddleConfig, PaddleError } from "../src/server/paddle.js";
import { cancelSubscription, confirmCheckout, createCheckout, handleNotification, manageSubscription, rawBody, refundOrder } from "../src/server/paddle-payments.js";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
  if (!url || !key) throw Object.assign(new Error("Pagos no configurados en el servidor (falta SUPABASE_SERVICE_ROLE_KEY)."), { statusCode: 500 });
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function body(req: any): any {
  if (req?.body && typeof req.body === "object") return req.body;
  try {
    return JSON.parse(String(req?.body || "{}"));
  } catch {
    return {};
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PURPOSE_BY_KIND: Record<string, string> = { BOOK: "BOOK", CREDIT_PACK: "CREDITS", SUBSCRIPTION: "SUBSCRIPTION" };

async function isAdmin(db: ReturnType<typeof admin>, uid: string): Promise<boolean> {
  const { data } = await db.from("app_roles").select("role").eq("user_id", uid).eq("role", "admin").maybeSingle();
  return Boolean(data);
}

/** En modo de prueba el dinero no es real: solo el administrador puede "comprar". */
async function assertCanPay(db: ReturnType<typeof admin>, env: "sandbox" | "live", uid: string) {
  if (env === "sandbox" && !(await isAdmin(db, uid))) throw Object.assign(new Error("Este método de pago está en pruebas. Elige otro."), { statusCode: 409 });
}

async function paypalEnabled(db: ReturnType<typeof admin>): Promise<boolean> {
  const { data } = await db.from("pricing_settings").select("value").eq("key", "payment_methods").maybeSingle();
  return Boolean((data?.value as Record<string, unknown>)?.paypal_enabled) && Boolean(paypalConfig());
}

async function userId(req: unknown): Promise<string> {
  const p = await requireUserOrWorker(req);
  if (p.kind !== "user") throw Object.assign(new Error("Solo usuarios"), { statusCode: 403 });
  return p.userId;
}

async function handleConfig(req: any, res: any) {
  const cfg = paypalConfig();
  const paddle = paddleConfig();
  let tester = false;
  let methods: Record<string, unknown> = {};
  try {
    const { data } = await admin().from("pricing_settings").select("value").eq("key", "payment_methods").maybeSingle();
    methods = data?.value ?? {};
    if (req.headers?.authorization && (cfg?.env === "sandbox" || paddle?.env === "sandbox")) tester = await isAdmin(admin(), await userId(req));
  } catch {
    // Sin sesión válida no se ofrecen los métodos en pruebas.
  }
  const usable = (on: unknown, c: { env: string } | null) => Boolean(on && c && (c.env === "live" || tester));
  const paypalOn = usable(methods.paypal_enabled, cfg);
  const paddleOn = usable(methods.paddle_enabled, paddle);
  return res.status(200).json({
    paypal: { enabled: paypalOn, clientId: paypalOn ? cfg!.clientId : null, env: cfg?.env ?? null },
    paddle: { enabled: paddleOn, clientToken: paddleOn ? paddle!.clientToken : null, env: paddle?.env ?? null, webhook: Boolean(paddle?.webhookSecret) },
    transfer: { enabled: Boolean(methods.transfer_enabled) },
  });
}

async function handleCreate(req: unknown, res: any) {
  const uid = await userId(req);
  const db = admin();
  const cfg = paypalConfig();
  if (!cfg || !(await paypalEnabled(db))) return res.status(409).json({ error: "PayPal no está activo todavía." });
  await assertCanPay(db, cfg.env, uid);

  const { code, editorialOrderId } = body(req);
  let row: Record<string, any>;
  let description: string;

  if (editorialOrderId) {
    if (!UUID_RE.test(String(editorialOrderId))) return res.status(400).json({ error: "Encargo inválido" });
    const { data: o } = await db.from("editorial_orders").select("*").eq("id", editorialOrderId).maybeSingle();
    if (!o || o.user_id !== uid) return res.status(404).json({ error: "Encargo no encontrado" });
    if (!o.client_approved_at || o.status !== "PENDIENTE_APROBACION") return res.status(409).json({ error: "Primero aprueba la propuesta." });
    if (!(Number(o.proposal_amount) > 0) || String(o.proposal_currency).toUpperCase() !== "USD") {
      return res.status(409).json({ error: "Este encargo no se puede pagar con PayPal (la propuesta no está en USD). Paga por transferencia." });
    }
    row = { purpose: "EDITORIAL_ORDER", reference_id: o.id, amount: Number(o.proposal_amount), currency: "USD" };
    description = `Servicio editorial: ${o.working_title || "encargo"}`;
  } else {
    const { data: c } = await db.from("pricing_catalog").select("*").eq("code", String(code || "")).eq("active", true).maybeSingle();
    if (!c || !PURPOSE_BY_KIND[c.kind] || !(Number(c.price_usd) > 0)) return res.status(404).json({ error: "Producto no disponible" });
    row = { purpose: PURPOSE_BY_KIND[c.kind], amount: Number(c.price_usd), currency: "USD", catalog_code: c.code, credits: c.credits };
    description = `LibroSeller: ${c.name}`;
  }

  const { data: pay, error } = await db
    .from("payment_orders")
    .insert({ ...row, user_id: uid, kind: "ONE_TIME", status: "PENDING", provider: "PAYPAL", idempotency_key: `PAYPAL:${crypto.randomUUID()}` })
    .select("id, amount, currency")
    .single();
  if (error || !pay) throw new Error(`No se pudo crear el pedido: ${error?.message}`);

  const paypalOrderId = await createPaypalOrder(cfg, { paymentOrderId: pay.id, amount: Number(pay.amount), currency: pay.currency, description });
  await db.from("payment_orders").update({ provider_order_id: paypalOrderId, updated_at: new Date().toISOString() }).eq("id", pay.id);
  return res.status(200).json({ paypalOrderId, paymentOrderId: pay.id });
}

async function settle(db: ReturnType<typeof admin>, paymentOrderId: string, capture: ReturnType<typeof readCapture>) {
  if (!capture.completed || !capture.captureId || capture.amount == null || !capture.currency) return "PENDING";
  const { data, error } = await db.rpc("record_provider_payment", {
    p_payment_id: paymentOrderId,
    p_provider: "PAYPAL",
    p_transaction_id: capture.captureId,
    p_amount: capture.amount,
    p_currency: capture.currency,
    p_raw: capture.raw,
  });
  if (error) throw new Error(`No se pudo registrar el pago: ${error.message}`);
  return String(data || "PAID");
}

async function handleCapture(req: unknown, res: any) {
  const uid = await userId(req);
  const db = admin();
  const cfg = paypalConfig();
  if (!cfg) return res.status(409).json({ error: "PayPal no está configurado." });
  const { paypalOrderId } = body(req);
  if (!paypalOrderId || typeof paypalOrderId !== "string") return res.status(400).json({ error: "Falta la orden de PayPal" });

  const { data: pay } = await db.from("payment_orders").select("id, user_id, status").eq("provider", "PAYPAL").eq("provider_order_id", paypalOrderId).maybeSingle();
  if (!pay || pay.user_id !== uid) return res.status(404).json({ error: "Pedido no encontrado" });
  if (pay.status === "PAID") return res.status(200).json({ status: "PAID" });

  const capture = await capturePaypalOrder(cfg, paypalOrderId);
  if (capture.customId && capture.customId !== pay.id) return res.status(409).json({ error: "La orden de PayPal no corresponde a este pedido." });
  const status = await settle(db, pay.id, capture);
  return res.status(200).json({ status });
}

async function recordRefund(db: ReturnType<typeof admin>, orderId: string, r: { refundId: string; amount: number; currency: string }, actor: string | null, raw: unknown): Promise<string> {
  const { data, error } = await db.rpc("apply_payment_refund", {
    p_payment_id: orderId,
    p_provider: "PAYPAL",
    p_refund_id: r.refundId,
    p_amount: r.amount,
    p_currency: r.currency,
    p_actor: actor,
    p_raw: raw,
  });
  if (error) throw new Error(`No se pudo registrar el reembolso ${r.refundId}: ${error.message}`);
  return String(data);
}

async function handleRefund(req: unknown, res: any) {
  const uid = await userId(req);
  const db = admin();
  if (!(await isAdmin(db, uid))) return res.status(403).json({ error: "Solo un administrador puede reembolsar." });

  const { paymentOrderId, amount: rawAmount } = body(req);
  if (!UUID_RE.test(String(paymentOrderId || ""))) return res.status(400).json({ error: "Pedido inválido" });
  // Falla aquí, antes de mover dinero, si falta la migración 20261123.
  const { data: pay, error } = await db.from("payment_orders").select("id, status, amount, currency, provider, refunded_amount").eq("id", paymentOrderId).maybeSingle();
  if (error) throw new Error(`No se pudo leer el pedido (¿migración 20261123 aplicada?): ${error.message}`);
  if (!pay || !["PAYPAL", "PADDLE"].includes(pay.provider)) return res.status(404).json({ error: "Pedido no encontrado" });
  if (!["PAID", "PARTIALLY_REFUNDED"].includes(pay.status)) return res.status(409).json({ error: "Este pedido no se puede reembolsar." });

  const refunded = Number(pay.refunded_amount) || 0;
  const left = Math.round((Number(pay.amount) - refunded) * 100) / 100;
  const amount = rawAmount == null ? left : Math.round(Number(rawAmount) * 100) / 100;
  if (!(amount > 0) || amount > left) return res.status(400).json({ error: `El importe debe estar entre 0.01 y ${left.toFixed(2)}.` });

  const { data: charge } = await db.from("payment_transactions").select("provider_transaction_id").eq("payment_order_id", pay.id).eq("provider", pay.provider).eq("kind", "CHARGE").maybeSingle();
  if (!charge) return res.status(409).json({ error: "No consta el cobro de este pedido." });

  if (pay.provider === "PADDLE") {
    const paddle = paddleConfig();
    if (!paddle) return res.status(409).json({ error: "Paddle no está configurado." });
    return res.status(200).json({ status: await refundOrder(db, paddle, uid, pay, amount, charge.provider_transaction_id) });
  }
  const cfg = paypalConfig();
  if (!cfg) return res.status(409).json({ error: "PayPal no está configurado." });

  const refund = await refundPaypalCapture(cfg, {
    captureId: charge.provider_transaction_id,
    amount,
    currency: pay.currency,
    requestId: `refund-${pay.id}-${Math.round(refunded * 100)}-${Math.round(amount * 100)}`,
  });
  // Pendiente en PayPal: lo registra el webhook cuando se complete.
  if (!refund.completed) return res.status(200).json({ status: "PENDING" });
  const status = await recordRefund(db, pay.id, { refundId: refund.id, amount, currency: pay.currency }, uid, { source: "admin" });
  return res.status(200).json({ status });
}

async function handleWebhook(req: any, res: any) {
  const cfg = paypalConfig();
  if (!cfg) return res.status(200).json({ ignored: true });
  const event = body(req);
  const ok = await verifyPaypalWebhook(cfg, req.headers || {}, event);
  if (!ok) return res.status(400).json({ error: "Firma inválida" });

  if (event?.event_type === "PAYMENT.CAPTURE.COMPLETED") {
    const r = event.resource || {};
    const paymentOrderId = String(r.custom_id || "");
    if (UUID_RE.test(paymentOrderId)) {
      const db = admin();
      await settle(db, paymentOrderId, {
        completed: r.status === "COMPLETED",
        captureId: r.id ?? null,
        amount: r.amount?.value != null ? Number(r.amount.value) : null,
        currency: r.amount?.currency_code ?? null,
        customId: paymentOrderId,
        raw: { webhook_event_id: event.id, capture_status: r.status },
      });
    }
  }
  if (event?.event_type === "PAYMENT.CAPTURE.REFUNDED" || event?.event_type === "PAYMENT.CAPTURE.REVERSED") {
    const refund = readRefundEvent(event.resource);
    if (refund?.captureId) {
      const db = admin();
      const { data: charge, error } = await db.from("payment_transactions").select("payment_order_id").eq("provider", "PAYPAL").eq("kind", "CHARGE").eq("provider_transaction_id", refund.captureId).maybeSingle();
      if (error) throw new Error(`No se pudo buscar el cobro: ${error.message}`); // 500: PayPal reintenta
      if (charge) await recordRefund(db, charge.payment_order_id, refund, null, { webhook_event_id: event.id, event_type: event.event_type });
    }
  }
  return res.status(200).json({ received: true });
}

async function handlePaddle(action: string, req: any, res: any) {
  const cfg = paddleConfig();
  if (action === "paddle-webhook") {
    if (!cfg) return res.status(503).json({ error: "Paddle no está configurado." });
    const ok = await handleNotification(admin, cfg, String(req.headers?.["paddle-signature"] ?? ""), await rawBody(req));
    return ok ? res.status(200).json({ received: true }) : res.status(400).json({ error: "Firma inválida" });
  }
  const uid = await userId(req);
  const db = admin();
  if (!cfg) return res.status(409).json({ error: "Paddle no está configurado." });
  const b = body(req);
  if (action === "paddle-confirm") return res.status(200).json(await confirmCheckout(db, cfg, uid, b.transactionId));
  if (action === "paddle-cancel") return res.status(200).json(await cancelSubscription(db, cfg, uid, b.subscriptionId));
  if (action === "paddle-manage") return res.status(200).json(await manageSubscription(db, cfg, uid, b.subscriptionId));
  if (action !== "paddle-create") return res.status(404).json({ error: "Acción desconocida" });
  const { data } = await db.from("pricing_settings").select("value").eq("key", "payment_methods").maybeSingle();
  if (!(data?.value as Record<string, unknown>)?.paddle_enabled) return res.status(409).json({ error: "El pago con tarjeta no está activo todavía." });
  await assertCanPay(db, cfg.env, uid);
  return res.status(200).json(await createCheckout(db, cfg, uid, b.code));
}

export default async function handler(req: any, res: any) {
  const action = String(req?.query?.action || "");
  try {
    if (action === "config" && req.method === "GET") return await handleConfig(req, res);
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    if (action === "paypal-create") return await handleCreate(req, res);
    if (action === "paypal-capture") return await handleCapture(req, res);
    if (action.startsWith("paddle-")) return await handlePaddle(action, req, res);
    if (action === "refund" || action === "paypal-refund") return await handleRefund(req, res);
    if (action === "paypal-webhook") return await handleWebhook(req, res);
    return res.status(404).json({ error: "Acción desconocida" });
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    const status = Number(error?.statusCode) || (error instanceof PaypalError || error instanceof PaddleError ? 502 : 500);
    console.error("[payments]", action, error?.message, error instanceof PaypalError || error instanceof PaddleError ? error.details : "");
    return res.status(status).json({ error: error?.message || "Error en el pago" });
  }
}
