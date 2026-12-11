import type { ErrorLike } from "../../lib/error-like.js";
import { createClient } from "@supabase/supabase-js";
import { runProvenanceAudit } from "../provenance-bibliography-runtime.js";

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

function bearer(req: any) {
  return String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
}

function clients() {
  if (!url || !anon || !serviceKey) {
    throw new Error("PBI 12B: faltan SUPABASE_URL/ANON/SERVICE_ROLE.");
  }
  return {
    auth: createClient(url, anon, { auth: { persistSession: false } }),
    db: createClient(url, serviceKey, { auth: { persistSession: false } }),
  };
}

async function userOf(req: unknown) {
  const { auth, db } = clients();
  const token = bearer(req);
  if (!token) throw Object.assign(new Error("Unauthorized"), { status: 401 });
  const { data, error } = await auth.auth.getUser(token);
  if (error || !data.user) throw Object.assign(new Error("Unauthorized"), { status: 401 });
  return { user: data.user, db };
}

async function snapshot(db: any, userId: string, projectId: string) {
  const [audits, bibliography, jobs] = await Promise.all([
    db.from("pbi_audits")
      .select("*")
      .eq("user_id", userId)
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(1),
    db.from("pbi_bibliography_entries")
      .select("*")
      .eq("user_id", userId)
      .eq("project_id", projectId)
      .order("formatted_entry", { ascending: true }),
    db.from("pbi_jobs")
      .select("*")
      .eq("user_id", userId)
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  for (const result of [audits, bibliography, jobs]) {
    if (result.error) throw result.error;
  }

  return {
    ok: true,
    audit: audits.data?.[0] || null,
    bibliography: bibliography.data || [],
    jobs: jobs.data || [],
  };
}

export default async function handler(req: any, res: any) {
  try {
    const { user, db } = await userOf(req);
    const method = String(req.method || "GET").toUpperCase();

    if (method === "GET") {
      const projectId = String(req.query?.project_id || "").trim();
      if (!projectId) return res.status(400).json({ ok: false, error: "project_id requerido." });
      return res.status(200).json(await snapshot(db, user.id, projectId));
    }

    if (method !== "POST") {
      return res.status(405).json({ ok: false, error: "Método no permitido." });
    }

    const action = String(req.body?.action || "audit_now");
    const projectId = String(req.body?.project_id || "").trim();
    const chapterNumber = Number(req.body?.chapter_number || 0) || null;
    if (!projectId) return res.status(400).json({ ok: false, error: "project_id requerido." });

    if (action === "enqueue") {
      const { data, error } = await db.from("pbi_jobs").insert({
        user_id: user.id,
        project_id: projectId,
        chapter_number: chapterNumber,
        status: "QUEUED",
        max_attempts: 3,
        checkpoint: { step: "QUEUED" },
      }).select("*").single();

      if (error) throw error;
      return res.status(202).json({ ok: true, job: data });
    }

    if (action === "audit_now") {
      const result = await runProvenanceAudit({
        db,
        userId: user.id,
        projectId,
        chapterNumber,
      });
      return res.status(200).json({
        ...(await snapshot(db, user.id, projectId)),
        result,
      });
    }

    return res.status(400).json({ ok: false, error: "Acción PBI no soportada." });
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    const status = Number(error?.status || 500);
    return res.status(status).json({
      ok: false,
      error: String(error?.message || error),
    });
  }
}