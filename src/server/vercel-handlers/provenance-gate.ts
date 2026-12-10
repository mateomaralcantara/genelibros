import type { ErrorLike } from "../../lib/error-like.js";
import { createClient } from "@supabase/supabase-js";

const url =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "";
const anon =
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  "";
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  "";

function tokenOf(req: any) {
  return String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
}

export default async function handler(req: any, res: any) {
  try {
    if (String(req.method || "GET").toUpperCase() !== "GET") {
      return res.status(405).json({ ok: false, error: "Método no permitido." });
    }
    if (!url || !anon || !serviceKey) {
      throw new Error("PBI 12B: configuración Supabase incompleta.");
    }

    const auth = createClient(url, anon, { auth: { persistSession: false } });
    const db = createClient(url, serviceKey, { auth: { persistSession: false } });
    const token = tokenOf(req);
    const { data, error } = await auth.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ ok: false, error: "Unauthorized" });

    const projectId = String(req.query?.project_id || "").trim();
    if (!projectId) return res.status(400).json({ ok: false, error: "project_id requerido." });

    const { data: rows, error: auditError } = await db
      .from("pbi_audits")
      .select("*")
      .eq("user_id", data.user.id)
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (auditError) throw auditError;

    const audit = rows?.[0] || null;
    if (!audit) {
      return res.status(200).json({
        ok: true,
        allowed: false,
        reason: "No existe auditoría PBI 12B persistida",
        audit: null,
      });
    }

    const critical = Number(audit.critical_unsupported || 0);
    const invalid = Number(audit.invalid_sources || 0);
    const hasClaims = Number(audit.verifiable_claims || 0) > 0;
    const allowed = Boolean(audit.gate_passed) && critical === 0 && invalid === 0 && hasClaims;

    return res.status(200).json({
      ok: true,
      allowed,
      reason: allowed
        ? "PBI 12B PASS"
        : critical > 0
          ? `${critical} claims críticos sin respaldo`
          : invalid > 0
            ? `${invalid} fuentes inválidas`
            : "Provenance Gate no aprobado",
      audit,
    });
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    return res.status(500).json({ ok: false, error: String(error?.message || error) });
  }
}