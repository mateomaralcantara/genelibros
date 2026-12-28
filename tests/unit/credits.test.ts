import { beforeEach, describe, expect, it, vi } from "vitest";

const UID = "11111111-1111-1111-1111-111111111111";
const PID = "22222222-2222-2222-2222-222222222222";
const h = vi.hoisted(() => ({
  calls: [] as string[],
  rpcArgs: [] as Array<[string, any]>,
  charge: { data: { metered: true, charge_id: "c1", cost: 25 }, error: null } as any,
  generate: async (): Promise<{ text: string }> => ({ text: "palabra ".repeat(200) }),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: async (fn: string, args: any) => {
      h.calls.push(fn);
      h.rpcArgs.push([fn, args]);
      return fn === "credit_charge" ? h.charge : { data: null, error: null };
    },
  }),
}));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent: async () => { h.calls.push("gemini"); return h.generate(); } };
  },
}));
vi.mock("../../src/server/request-auth.js", async (orig) => ({ ...(await orig<object>()), requireUserOrWorker: async () => ({ kind: "user", userId: UID }) }));
vi.mock("../../src/server/request-guard.js", async (orig) => ({ ...(await orig<object>()), guardPaidRequest: async () => undefined }));

import handler from "../../api/composer";
import { asCreditError, chargeCredits, composerCreditOperation } from "../../src/server/credits";
import { isCreditsError, isUpgradeError } from "../../src/hooks/useFreePlanUsage";

function run(task: object) {
  const res: any = { statusCode: 0, body: null, setHeader() {}, status(c: number) { this.statusCode = c; return this; }, json(b: unknown) { h.calls.push("respond"); this.body = b; return this; } };
  const req = { method: "POST", headers: { "content-type": "application/json" }, body: { task, state: { project_id: PID, book_title: "Libro" } } };
  return handler(req as any, res).then(() => res);
}

beforeEach(() => {
  h.calls.length = 0;
  h.rpcArgs.length = 0;
  h.charge = { data: { metered: true, charge_id: "c1", cost: 25 }, error: null };
  h.generate = async () => ({ text: "palabra ".repeat(200) });
  vi.stubEnv("SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "k");
  vi.stubEnv("GEMINI_API_KEY", "k");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("créditos en el compositor", () => {
  it("cobra antes de generar y confirma antes de responder", async () => {
    const res = await run({ action: "GENERATE_CHAPTER", chapter_number: 3 });
    expect(res.statusCode).toBe(200);
    expect(h.calls).toEqual(["credit_charge", "gemini", "credit_settle", "respond"]);
    expect(h.rpcArgs[0][1]).toEqual({ p_user_id: UID, p_operation: "CHAPTER", p_project_id: PID, p_chapter: 3 });
  });

  it("devuelve los créditos si el modelo falla", async () => {
    h.generate = async () => { throw new Error("modelo caído"); };
    const res = await run({ action: "GENERATE_CHAPTER", chapter_number: 3 });
    expect(res.statusCode).toBe(500);
    expect(h.calls).toEqual(["credit_charge", "gemini", "respond", "credit_release"]);
  });

  it("devuelve los créditos si el índice llega inválido (502 sin excepción)", async () => {
    h.generate = async () => ({ text: '{"ok":true,"project_state_updated":{}}' });
    const res = await run({ action: "BUILD_FULL_DOSSIER" });
    expect(res.statusCode).toBe(502);
    expect(h.calls.at(-1)).toBe("credit_release");
    expect(h.calls).not.toContain("credit_settle");
  });

  it("sin saldo responde 402 y no llama al modelo", async () => {
    h.charge = { data: null, error: { code: "PT402", message: "No te alcanzan los créditos: esta operación cuesta 25 y tienes 4." } };
    const res = await run({ action: "GENERATE_CHAPTER", chapter_number: 3 });
    expect(res.statusCode).toBe(402);
    expect(res.body).toEqual({ error: "No te alcanzan los créditos: esta operación cuesta 25 y tienes 4.", code: "CREDITS_INSUFFICIENT" });
    expect(h.calls).toEqual(["credit_charge", "respond"]);
  });
});

describe("chargeCredits", () => {
  const user = { kind: "user", userId: UID } as any;

  it("si no se puede comprobar el saldo en producción, rechaza (503)", async () => {
    h.charge = { data: null, error: { code: "57014", message: "timeout" } };
    await expect(chargeCredits(user, "AGENT")).rejects.toMatchObject({ statusCode: 503 });
  });

  it("si falta la migración, no bloquea la app", async () => {
    h.charge = { data: null, error: { code: "PGRST202", message: "no existe" } };
    await expect(chargeCredits(user, "AGENT")).resolves.toBeNull();
  });

  it("los workers internos no pagan", async () => {
    await expect(chargeCredits({ kind: "worker" } as any, "CHAPTER")).resolves.toBeNull();
    expect(h.calls).toEqual([]);
  });

  it("una acción desconocida se cobra y no entra en el tope del libro", () => {
    expect(composerCreditOperation("OTRA", 1)).toEqual({ operation: "OUTLINE", chapter: null, known: false });
  });

  it("asCreditError solo transforma PT402 y la interfaz lo reconoce", () => {
    const other = new Error("x");
    expect(asCreditError(other)).toBe(other);
    const e = asCreditError({ code: "PT402", message: "sin saldo" });
    expect(e).toMatchObject({ statusCode: 402, message: "sin saldo" });
    expect(isCreditsError(e) && isUpgradeError(e)).toBe(true);
  });
});
