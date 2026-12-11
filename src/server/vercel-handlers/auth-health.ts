import type { ErrorLike } from "../../lib/error-like.js";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_KEY || "";

function tokenOf(req: any) { return String(req.headers?.authorization || "").replace(/^Bearer\s+/i, "").trim(); }
function maskId(value: unknown) { const s = String(value || ""); if (!s) return null; if (s.length <= 12) return "***"; return `${s.slice(0,4)}...${s.slice(-4)}`; }
function maskEmail(value: unknown) { const email = String(value || ""); if (!email || !email.includes("@")) return null; const [left,right] = email.split("@"); return `${left.slice(0,Math.min(2,left.length))}${left.length>2?"***":"*"}@${right}`; }

export default async function handler(req: any, res: any) {
  try {
    if (String(req.method || "GET").toUpperCase() !== "GET") return res.status(405).json({ ok:false, error:"Metodo no permitido." });
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_KEY) return res.status(500).json({ ok:false, error:"Auth Monitor: variables Supabase server-side incompletas." });
    const token = tokenOf(req);
    if (!token) return res.status(401).json({ ok:false, error:"Unauthorized" });

    const auth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth:{ persistSession:false, autoRefreshToken:false } });
    const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth:{ persistSession:false, autoRefreshToken:false } });

    const { data:userData, error:userError } = await auth.auth.getUser(token);
    if (userError || !userData.user) return res.status(401).json({ ok:false, error:"Sesion invalida o expirada." });

    const user = userData.user;
    const projectId = String(req.query?.project_id || "").trim();
    if (!projectId) return res.status(400).json({ ok:false, error:"project_id requerido." });

    const projectQuery = await admin.from("projects").select("id,user_id").eq("id",projectId).limit(1);
    if (projectQuery.error) throw new Error(`projects: ${projectQuery.error.message}`);
    const project = projectQuery.data?.[0] || null;
    const owned = Boolean(project && String(project.user_id) === String(user.id));

    let researchJobs:unknown[] = [];
    let pbiAudits:Record<string, unknown>[] = [];
    if (owned) {
      const [researchResult,pbiResult] = await Promise.all([
        admin.from("research_jobs").select("id,status").eq("user_id",user.id).eq("project_id",projectId).limit(1000),
        admin.from("pbi_audits").select("id,gate_passed,created_at").eq("user_id",user.id).eq("project_id",projectId).order("created_at",{ascending:false}).limit(100),
      ]);
      if (researchResult.error) throw new Error(`research_jobs: ${researchResult.error.message}`);
      if (pbiResult.error) throw new Error(`pbi_audits: ${pbiResult.error.message}`);
      researchJobs = researchResult.data || [];
      pbiAudits = pbiResult.data || [];
    }

    const statuses = researchJobs.map((row:Record<string, unknown>)=>String(row?.status || "").toUpperCase());
    const completed = statuses.filter((status)=>status === "COMPLETED").length;
    const active = statuses.filter((status)=>["QUEUED","RUNNING","RETRYING"].includes(status)).length;

    return res.status(200).json({
      ok:true,
      authenticated:true,
      user_id_masked:maskId(user.id),
      email_masked:maskEmail(user.email),
      backend:{ reachable:true, server_env_ready:true },
      supabase:{ auth_ok:true, database_ok:true, project_access_ok:Boolean(project) },
      project:{ id:projectId, exists:Boolean(project), owned_by_user:owned },
      research:{ jobs:researchJobs.length, completed, active, exists_for_project:researchJobs.length>0 },
      pbi:{ audits:pbiAudits.length, latest_gate_passed: typeof pbiAudits?.[0]?.gate_passed === "boolean" ? pbiAudits[0].gate_passed : null },
    });
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    return res.status(500).json({ ok:false, error:String(error?.message || error) });
  }
}