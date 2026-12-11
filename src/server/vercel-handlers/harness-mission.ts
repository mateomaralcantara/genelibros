import type { ErrorLike } from "../../lib/error-like.js";
type VercelRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: Record<string, unknown>;
};
type VercelResponse = { status(code: number): VercelResponse; json(body: unknown): unknown };

import { createClient } from "@supabase/supabase-js";
import { planMission } from "../../lib/harness/mission.js";
import { AGENT_CATALOG } from "../../lib/brain/agent-registry.js";

const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const json = (res: VercelResponse, status: number, body: unknown) => res.status(status).json(body);
const tokenOf = (req: VercelRequest) => String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");

/**
 * Harness Mission Controller.
 *  GET  ?view=agents                       → catálogo de agentes con sus skills (solo lectura).
 *  POST { project_id, goal, chapters? }    → plan de misión (tareas, agentes, presupuesto). No ejecuta nada ni consume IA.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) return json(res, 500, { error: "Faltan variables Supabase server-side." });
    const token = tokenOf(req);
    if (!token) return json(res, 401, { error: "No autenticado." });
    const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const { data: { user }, error: userError } = await authClient.auth.getUser(token);
    if (userError || !user) return json(res, 401, { error: "Sesión inválida." });

    if (req.method === "GET") {
      const agents = AGENT_CATALOG.map((a) => ({ id: a.id, family: a.family, status: a.status, modelClass: a.modelClass, skills: a.capabilities }));
      return json(res, 200, { ok: true, agents, totals: { agents: agents.length, ready: agents.filter((a) => a.status === "READY").length, skills: agents.reduce((s, a) => s + a.skills.length, 0) } });
    }
    if (req.method !== "POST") return json(res, 405, { error: "Método no permitido." });

    const projectId = String(req.body?.project_id || "");
    const goal = String(req.body?.goal || "").trim();
    if (!projectId || goal.length < 8) return json(res, 400, { error: "Faltan project_id o goal." });

    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data: owned } = await admin.from("projects").select("id").eq("id", projectId).eq("user_id", user.id).maybeSingle();
    if (!owned) return json(res, 404, { error: "Proyecto no encontrado." });

    let chapters: number[] = Array.isArray(req.body?.chapters) ? req.body.chapters.map(Number).filter((n: number) => Number.isInteger(n) && n > 0) : [];
    if (!chapters.length) {
      const { data: sections } = await admin.from("sections").select("chapter_number").eq("project_id", projectId).eq("type", "CHAPTER");
      chapters = [...new Set((sections || []).map((s: Record<string, unknown>) => Number(s.chapter_number)).filter((n: number) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    }
    if (!chapters.length) return json(res, 422, { error: "El proyecto no tiene capítulos." });

    const mission = planMission({ goal, projectId, chapters });
    return json(res, 200, { ok: true, mission, llmCalls: 0 });
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    return json(res, 500, { ok: false, error: error?.message || "Harness mission error." });
  }
}
