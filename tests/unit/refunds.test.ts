import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: {} as Record<string, any>, rpc: [] as any[], rpcError: null as any, principal: { kind: "user", userId: "admin" } as any }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: (table: string) => {
      const q: any = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: db.rows[table] ?? null, error: null }) };
      return q;
    },
    rpc: async (name: string, args: any) => {
      db.rpc.push({ name, args });
      return { data: "PARTIALLY_REFUNDED", error: db.rpcError };
    },
  }),
}));
vi.mock("../../src/server/request-auth.js", () => ({ requireUserOrWorker: async () => db.principal }));

import handler from "../../api/payments";

const ORDER = "44444444-4444-4444-8444-444444444444";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let paypal: Array<{ path: string; init: any }>;
let refundStatus: string;

async function call(action: string, body: unknown) {
  const res: any = { code: 0, body: null, status(c: number) { this.code = c; return this; }, json(b: unknown) { this.body = b; return this; } };
  await handler({ method: "POST", query: { action }, headers: {}, body }, res);
  return res as { code: number; body: any };
}

beforeEach(() => {
  db.rows = {
    app_roles: { role: "admin" },
    payment_orders: { id: ORDER, status: "PAID", amount: "20.00", currency: "USD", provider: "PAYPAL", refunded_amount: "5.00" },
    payment_transactions: { provider_transaction_id: "CAP1", payment_order_id: ORDER },
  };
  db.rpc = [];
  db.rpcError = null;
  paypal = [];
  refundStatus = "COMPLETED";
  for (const [k, v] of Object.entries({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", PAYPAL_CLIENT_ID: "a", PAYPAL_CLIENT_SECRET: "b", PAYPAL_WEBHOOK_ID: "WH" })) vi.stubEnv(k, v);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
    const path = new URL(url).pathname;
    if (path === "/v1/oauth2/token") return json({ access_token: "t" });
    paypal.push({ path, init });
    if (path.endsWith("/verify-webhook-signature")) return json({ verification_status: JSON.parse(init.body).transmission_sig === "ok" ? "SUCCESS" : "FAILURE" });
    return json({ id: "RF1", status: refundStatus }, 201);
  }));
});

describe("reembolso desde el panel", () => {
  it("devuelve en PayPal y lo registra con quién lo hizo", async () => {
    const r = await call("paypal-refund", { paymentOrderId: ORDER, amount: 10 });
    expect(r).toMatchObject({ code: 200, body: { status: "PARTIALLY_REFUNDED" } });
    expect(paypal[0].path).toBe("/v2/payments/captures/CAP1/refund");
    expect(JSON.parse(paypal[0].init.body)).toEqual({ amount: { value: "10.00", currency_code: "USD" } });
    // Mismo intento → misma clave: PayPal no devuelve dos veces.
    expect(paypal[0].init.headers["PayPal-Request-Id"]).toBe(`refund-${ORDER}-500-1000`);
    expect(db.rpc[0]).toMatchObject({ name: "apply_payment_refund", args: { p_payment_id: ORDER, p_refund_id: "RF1", p_amount: 10, p_actor: "admin" } });
  });

  it("sin importe devuelve lo que queda; más de lo que queda se rechaza", async () => {
    await call("paypal-refund", { paymentOrderId: ORDER });
    expect(JSON.parse(paypal[0].init.body).amount.value).toBe("15.00");
    for (const amount of [15.01, 0, -1, "x"]) expect((await call("paypal-refund", { paymentOrderId: ORDER, amount })).code).toBe(400);
    expect(paypal).toHaveLength(1);
  });

  it("quien no es admin no puede", async () => {
    db.rows.app_roles = null;
    expect((await call("paypal-refund", { paymentOrderId: ORDER })).code).toBe(403);
    db.principal = { kind: "worker" };
    expect((await call("paypal-refund", { paymentOrderId: ORDER })).code).toBe(403);
    db.principal = { kind: "user", userId: "admin" };
    expect(paypal).toHaveLength(0);
  });

  it("si PayPal lo deja pendiente, no se registra todavía", async () => {
    refundStatus = "PENDING";
    expect((await call("paypal-refund", { paymentOrderId: ORDER })).body).toEqual({ status: "PENDING" });
    expect(db.rpc).toHaveLength(0);
  });
});

describe("avisos de PayPal", () => {
  const event = (event_type: string) => ({
    id: "WH-EV", event_type,
    resource: { id: "RF9", status: "COMPLETED", amount: { value: "20.00", currency_code: "USD" }, links: [{ rel: "self", href: "https://api.paypal.com/v2/payments/refunds/RF9" }, { rel: "up", href: "https://api.paypal.com/v2/payments/captures/CAP1" }] },
  });
  const send = async (type: string, sig = "ok") => {
    const res: any = { code: 0, status(c: number) { this.code = c; return this; }, json() { return this; } };
    await handler({ method: "POST", query: { action: "paypal-webhook" }, headers: { "paypal-transmission-sig": sig }, body: event(type) }, res);
    return res.code;
  };

  it.each(["PAYMENT.CAPTURE.REFUNDED", "PAYMENT.CAPTURE.REVERSED"])("%s se registra en el pedido de esa captura", async (type) => {
    expect(await send(type)).toBe(200);
    expect(db.rpc[0].args).toMatchObject({ p_payment_id: ORDER, p_refund_id: "RF9", p_amount: 20, p_actor: null });
  });

  it("firma falsa: nada; error al registrar: 500 para que PayPal reintente", async () => {
    expect(await send("PAYMENT.CAPTURE.REFUNDED", "mala")).toBe(400);
    expect(db.rpc).toHaveLength(0);
    db.rpcError = { message: "x" };
    expect(await send("PAYMENT.CAPTURE.REFUNDED")).toBe(500);
  });
});
