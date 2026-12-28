import { createHmac } from "node:crypto";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, any>;
const db = vi.hoisted(() => ({ t: {} as Record<string, any[]>, rpc: [] as any[], user: "u1" }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      let rows = (db.t[table] ??= []);
      let patch: Row | null = null;
      const keep = (f: (r: Row) => boolean) => ((rows = rows.filter(f)), q);
      const end = () => (patch && rows.forEach((r) => Object.assign(r, patch)), rows);
      const q: any = {
        select: () => q,
        limit: () => q,
        eq: (k: string, v: unknown) => keep((r) => r[k] === v),
        match: (m: Row) => keep((r) => Object.entries(m).every(([k, v]) => r[k] === v)),
        in: (k: string, v: unknown[]) => keep((r) => v.includes(r[k])),
        is: (k: string, v: unknown) => keep((r) => (r[k] ?? null) === v),
        insert: (r: Row) => { const row = { id: "44444444-4444-4444-8444-444444444444", ...r }; db.t[table].push(row); rows = [row]; return q; },
        update: (p: Row) => ((patch = p), q),
        maybeSingle: async () => ({ data: end()[0] ?? null, error: null }),
        single: async () => ({ data: end()[0] ?? null, error: null }),
        then: (ok: any) => ok({ data: end(), error: null }),
      };
      return q;
    },
    rpc: async (name: string, args: any) => (db.rpc.push({ name, args }), { data: name === "apply_payment_refund" ? "PARTIALLY_REFUNDED" : true, error: null }),
  }),
}));
vi.mock("../../src/server/request-auth.js", () => ({ requireUserOrWorker: async () => ({ kind: "user", userId: db.user }) }));

import handler from "../../api/payments";
import { paddleConfig, readCharge, refundShare, verifyPaddleSignature } from "../../src/server/paddle";

const SECRET = "pdl_ntfset_x";
const txn = (o: Row = {}) => ({
  id: "txn_1", status: "completed", origin: "api", subscription_id: null, currency_code: "USD",
  items: [{ quantity: 1, price: { unit_price: { amount: "2500", currency_code: "USD" } } }],
  details: { totals: { grand_total: "2500", currency_code: "USD" }, line_items: [{ id: "txnitm_1" }] }, ...o,
});
const SUB = { id: "sub_1", customer_id: "ctm_1", status: "active", current_billing_period: { ends_at: "2027-01-28T00:00:00Z" }, scheduled_change: null, updated_at: "2026-12-28T00:00:00Z" };
const order = (o: Row = {}) => ({ id: "o1", user_id: "u1", provider: "PADDLE", provider_order_id: "txn_1", status: "PENDING", amount: "25.00", refunded_amount: "0", currency: "USD", ...o });
let api: Array<{ method: string; path: string; body: any }>;
let answers: Record<string, any>;

const response = () => ({ code: 0, body: null as any, status(c: number) { this.code = c; return this; }, json(b: unknown) { this.body = b; return this; } });
async function call(action: string, body: unknown, headers: Row = {}, method = "POST") {
  const res = response();
  await handler({ method, query: { action }, headers, body }, res);
  return res;
}
/** Aviso firmado, con el cuerpo como flujo (así llega en Vercel). */
async function notify(event_type: string, data: unknown, secret = SECRET) {
  const raw = `${JSON.stringify({ event_type, data }, null, 1)}\n`;
  const ts = Math.floor(Date.now() / 1000);
  const req: any = new PassThrough();
  req.end(raw);
  Object.assign(req, { method: "POST", query: { action: "paddle-webhook" }, body: JSON.parse(raw), headers: { "paddle-signature": `ts=${ts};h1=${createHmac("sha256", secret).update(`${ts}:${raw}`).digest("hex")}` } });
  const res = response();
  await handler(req, res);
  return res;
}

