import type { ErrorLike } from "../../lib/error-like.js";
import { createClient } from "@supabase/supabase-js";
import { runProvenanceAudit } from "../provenance-bibliography-runtime.js";

const url =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "";
const serviceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  "";
const workerSecret =
  process.env.PBI_WORKER_SECRET ||
  process.env.RESEARCH_WORKER_SECRET ||
  process.env.OS4_WORKER_SECRET ||
  "";

function secretOf(req: any) {
  return String(
    req.headers?.["x-worker-secret"] ||
    req.headers?.authorization ||
    "",
  ).replace(/^Bearer\s+/i, "");
}

export default async function handler(req: Record<string, unknown>, res: any) {
  if (String(req.method || "POST").toUpperCase() !== "POST") {
    return res.status(405).json({ ok: false, error: "Método no permitido." });
  }
  try {
    if (!url || !serviceKey) throw new Error("PBI worker: falta Supabase service role.");
    if (!workerSecret) throw new Error("PBI worker: falta PBI_WORKER_SECRET.");
    if (secretOf(req) !== workerSecret) return res.status(401).json({ ok: false, error: "Unauthorized" });

    const db = createClient(url, serviceKey, { auth: { persistSession: false } });
    const workerId = `pbi-${process.pid}-${Date.now()}`;
    const { data: job, error: claimError } = await db.rpc("claim_pbi_job", {
      p_worker: workerId,
    });
    if (claimError) throw claimError;

    const row = Array.isArray(job) ? job[0] : job;
    if (!row?.id) return res.status(200).json({ ok: true, processed: false });

    try {
      const { error: hbError } = await db
        .from("pbi_jobs")
        .update({
          heartbeat_at: new Date().toISOString(),
          checkpoint: { step: "AUDIT_RUNNING" },
        })
        .eq("id", row.id);
      if (hbError) throw hbError;

      const result = await runProvenanceAudit({
        db,
        userId: row.user_id,
        projectId: row.project_id,
        chapterNumber: row.chapter_number,
      });

      const { error: doneError } = await db
        .from("pbi_jobs")
        .update({
          status: "COMPLETED",
          result,
          checkpoint: { step: "COMPLETED" },
          heartbeat_at: new Date().toISOString(),
          lease_expires_at: null,
          error: null,
        })
        .eq("id", row.id);
      if (doneError) throw doneError;

      return res.status(200).json({ ok: true, processed: true, job_id: row.id, result });
    } catch (error_: unknown) {
      const error = error_ as ErrorLike;
      const attempts = Number(row.attempts || 1);
      const maxAttempts = Number(row.max_attempts || 3);
      const dead = attempts >= maxAttempts;
      await db.from("pbi_jobs").update({
        status: dead ? "DEAD_LETTER" : "RETRYING",
        error: String(error?.message || error),
        next_retry_at: dead ? null : new Date(Date.now() + Math.min(3600000, 30000 * 2 ** Math.max(0, attempts - 1))).toISOString(),
        lease_expires_at: null,
        heartbeat_at: new Date().toISOString(),
        checkpoint: { step: "FAILED", dead_letter: dead },
      }).eq("id", row.id);
      throw error;
    }
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    return res.status(500).json({ ok: false, error: String(error?.message || error) });
  }
}