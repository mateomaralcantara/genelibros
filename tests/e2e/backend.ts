// Supabase y /api simulados en memoria para las pruebas en navegador.
import { test as base, expect, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export const USER = { id: "11111111-1111-4111-8111-111111111111", email: "autora@example.com" };
type Row = Record<string, any>;
type Db = Record<string, Row[]>;

const LONG = Array.from({ length: 160 }, (_, i) => `palabra${i}`).join(" ");
export const PROJECT = "22222222-2222-4222-8222-222222222222";

const catalog = [
  { code: "FREE_PLAN", kind: "FREE", name: "Plan gratis", price_usd: 0, credits: null, limits: { max_words: 5000 }, features: ["Título general del libro"] },
  { code: "BOOK_ONE_CLICK", kind: "BOOK", name: "Libro con un clic", price_usd: 19, credits: 150, features: ["Libro completo"] },
  { code: "PACK_100", kind: "CREDIT_PACK", name: "100 créditos", price_usd: 10, credits: 100, features: [] },
  { code: "SUB_AUTOR_INICIAL", kind: "SUBSCRIPTION", name: "Autor inicial", price_usd: 25, credits: 300, billing_interval: "month", features: [] },
  { code: "COST_CHAPTER", kind: "CREDIT_COST", name: "Generar capítulo", price_usd: null, credits: 25, limits: { unit: "capítulo" }, features: [] },
].map((c, i) => ({ description: "", max_price_usd: null, limits: {}, active: true, sort_order: i, ...c }));

export class Backend {
  db: Db = {
    profiles: [],
    access_requests: [],
    app_roles: [],
    projects: [],
    sections: [],
    section_versions: [],
    master_documents: [],
    project_design: [],
    project_images: [],
    payment_orders: [],
    payment_subscriptions: [],
    credit_ledger: [],
    credit_balances: [],
    pricing_catalog: catalog,
    pricing_settings: [{ key: "payment_methods", value: { paypal_enabled: true, transfer_enabled: true, transfer_instructions: "Banco Popular, cuenta 123" } }],
  };
  balance = 60;
  metered = true;
  paddle: Row = { enabled: false, clientToken: null, env: null, webhook: false };
  calls: Array<{ url: string; method: string; body: any }> = [];

  withPaidAccount() {
    this.db.profiles = [{ user_id: USER.id, email: USER.email, has_access: true, full_name: "Ana", phone: "809" }];
    return this;
  }

  withBook(opts: { done?: number } = {}) {
    const done = opts.done ?? 1;
    const outline = [1, 2].map((n) => ({ chapter_number: n, chapter_title: `Título ${n}`, target_words: 1000 }));
    const now = new Date().toISOString();
    this.db.projects = [{ id: PROJECT, user_id: USER.id, title: "El relevo", topic: "Un libro", audience: "", tone_style: "", dossier: {}, outline_12: outline, continuity_pack: { chapter_count: 2 }, created_at: now, updated_at: now }];
    const sec = (type: string, chapter_number: number | null, title: string, content: string) => ({ id: `${type}-${chapter_number}`, project_id: PROJECT, type, chapter_number, title, content, status: content ? "COMPLETED" : "PENDING", updated_at: now });
    this.db.sections = [
      sec("PROPOSAL", null, "Propuesta editorial", LONG),
      sec("INTRODUCTION", null, "Introducción", `—Hola, dijo “ella”. ${LONG}`),
      ...[1, 2].map((n) => sec("CHAPTER", n, `Título ${n}`, n <= done ? LONG : "")),
    ];
    return this;
  }

  private async rest(route: Route, table: string, url: URL) {
    const req = route.request();
    const rows = (this.db[table] ??= []);
    const filters = [...url.searchParams].filter(([, v]) => /^(eq|is|in|gte)\./.test(v));
    const match = (r: Row) =>
      filters.every(([k, v]) => {
        const value = v.slice(v.indexOf(".") + 1);
        if (v.startsWith("eq.")) return String(r[k]) === value;
        if (v.startsWith("is.")) return r[k] == null;
        if (v.startsWith("in.")) return value.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/"/g, "")).includes(String(r[k]));
        return String(r[k] ?? "") >= value;
      });
    const body = req.postDataJSON?.() ?? null;
    let out: Row[] = [];
    if (req.method() === "GET") out = rows.filter(match);
    else if (req.method() === "POST") {
      const conflict = url.searchParams.get("on_conflict")?.split(",");
      out = (Array.isArray(body) ? body : [body]).map((b: Row) => {
        const old = conflict && rows.find((r) => conflict.every((k) => r[k] === b[k]));
        if (old) return Object.assign(old, b);
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...b };
        rows.push(row);
        return row;
      });
    } else if (req.method() === "PATCH") out = rows.filter(match).map((r) => Object.assign(r, body));
    else if (req.method() === "DELETE") {
      out = rows.filter(match);
      this.db[table] = rows.filter((r) => !match(r));
    }
    const limit = Number(url.searchParams.get("limit"));
    if (limit) out = out.slice(0, limit);
    const single = (await req.headerValue("accept"))?.includes("vnd.pgrst.object");
    if (single && out.length !== 1) return route.fulfill({ status: 406, json: { code: "PGRST116", message: "no rows", details: `The result contains ${out.length} rows` } });
    return route.fulfill({ json: single ? out[0] : out });
  }

  private rpc(name: string, args: any): unknown {
    if (name === "get_active_device_session") return [{ has_other_active_device: false }];
    if (name === "touch_device_session") return true;
    if (name === "my_credit_status") return { metered: this.metered, balance: this.balance, next_expiry: null, expiring: 0 };
    if (name === "build_master_text") return this.db.sections.filter((s) => s.project_id === args.p_project_id).map((s) => `# ${s.title}\n\n${s.content}`).join("\n\n");
    if (name === "client_create_transfer_order") return "33333333-3333-4333-8333-333333333333";
    if (name === "admin_record_transfer_refund") {
      Object.assign(this.db.payment_orders.find((p) => p.id === args.p_payment_id)!, { status: "REFUNDED", refunded_amount: args.p_amount });
      return "REFUNDED";
    }
    return null;
  }

  private api(path: string, action: string | null, body: any): { status?: number; json: unknown } {
    if (path === "/api/payments" && action === "config") return { json: { paypal: { enabled: false, clientId: null, env: null }, paddle: this.paddle, transfer: { enabled: true } } };
    if (path === "/api/payments" && action === "refund") {
      const p = this.db.payment_orders.find((x) => x.id === body.paymentOrderId)!;
      p.refunded_amount = body.amount;
      p.status = body.amount >= p.amount ? "REFUNDED" : "PARTIALLY_REFUNDED";
      return { json: { status: p.status } };
    }
    if (path === "/api/payments" && action === "paddle-create") return { json: { transactionId: "txn_1" } };
    if (path === "/api/payments" && action === "paddle-confirm") {
      const end = new Date(Date.now() + 30 * 86400_000).toISOString();
      this.db.payment_subscriptions = [{ id: "s", user_id: USER.id, provider: "PADDLE", provider_subscription_id: "sub_1", catalog_code: "SUB_AUTOR_INICIAL", credits: 300, status: "active", current_period_end: end, cancel_at: null, created_at: end }];
      return { json: { status: "PAID" } };
    }
    if (path === "/api/payments" && action === "paddle-cancel") {
      const s = this.db.payment_subscriptions[0];
      s.cancel_at = s.current_period_end;
      return { json: { cancelAt: s.cancel_at } };
    }
    if (path === "/api/composer") {
      const n = body.task.chapter_number;
      if (body.task.action === "BUILD_FULL_DOSSIER") return { json: { ok: true, project_state_updated: { ...body.state }, master_document: { text: "" }, dashboard: {} } };
      if (this.metered && this.balance < 25) return { status: 402, json: { ok: false, error: "No te alcanzan los créditos: esta operación cuesta 25 y tienes 10.", code: "CREDITS_INSUFFICIENT" } };
      this.balance -= 25;
      return { json: { ok: true, project_state_updated: { chapters: [{ chapter_number: n, title: `Título ${n}`, text: `Texto nuevo. ${LONG}`, status: "COMPLETED" }] }, master_document: { text: "" }, dashboard: {} } };
    }
    return { status: 404, json: { error: `sin simular: ${path}` } };
  }

  session() {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + 3600;
    return {
      access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, exp, role: "authenticated" })}.firma`,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: exp,
      refresh_token: "r",
      user: { ...USER, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, identities: [], created_at: new Date().toISOString() },
    };
  }

  async install(page: Page) {
    await page.route("https://e2e.supabase.co/**", async (route) => {
      const url = new URL(route.request().url());
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
      const body = req.postData() ? (() => { try { return req.postDataJSON(); } catch { return null; } })() : null;
      this.calls.push({ url: url.pathname + url.search, method: req.method(), body });
      if (url.pathname === "/auth/v1/token") {
        if (body?.password === "mala") return route.fulfill({ status: 400, json: { code: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" } });
        return route.fulfill({ json: this.session() });
      }
      if (url.pathname === "/auth/v1/user") return route.fulfill({ json: this.session().user });
      if (url.pathname === "/auth/v1/signup") return route.fulfill({ json: { ...USER, identities: [], user_metadata: body?.data } });
      if (url.pathname.startsWith("/auth/v1/")) return route.fulfill({ json: {} });
      if (url.pathname.startsWith("/rest/v1/rpc/")) return route.fulfill({ json: this.rpc(url.pathname.split("/").pop()!, body) });
      if (url.pathname.startsWith("/rest/v1/")) return this.rest(route, url.pathname.split("/").pop()!, url);
      return route.fulfill({ json: {} });
    });
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      const body = route.request().postData() ? route.request().postDataJSON() : null;
      this.calls.push({ url: url.pathname + url.search, method: route.request().method(), body });
      return route.fulfill(this.api(url.pathname, url.searchParams.get("action"), body));
    });
  }

  /** Entra con el formulario real. */
  async signIn(page: Page) {
    await page.goto("/");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Correo").fill(USER.email);
    await dialog.getByLabel("Contraseña").fill("secreta1");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
  }
}

/** Abre un menú desplegable del lateral si está cerrado. */
export async function openMenu(page: Page, title: string) {
  const button = page.locator("#menu-lateral").getByRole("button", { name: new RegExp(`^${title}`) }).and(page.locator("[aria-expanded]"));
  if ((await button.getAttribute("aria-expanded")) === "false") await button.click();
}

/** Sin fallos graves de accesibilidad (WCAG A/AA). */
export async function expectAccessible(page: Page) {
  // Los colores a mitad de una transición darían falsos fallos de contraste.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))));
  const { violations } = await new AxeBuilder({ page: page as never }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.impact} ${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).slice(0, 6).join("\n    ")}`)).toEqual([]);
}

export const test = base.extend<{ backend: Backend }>({
  backend: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const backend = new Backend();
    await backend.install(page);
    await use(backend);
    expect(errors, "errores de JavaScript en la página").toEqual([]);
  },
});
export { expect };