beforeEach(() => {
  db.user = "u1";
  db.rpc = [];
  db.t = {
    pricing_settings: [{ key: "payment_methods", value: { paddle_enabled: true } }],
    pricing_catalog: [
      { code: "SUB", kind: "SUBSCRIPTION", name: "Autor inicial", price_usd: "25.00", credits: 300, billing_interval: "month", active: true },
      { code: "PACK", kind: "CREDIT_PACK", name: "100 créditos", price_usd: "10.00", credits: 100, active: true },
      { code: "D", kind: "EDITORIAL_TIER", name: "Guía", price_usd: "100", active: true },
    ],
    app_roles: [{ user_id: "admin", role: "admin" }],
  };
  api = [];
  answers = { "POST /transactions": { id: "txn_1" }, "GET /transactions/txn_1": txn(), "GET /subscriptions/sub_1": SUB };
  for (const [k, v] of Object.entries({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", PADDLE_API_KEY: "key", PADDLE_CLIENT_TOKEN: "live_abc", PADDLE_WEBHOOK_SECRET: SECRET })) vi.stubEnv(k, v);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
    const u = new URL(url);
    api.push({ method: init.method, path: u.host + u.pathname, body: init.body && JSON.parse(init.body) });
    const data = answers[`${init.method} ${u.pathname}`];
    return new Response(JSON.stringify(data ? { data } : { error: { code: "not_found", detail: "No existe" } }), { status: data ? 200 : 404 });
  }));
});

describe("piezas", () => {
  it("el token decide el entorno; sin claves no hay Paddle", () => {
    expect(paddleConfig({ PADDLE_API_KEY: "a" })).toBeNull();
    expect(paddleConfig({ PADDLE_API_KEY: "a", PADDLE_CLIENT_TOKEN: "test_1" })?.env).toBe("sandbox");
    expect(paddleConfig({ PADDLE_API_KEY: "a", PADDLE_CLIENT_TOKEN: "live_1" })?.env).toBe("live");
  });
  it("firma: cuerpo exacto, secreto y hora", () => {
    const sign = (ts: number, s = SECRET) => `ts=${ts};h1=${createHmac("sha256", s).update(`${ts}:{"a":1}`).digest("hex")}`;
    const now = 1_800_000_000;
    expect(verifyPaddleSignature(SECRET, sign(now), '{"a":1}', now * 1000)).toBe(true);
    expect(verifyPaddleSignature(SECRET, `${sign(now, "viejo")};h1=${sign(now).split("h1=")[1]}`, '{"a":1}', now * 1000)).toBe(true);
    expect(verifyPaddleSignature(SECRET, sign(now), '{"a": 1}', now * 1000)).toBe(false);
    expect(verifyPaddleSignature(SECRET, sign(now), '{"a":1}', (now + 301) * 1000)).toBe(false);
    expect(verifyPaddleSignature(SECRET, "", "", now * 1000)).toBe(false);
    expect(verifyPaddleSignature("", sign(now, ""), '{"a":1}', now * 1000)).toBe(false);
  });
  it("reembolso proporcional aunque se cobrara en otra moneda", () => {
    expect(refundShare({ amount: 25, refunded: 0 }, 150000, 75000)).toBe(12.5);
    expect(refundShare({ amount: 25, refunded: 20 }, 2500, 2500)).toBe(5);
    expect(refundShare({ amount: 25, refunded: 0 }, 0, 100)).toBe(0);
    expect(readCharge(txn({ items: [] })).priceUsd).toBeNull();
  });
});

