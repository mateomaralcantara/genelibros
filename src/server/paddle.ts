// Cliente mínimo de Paddle Billing (transacciones, suscripciones, reembolsos y avisos).
// Formatos tomados del SDK oficial (@paddle/paddle-node-sdk 3.13).
//
// Variables de entorno (Vercel):
//   PADDLE_API_KEY         — clave de API (servidor)
//   PADDLE_CLIENT_TOKEN    — token del navegador: test_… (pruebas) o live_… (real).
//                            Decide el entorno; la clave de API debe ser del mismo.
//   PADDLE_WEBHOOK_SECRET  — secreto del destino de notificaciones
//   PADDLE_TAX_CATEGORY    — opcional; por defecto "standard"

import { createHmac, timingSafeEqual } from "node:crypto";

export type PaddleConfig = { apiKey: string; clientToken: string; webhookSecret: string; taxCategory: string; env: "sandbox" | "live" };
type FetchLike = typeof fetch;

export function paddleConfig(env: Record<string, string | undefined> = process.env): PaddleConfig | null {
  const get = (name: string) => String(env[name] || "").trim();
  const apiKey = get("PADDLE_API_KEY");
  const clientToken = get("PADDLE_CLIENT_TOKEN");
  if (!apiKey || !clientToken) return null;
  return {
    apiKey,
    clientToken,
    webhookSecret: get("PADDLE_WEBHOOK_SECRET"),
    taxCategory: get("PADDLE_TAX_CATEGORY") || "standard",
    env: clientToken.startsWith("live_") ? "live" : "sandbox",
  };
}

export class PaddleError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

async function call(cfg: PaddleConfig, method: string, path: string, body: unknown, f: FetchLike): Promise<any> {
  const base = cfg.env === "live" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";
  const res = await f(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}`, "Paddle-Version": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.data) {
    const code = json?.error?.code;
    const text = res.status === 401 || res.status === 403 ? "Paddle rechazó las credenciales (¿la clave y el token son del mismo entorno?)" : json?.error?.detail || `Paddle respondió ${res.status}`;
    throw new PaddleError([text, code && `(código ${code})`].filter(Boolean).join(" "), res.status, json?.error);
  }
  return json.data;
}

export const toCents = (amount: number) => Math.round(amount * 100);
const seg = encodeURIComponent;

export type PaddleItem = { name: string; amount: number; interval: "month" | "year" | null };

/** Crea la transacción que se paga en la ventana de Paddle. El precio incluye impuestos. */
export async function createPaddleTransaction(cfg: PaddleConfig, input: PaddleItem & { paymentOrderId: string }, f: FetchLike = fetch): Promise<string> {
  const data = await call(cfg, "POST", "/transactions", {
    items: [
      {
        quantity: 1,
        price: {
          name: input.name.slice(0, 50),
          description: input.name.slice(0, 200),
          unit_price: { amount: String(toCents(input.amount)), currency_code: "USD" },
          billing_cycle: input.interval ? { interval: input.interval, frequency: 1 } : null,
          tax_mode: "internal",
          quantity: { minimum: 1, maximum: 1 },
          product: { name: input.name.slice(0, 200), tax_category: cfg.taxCategory },
        },
      },
    ],
    currency_code: "USD",
    collection_mode: "automatic",
    custom_data: { payment_order_id: input.paymentOrderId },
  }, f);
  return data.id as string;
}

export const getPaddleTransaction = (cfg: PaddleConfig, id: string, f: FetchLike = fetch) => call(cfg, "GET", `/transactions/${seg(id)}`, undefined, f);
export const getPaddleSubscription = (cfg: PaddleConfig, id: string, f: FetchLike = fetch) => call(cfg, "GET", `/subscriptions/${seg(id)}`, undefined, f);

export const cancelPaddleSubscription = (cfg: PaddleConfig, id: string, now: boolean, f: FetchLike = fetch) =>
  call(cfg, "POST", `/subscriptions/${seg(id)}/cancel`, { effective_from: now ? "immediately" : "next_billing_period" }, f);

/** Página de Paddle donde el cliente cambia su tarjeta y ve sus facturas. */
export async function paddlePortalUrl(cfg: PaddleConfig, customerId: string, subscriptionId: string, f: FetchLike = fetch): Promise<string> {
  const data = await call(cfg, "POST", `/customers/${seg(customerId)}/portal-sessions`, { subscription_ids: [subscriptionId] }, f);
  return data.urls.general.overview as string;
}

/** Pide un reembolso. `cents` va en la moneda cobrada; null = todo. Paddle puede dejarlo pendiente de aprobar. */
export async function refundPaddleTransaction(cfg: PaddleConfig, input: { transaction: any; cents: number | null }, f: FetchLike = fetch): Promise<any> {
  const common = { action: "refund", transaction_id: input.transaction.id, reason: "Reembolso solicitado al equipo" };
  if (input.cents == null) return call(cfg, "POST", "/adjustments", { ...common, type: "full" }, f);
  const itemId = input.transaction.details?.line_items?.[0]?.id;
  if (!itemId) throw new PaddleError("Paddle no devolvió el detalle del cobro.", 502);
  return call(cfg, "POST", "/adjustments", { ...common, type: "partial", tax_mode: "internal", items: [{ item_id: itemId, type: "partial", amount: String(input.cents) }] }, f);
}

export type PaddleCharge = { id: string; completed: boolean; subscriptionId: string | null; origin: string; priceUsd: number | null; raw: { charged_cents: number; charged_currency: string } };

/**
 * Datos del cobro. `priceUsd` es el precio en dólares fijado por el servidor,
 * aunque el comprador pague en su moneda; null si los artículos no son los esperados.
 */
export function readCharge(t: any): PaddleCharge {
  const item = t?.items?.length === 1 ? t.items[0] : null;
  const price = item?.quantity === 1 && item.price?.unit_price?.currency_code === "USD" ? Number(item.price.unit_price.amount) / 100 : NaN;
  const totals = t?.details?.totals;
  return {
    id: String(t?.id ?? ""),
    completed: t?.status === "completed",
    subscriptionId: t?.subscription_id ?? null,
    origin: String(t?.origin ?? ""),
    priceUsd: price > 0 ? price : null,
    raw: { charged_cents: Number(totals?.grand_total ?? 0), charged_currency: String(totals?.currency_code ?? t?.currency_code ?? "") },
  };
}

/** Parte del pedido (en su moneda) que corresponde a lo devuelto por Paddle. */
export function refundShare(order: { amount: number; refunded: number }, chargedCents: number, refundCents: number): number {
  const left = Math.round((order.amount - order.refunded) * 100) / 100;
  if (!(chargedCents > 0) || !(refundCents > 0)) return 0;
  return Math.min(left, Math.round((order.amount * refundCents * 100) / chargedCents) / 100);
}

/** Verifica la cabecera Paddle-Signature ("ts=…;h1=…") sobre el cuerpo tal como llegó. */
export function verifyPaddleSignature(secret: string, header: string, rawBody: string, now = Date.now()): boolean {
  if (!secret) return false;
  const parts = header.split(";").map((p) => p.trim().split("="));
  const ts = parts.find(([k]) => k === "ts")?.[1] ?? "";
  if (!/^\d+$/.test(ts) || Math.abs(now - Number(ts) * 1000) > 5 * 60_000) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest("hex"));
  // Al rotar el secreto llegan varias firmas.
  return parts.some(([k, v]) => k === "h1" && v?.length === expected.length && timingSafeEqual(Buffer.from(v), expected));
}
