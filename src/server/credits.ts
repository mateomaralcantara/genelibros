import { createClient } from "@supabase/supabase-js";
import type { RequestPrincipal } from "./request-auth.js";

/**
 * Consumo de créditos (supabase/migrations/20261122_credit_consumption.sql).
 *
 * Operaciones síncronas: chargeCredits() antes de llamar al modelo y luego
 * settleCredits() si se entrega el resultado o releaseCredits() si falla.
 * Los trabajos largos no pasan por aquí: los cobra un trigger al encolarlos,
 * y su error se traduce con asCreditError().
 */

export type CreditOperation = "OUTLINE" | "PROPOSAL" | "INTRODUCTION" | "CHAPTER" | "AUDIT" | "AGENT";
export type CreditCharge = { id: string; cost: number };

export const CREDITS_INSUFFICIENT = "CREDITS_INSUFFICIENT";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function admin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Convierte el error PT402 de la base de datos en un 402 para el cliente. Deja igual el resto. */
export function asCreditError(error: unknown): unknown {
  const e = error as { code?: unknown; message?: unknown } | null;
  if (e?.code !== "PT402") return error;
  return Object.assign(new Error(String(e.message || "No te alcanzan los créditos.")), {
    statusCode: 402,
    status: 402,
    code: CREDITS_INSUFFICIENT,
  });
}

/** Operación y capítulo que corresponden a una tarea del compositor. */
export function composerCreditOperation(action: string, chapter: unknown): { operation: CreditOperation; chapter: number | null; known: boolean } {
  const n = Math.floor(Number(chapter) || 0);
  switch (action) {
    case "GENERATE_CHAPTER": return { operation: "CHAPTER", chapter: n > 0 ? n : null, known: true };
    case "GENERATE_PROPOSAL": return { operation: "PROPOSAL", chapter: null, known: true };
    case "GENERATE_INTRODUCTION": return { operation: "INTRODUCTION", chapter: null, known: true };
    case "BUILD_FULL_DOSSIER": return { operation: "OUTLINE", chapter: null, known: true };
    // El compositor trata cualquier otra acción como un expediente: se cobra igual.
    default: return { operation: "OUTLINE", chapter: null, known: false };
  }
}

/**
 * Cobra la operación. Devuelve null si a la cuenta no se le descuentan créditos.
 * Lanza 402 CREDITS_INSUFFICIENT, o 503 en producción si no se puede comprobar el saldo.
 */
export async function chargeCredits(
  principal: RequestPrincipal,
  operation: CreditOperation,
  target: { projectId?: unknown; chapter?: number | null } = {},
): Promise<CreditCharge | null> {
  if (principal.kind !== "user" || !UUID_RE.test(principal.userId)) return null;

  const db = admin();
  const projectId = String(target.projectId ?? "");
  const { data, error } = db
    ? await db.rpc("credit_charge", {
        p_user_id: principal.userId,
        p_operation: operation,
        p_project_id: UUID_RE.test(projectId) ? projectId : null,
        p_chapter: target.chapter ?? null,
      })
    : { data: null, error: { code: "NO_SERVICE_KEY", message: "Falta SUPABASE_SERVICE_ROLE_KEY" } };

  if (error) {
    if (error.code === "PT402") throw asCreditError(error);
    console.error("[credits] no se pudo cobrar", operation, error.code, error.message);
    // Código desplegado antes de ejecutar la migración: la app sigue como estaba.
    if (error.code === "PGRST202") return null;
    if (process.env.VERCEL_ENV === "production") {
      throw Object.assign(new Error("No se pudo comprobar tu saldo de créditos. Inténtalo más tarde."), { statusCode: 503 });
    }
    return null;
  }
  return data?.charge_id ? { id: String(data.charge_id), cost: Number(data.cost) || 0 } : null;
}

async function finish(fn: "credit_settle" | "credit_release", charge: CreditCharge | null): Promise<void> {
  if (!charge) return;
  try {
    const { error } = (await admin()?.rpc(fn, { p_charge_id: charge.id })) ?? { error: null };
    if (error) console.error(`[credits] ${fn}`, charge.id, error.message);
  } catch (error) {
    console.error(`[credits] ${fn}`, charge.id, error);
  }
}

/** El resultado se entrega: el cargo queda firme. Llamar ANTES de responder. */
export const settleCredits = (charge: CreditCharge | null) => finish("credit_settle", charge);

/** La operación falló: se devuelven los créditos. */
export const releaseCredits = (charge: CreditCharge | null) => finish("credit_release", charge);