describe("comprar", () => {
  it("el precio sale del catálogo y la suscripción se renueva cada mes", async () => {
    const r = await call("paddle-create", { code: "SUB", amount: 1 });
    expect(r).toMatchObject({ code: 200, body: { transactionId: "txn_1" } });
    expect(api[0]).toMatchObject({ path: "api.paddle.com/transactions" });
    expect(api[0].body.items[0].price).toMatchObject({ unit_price: { amount: "2500", currency_code: "USD" }, billing_cycle: { interval: "month", frequency: 1 }, tax_mode: "internal" });
    expect(db.t.payment_orders[0]).toMatchObject({ user_id: "u1", amount: 25, kind: "RECURRING", provider_order_id: "txn_1", credits: 300 });
  });
  it("los créditos son pago único y el servicio editorial no se vende por Paddle", async () => {
    await call("paddle-create", { code: "PACK" });
    expect(api[0].body.items[0].price.billing_cycle).toBeNull();
    expect((await call("paddle-create", { code: "D" })).code).toBe(404);
  });
  it("no deja dos suscripciones a la vez, salvo que la anterior ya esté de baja", async () => {
    db.t.payment_subscriptions = [{ id: "s", user_id: "u1", status: "active", cancel_at: null }];
    expect((await call("paddle-create", { code: "SUB" })).code).toBe(409);
    db.t.payment_subscriptions[0].cancel_at = "2027-01-28";
    expect((await call("paddle-create", { code: "SUB" })).code).toBe(200);
  });
  it("en modo de prueba solo compra el administrador", async () => {
    vi.stubEnv("PADDLE_CLIENT_TOKEN", "test_abc");
    expect((await call("paddle-create", { code: "PACK" })).code).toBe(409);
    expect((await call("config", undefined, { authorization: "Bearer x" }, "GET")).body.paddle).toMatchObject({ enabled: false, clientToken: null, env: "sandbox" });
    db.user = "admin";
    expect((await call("paddle-create", { code: "PACK" })).code).toBe(200);
    expect(api[0].path).toBe("sandbox-api.paddle.com/transactions");
    expect((await call("config", undefined, { authorization: "Bearer x" }, "GET")).body.paddle).toMatchObject({ enabled: true, clientToken: "test_abc" });
  });
});

describe("confirmar", () => {
  it("entrega y guarda la suscripción", async () => {
    db.t.payment_orders = [order()];
    answers["GET /transactions/txn_1"] = txn({ subscription_id: "sub_1" });
    expect((await call("paddle-confirm", { transactionId: "txn_1" })).body).toEqual({ status: "PAID" });
    expect(db.rpc.map((r) => r.name)).toEqual(["record_provider_payment", "sync_provider_subscription"]);
    expect(db.rpc[0].args).toMatchObject({ p_payment_id: "o1", p_transaction_id: "txn_1", p_amount: 25 });
    expect(db.rpc[1].args).toMatchObject({ p_payment_id: "o1", p_status: "active", p_customer_id: "ctm_1" });
  });
  it("no entrega si no está cobrado, si cambiaron el artículo o si es de otra persona", async () => {
    db.t.payment_orders = [order()];
    answers["GET /transactions/txn_1"] = txn({ status: "paid" });
    expect((await call("paddle-confirm", { transactionId: "txn_1" })).body).toEqual({ status: "PENDING" });
    answers["GET /transactions/txn_1"] = txn({ items: [{ quantity: 1, price: { unit_price: { amount: "100", currency_code: "USD" } } }] });
    expect((await call("paddle-confirm", { transactionId: "txn_1" })).code).toBe(409);
    db.user = "otro";
    expect((await call("paddle-confirm", { transactionId: "txn_1" })).code).toBe(404);
    expect((await call("paddle-confirm", { transactionId: "../x" })).code).toBe(400);
    expect(db.rpc).toEqual([]);
  });
});

describe("avisos", () => {
  it("firma mala: 400 y nada cambia", async () => {
    db.t.payment_orders = [order()];
    expect((await notify("transaction.completed", txn(), "otro")).code).toBe(400);
    expect(db.rpc).toEqual([]);
  });
  it("renovación: registra el cobro; si aún no conoce la suscripción pide reintento", async () => {
    const renewal = txn({ id: "txn_2", origin: "subscription_recurring", subscription_id: "sub_1" });
    expect((await notify("transaction.completed", renewal)).code).toBe(500);
    db.t.payment_subscriptions = [{ provider: "PADDLE", provider_subscription_id: "sub_1", user_id: "u1" }];
    expect((await notify("transaction.completed", renewal)).code).toBe(200);
    expect(db.rpc).toHaveLength(1);
    expect(db.rpc[0]).toMatchObject({ name: "record_subscription_renewal", args: { p_subscription_id: "sub_1", p_transaction_id: "txn_2", p_amount: 25, p_currency: "USD" } });
  });
  it("ignora cobros que no son de esta web", async () => {
    expect((await notify("transaction.completed", txn({ id: "txn_9" }))).code).toBe(200);
    expect(db.rpc).toEqual([]);
  });
  it("baja programada", async () => {
    await notify("subscription.updated", { ...SUB, scheduled_change: { action: "cancel", effective_at: "2027-01-28T00:00:00Z" } });
    expect(db.rpc[0].args).toMatchObject({ p_subscription_id: "sub_1", p_cancel_at: "2027-01-28T00:00:00Z" });
  });
  it("reembolso: solo cuando Paddle lo aprueba, una vez, y también los contracargos", async () => {
    db.t.payment_orders = [order({ status: "PAID" })];
    db.t.payment_transactions = [{ payment_order_id: "o1", provider: "PADDLE", kind: "CHARGE", provider_transaction_id: "txn_1", raw: { charged_cents: 2500 } }];
    const adj = { id: "adj_1", action: "refund", type: "partial", status: "pending_approval", transaction_id: "txn_1", currency_code: "USD", totals: { total: "1000" } };
    await notify("adjustment.created", adj);
    expect(db.rpc).toEqual([]);
    await notify("adjustment.updated", { ...adj, status: "approved" });
    expect(db.rpc[0]).toMatchObject({ name: "apply_payment_refund", args: { p_payment_id: "o1", p_refund_id: "adj_1", p_amount: 10, p_provider: "PADDLE" } });
    db.t.payment_transactions.push({ payment_order_id: "o1", provider: "PADDLE", kind: "REFUND", provider_transaction_id: "adj_1" });
    await notify("adjustment.updated", { ...adj, status: "approved" });
    expect(db.rpc).toHaveLength(1);
    await notify("adjustment.created", { ...adj, id: "adj_2", action: "chargeback", type: "full", status: "approved" });
    expect(db.rpc[1].args).toMatchObject({ p_refund_id: "adj_2", p_amount: 25 });
  });
});

describe("cliente y administrador", () => {
  it("cancela al final del periodo; nadie cancela la de otro", async () => {
    db.t.payment_subscriptions = [{ provider: "PADDLE", provider_subscription_id: "sub_1", user_id: "u1", status: "active", cancel_at: null }];
    answers["POST /subscriptions/sub_1/cancel"] = { ...SUB, scheduled_change: { action: "cancel", effective_at: "2027-01-28T00:00:00Z" } };
    expect((await call("paddle-cancel", { subscriptionId: "sub_1" })).body).toEqual({ cancelAt: "2027-01-28T00:00:00Z" });
    expect(api[0].body).toEqual({ effective_from: "next_billing_period" });
    db.user = "otro";
    expect((await call("paddle-cancel", { subscriptionId: "sub_1" })).code).toBe(404);
    expect((await call("paddle-manage", { subscriptionId: "sub_1" })).code).toBe(404);
  });
  it("reembolso parcial y total desde el panel", async () => {
    const id = "44444444-4444-4444-8444-444444444444";
    db.t.payment_orders = [order({ id, status: "PAID" })];
    db.t.payment_transactions = [{ payment_order_id: id, provider: "PADDLE", kind: "CHARGE", provider_transaction_id: "txn_1", raw: { charged_cents: 2500 } }];
    answers["POST /adjustments"] = { id: "adj_1", action: "refund", type: "partial", status: "pending_approval", transaction_id: "txn_1" };
    expect((await call("refund", { paymentOrderId: id, amount: 10 })).code).toBe(403);
    db.user = "admin";
    expect((await call("refund", { paymentOrderId: id, amount: 10 })).body).toEqual({ status: "PENDING" });
    expect(api.at(-1)!.body).toMatchObject({ type: "partial", items: [{ item_id: "txnitm_1", type: "partial", amount: "1000" }] });
    await call("refund", { paymentOrderId: id });
    expect(api.at(-1)!.body).toMatchObject({ type: "full" });
    expect(api.at(-1)!.body.items).toBeUndefined();
  });
});
