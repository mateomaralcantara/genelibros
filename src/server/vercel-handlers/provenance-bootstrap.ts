import type { ErrorLike } from "../../lib/error-like.js";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { guardPaidRequest } from "../request-guard.js";
import { asCreditError } from "../credits.js";

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL ||
  "";

const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  "";

const SUPABASE_SERVICE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_KEY ||
  "";

const ACTIVE = new Set(["QUEUED","RUNNING","RETRYING"]);
const COMPLETE = new Set(["COMPLETED"]);

function tokenOf(req:any) {
  return String(req.headers?.authorization || "").replace(/^Bearer\s+/i,"");
}
function words(v:unknown) {
  return String(v || "").trim().split(/\s+/).filter(Boolean).length;
}
function clean(v:unknown,max=220) {
  return String(v || "").replace(/\s+/g," ").trim().slice(0,max);
}
function hash(v:unknown) {
  return crypto.createHash("sha256").update(String(v || ""),"utf8").digest("hex");
}
function factualHints(content:unknown) {
  const text=String(content || "").replace(/\s+/g," ").trim();
  if(!text) return [];
  const signals=[
    /\b(?:18|19|20)\d{2}\b/,
    /\b\d+(?:[.,]\d+)?\s*%/,
    /\b(?:RD\$|US\$|\$|USD|DOP)\s*\d/i,
    /\b\d+(?:[.,]\d+)?\s*(?:millones|mil millones|toneladas|hectáreas|km|MW|GW|kg|litros)\b/i,
    /\b(?:ley|decreto|resolución|reglamento|artículo|norma)\s+(?:núm\.?\s*)?\d+/i,
    /\b(?:ministerio|instituto|organización|universidad|banco central|FAO|ONU|OMS|BID|Banco Mundial)\b/i,
    /\b(?:aumentó|disminuyó|creció|cayó|representa|alcanzó|registró|produjo|exportó|importó)\b/i,
  ];
  return text.split(/(?<=[.!?])\s+/)
    .map(x=>x.trim())
    .filter(x=>x.length>=40 && x.length<=420)
    .map(sentence=>({sentence,score:signals.reduce((s,rx)=>s+(rx.test(sentence)?1:0),0)}))
    .filter(x=>x.score>0)
    .sort((a,b)=>b.score-a.score || a.sentence.length-b.sentence.length)
    .slice(0,12)
    .map(x=>x.sentence);
}

function clients() {
  if(!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_KEY) {
    throw new Error("PBI 12B.3: faltan SUPABASE_URL/ANON/SERVICE_ROLE.");
  }
  return {
    auth:createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}}),
    db:createClient(SUPABASE_URL,SUPABASE_SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false}}),
  };
}

async function ctx(req:unknown) {
  const {auth,db}=clients();
  const token=tokenOf(req);
  if(!token) throw Object.assign(new Error("Unauthorized"),{status:401});
  const {data,error}=await auth.auth.getUser(token);
  if(error || !data.user) throw Object.assign(new Error("Unauthorized"),{status:401});
  return {user:data.user,db};
}

async function projectOf(db:any,userId:string,projectId:string) {
  const {data,error}=await db.from("projects").select("*")
    .eq("id",projectId).eq("user_id",userId).single();
  if(error || !data) throw Object.assign(
    new Error("Legacy Bootstrap: proyecto no encontrado o sin permisos."),
    {status:404},
  );
  return data;
}

async function chapterRows(db:any,project:Record<string, unknown>) {
  const {data,error}=await db.from("sections")
    .select("id,type,chapter_number,title,content,status")
    .eq("project_id",project.id).eq("type","CHAPTER")
    .order("chapter_number",{ascending:true});
  if(error) throw error;
  const real=(Array.isArray(data)?data:[])
    .filter((r:Record<string, unknown>)=>Number(r?.chapter_number || 0)>0)
    .filter((r:Record<string, unknown>)=>words(r?.content)>0);
  if(real.length) return real;

  const outline=Array.isArray(project?.outline_12)?project.outline_12:[];
  return outline.map((r:Record<string, unknown>,i:number)=>({
    id:`outline-${i+1}`,
    type:"CHAPTER",
    chapter_number:Number(r?.chapter_number || i+1),
    title:String(r?.chapter_title || r?.title || "").trim() || `Capítulo ${i+1}`,
    content:"",
    status:"PENDING",
  })).filter((r:any)=>r.chapter_number>0);
}

async function researchRows(db:any,userId:string,projectId:string) {
  const {data,error}=await db.from("research_jobs").select("*")
    .eq("user_id",userId).eq("project_id",projectId)
    .order("created_at",{ascending:false}).limit(1000);
  if(error) throw error;
  return Array.isArray(data)?data:[];
}

type ResearchIntegrityState =
  | "RESEARCH_READY"
  | "RESEARCH_ACTIVE"
  | "BUDGET_STOPPED"
  | "NEEDS_RESEARCH";

function integrityMeta(job:any) {
  const result=job?.result && typeof job.result==="object" ? job.result : {};
  const checkpoint=job?.checkpoint && typeof job.checkpoint==="object" ? job.checkpoint : {};
  const resultGuard=result?.budgetGuard && typeof result.budgetGuard==="object" ? result.budgetGuard : {};
  const checkpointGuard=checkpoint?.budgetGuard && typeof checkpoint.budgetGuard==="object" ? checkpoint.budgetGuard : {};

  const dossierId=String(
    result?.dossier_id ||
    checkpoint?.dossier_id ||
    checkpoint?.dossier?.id ||
    ""
  ).trim();

  const claimCount=Math.max(
    Number(result?.claims || 0),
    Array.isArray(checkpoint?.claims) ? checkpoint.claims.length : 0
  );

  const stopReason=String(
    result?.gapClosureStopReason ||
    checkpoint?.gapClosureStopReason ||
    result?.stopReason ||
    checkpoint?.stopReason ||
    ""
  ).trim();

  const stoppedBefore=String(
    resultGuard?.stoppedBefore ||
    checkpointGuard?.stoppedBefore ||
    ""
  ).trim();

  const callsUsed=Math.max(
    Number(resultGuard?.callsUsed || 0),
    Number(checkpoint?.usage?.calls || 0),
    Number(result?.usage?.calls || 0)
  );

  const maxCalls=Math.max(
    Number(resultGuard?.maxCalls || 0),
    Number(checkpointGuard?.maxCalls || 0)
  );

  const budgetStopped=
    stopReason==="RESEARCH_CREDIT_BUDGET_EXHAUSTED" ||
    Boolean(stoppedBefore && !dossierId);

  return {
    dossierId,
    claimCount,
    stopReason,
    stoppedBefore,
    callsUsed,
    maxCalls,
    budgetStopped,
  };
}

function researchState(job:Record<string, unknown>):ResearchIntegrityState {
  if(!job) return "NEEDS_RESEARCH";

  const status=String(job?.status || "").toUpperCase();

  if(ACTIVE.has(status)) {
    return "RESEARCH_ACTIVE";
  }

  if(COMPLETE.has(status)) {
    const meta=integrityMeta(job);

    if(meta.dossierId && meta.claimCount>0) {
      return "RESEARCH_READY";
    }

    if(meta.budgetStopped) {
      return "BUDGET_STOPPED";
    }

    return "NEEDS_RESEARCH";
  }

  return "NEEDS_RESEARCH";
}

function bestJob(jobs:Record<string, unknown>[],n:number) {
  const m=jobs.filter(j=>Number(j?.chapter_number || 0)===n);

  return m.find(j=>researchState(j)==="RESEARCH_READY")
    || m.find(j=>researchState(j)==="RESEARCH_ACTIVE")
    || m.find(j=>researchState(j)==="BUDGET_STOPPED")
    || m[0]
    || null;
}

function progressForStep(step:string) {
  const map:Record<string,number>={
    INIT:0,
    STRATEGY:2,
    QUERIES:8,
    DISCOVER:14,
    RANK:32,
    EXTRACT:36,
    EVIDENCE:56,
    CLAIMS:74,
    CONTRADICTIONS:79,
    VERIFY:83,
    CITATIONS:87,
    GAPS:90,
    DOSSIER:93,
    PERSIST:97,
  };
  return Number(map[String(step || "").toUpperCase()] ?? 50);
}
async function buildPlan(db:unknown,userId:string,projectId:string) {
  const project=await projectOf(db,userId,projectId);
  const [chapters,jobs]=await Promise.all([
    chapterRows(db,project),
    researchRows(db,userId,projectId),
  ]);

  const planned=chapters.map((chapter:Record<string, unknown>)=>{
    const n=Number(chapter?.chapter_number || 0);
    const content=String(chapter?.content || "");
    const job=bestJob(jobs,n);
    const research_status=researchState(job);
    const meta=integrityMeta(job);
    const hints=factualHints(content);
    return {
      chapter_number:n,
      title:String(chapter?.title || "").trim() || `Capítulo ${n}`,
      words:words(content),
      content_hash:hash(content),
      factual_hint_count:hints.length,
      factual_hints:hints,
      research_status,
      research_job_id:job?.id || null,
      research_job_status:job?.status || null,
      research_dossier_id:meta.dossierId || null,
      research_claim_count:meta.claimCount,
      research_stop_reason:meta.stopReason || null,
      research_stopped_before:meta.stoppedBefore || null,
      research_calls_used:meta.callsUsed,
      research_max_calls:meta.maxCalls,
    };
  });

  return {
    kind:"LEGACY_BOOTSTRAP_PLAN",
    version:"12B.5",
    zero_cost_plan:true,
    requires_explicit_authorization:true,
    project_id:projectId,
    book_title:String(project?.title || "Libro sin título"),
    total_chapters:planned.length,
    total_words:planned.reduce((s:number,c:Record<string, unknown>)=>s+Number(c.words || 0),0),
    research_ready:planned.filter((x:Record<string, unknown>)=>x.research_status==="RESEARCH_READY").length,
    research_active:planned.filter((x:Record<string, unknown>)=>x.research_status==="RESEARCH_ACTIVE").length,
    research_budget_stopped:planned.filter((x:Record<string, unknown>)=>x.research_status==="BUDGET_STOPPED").length,
    research_pending:planned.filter((x:Record<string, unknown>)=>x.research_status==="NEEDS_RESEARCH").length,
    chapters:planned,
    created_at:new Date().toISOString(),
  };
}

async function persist(db:any,userId:string,projectId:string,step:string,result:unknown) {
  const {data,error}=await db.from("pbi_jobs").insert({
    user_id:userId,
    project_id:projectId,
    status:"COMPLETED",
    checkpoint:{step,zero_cost:true},
    result,
  }).select("*").single();
  if(error) throw error;
  return data;
}

async function latest(db:any,userId:string,projectId:string) {
  const {data,error}=await db.from("pbi_jobs")
    .select("id,status,checkpoint,result,created_at")
    .eq("user_id",userId).eq("project_id",projectId)
    .order("created_at",{ascending:false}).limit(50);
  if(error) throw error;
  const rows=Array.isArray(data)?data:[];
  return {
    plan:rows.find((r:any)=>r?.result?.kind==="LEGACY_BOOTSTRAP_PLAN") || null,
    authorization:rows.find((r:any)=>r?.result?.kind==="LEGACY_RESEARCH_AUTHORIZATION") || null,
  };
}

function objective(chapter:Record<string, unknown>,bookTitle:string) {
  const hints=Array.isArray(chapter?.factual_hints)?chapter.factual_hints.slice(0,12):[];
  const hintText=hints.length
    ?` Prioridades factuales detectadas sin LLM: ${hints.join(" | ")}`
    :"";
  return [
    `Investigar y verificar el capítulo ${chapter.chapter_number} de "${bookTitle}".`,
    "Verificar afirmaciones factuales, cifras, fechas, nombres propios, instituciones, normas, hechos históricos y relaciones causales.",
    "Priorizar fuentes clase A/B, conservar URL/DOI/ISBN, locator y excerpt exacto cuando esté disponible.",
    "Producir sources, evidence y claims trazables para PBI 12B.",
    "No inventar referencias, cifras, fechas ni causalidades.",
    hintText,
  ].join(" ").slice(0,12000);
}

async function authorizeAndQueue(
  db:any,
  userId:string,
  projectId:string,
  rawGuard:Record<string, unknown>,
) {
  const plan=await buildPlan(db,userId,projectId);
  const allPending=plan.chapters
    .filter((c:Record<string, unknown>)=>c.research_status==="NEEDS_RESEARCH")
    .sort((a:Record<string, unknown>,b:Record<string, unknown>)=>Number(a.chapter_number)-Number(b.chapter_number));

  const batchRaw=rawGuard?.batch_size;
  const batchSize=batchRaw==="ALL"
    ? "ALL"
    : [1,3,5].includes(Number(batchRaw))
      ? Number(batchRaw)
      : 1;

  const maxSources=Math.max(3,Math.min(12,Number(rawGuard?.max_sources || 6)));
  const maxCalls=Math.max(1,Math.min(30,Number(rawGuard?.max_calls || 16)));
  const maxQueries=Math.max(1,Math.min(20,Number(rawGuard?.max_queries || 4)));
  const firstPassOnly=rawGuard?.first_pass_only!==false;

  const selected=batchSize==="ALL"
    ? allPending.slice(0,60)
    : allPending.slice(0,Number(batchSize));

  if(!selected.length) {
    const authorization={
      kind:"LEGACY_RESEARCH_AUTHORIZATION",
      version:"12B.5",
      project_id:projectId,
      explicit_user_approval:true,
      queued:0,
      guard:{batch_size:batchSize,max_sources:maxSources,max_calls:maxCalls,max_queries:maxQueries,first_pass_only:firstPassOnly},
      message:"No habia capitulos pendientes de Research 11D.",
      authorized_at:new Date().toISOString(),
    };
    await persist(db,userId,projectId,"LEGACY_RESEARCH_AUTHORIZATION",authorization);
    return {plan,authorization,jobs:[]};
  }

  const created:unknown[]=[];

  for(const chapter of selected) {
    const idempotency_key=crypto.createHash("sha256").update(
      [
        "PBI-12B4-BATCH-GUARD",
        projectId,
        chapter.chapter_number,
        chapter.content_hash,
        maxSources,
        maxCalls,
        maxQueries,
        firstPassOnly ? "FIRST" : "FULL",
      ].join("|"),
      "utf8",
    ).digest("hex");

    const {data,error}=await db.from("research_jobs").insert({
      user_id:userId,
      project_id:projectId,
      chapter_number:chapter.chapter_number,
      topic:`Investigacion bibliografica del capitulo ${chapter.chapter_number}: ${clean(chapter.title,240)}`,
      objective:objective(chapter,plan.book_title),
      depth:"SUPREME",
      max_sources:maxSources,
      manual_urls:[],
      idempotency_key,
      status:"QUEUED",
      progress:0,
      checkpoint:{
        origin:"PBI_12B4_RESEARCH_BATCH_COST_GUARD",
        explicit_user_approval:true,
        budgetGuard:{
          maxCalls,
          maxQueries,
          maxSources,
          firstPassOnly,
        },
        batchGuard:{
          requested:batchSize,
          selected_chapter:chapter.chapter_number,
          selected_total:selected.length,
        },
      },
      result:{},
    }).select("id,chapter_number,status,topic,checkpoint").single();

    if(error) {
      if(String(error?.code || "")==="23505") continue;
      // Saldo agotado a mitad del lote: se conserva lo ya encolado.
      if(String(error?.code || "")==="PT402" && created.length) break;
      throw error;
    }
    if(data) created.push(data);
  }

  const authorization={
    kind:"LEGACY_RESEARCH_AUTHORIZATION",
    version:"12B.5",
    project_id:projectId,
    explicit_user_approval:true,
    depth:"SUPREME",
    queued:created.length,
    selected_chapters:selected.map((c:Record<string, unknown>)=>Number(c.chapter_number)),
    hard_guard:{
      batch_size:batchSize,
      max_sources_per_chapter:maxSources,
      max_provider_calls_per_job:maxCalls,
      max_queries_per_job:maxQueries,
      first_pass_only:firstPassOnly,
      total_source_ceiling:selected.length*maxSources,
      total_call_ceiling:selected.length*maxCalls,
      total_query_ceiling:selected.length*maxQueries,
    },
    chapters:created.map((j:Record<string, unknown>)=>({
      job_id:j.id,
      chapter_number:j.chapter_number,
      status:j.status,
    })),
    warning:"Research Credit Guard enforcea maxCalls/maxQueries/maxSources/firstPassOnly por job. No se encolan capitulos fuera del batch autorizado.",
    authorized_at:new Date().toISOString(),
  };

  await persist(db,userId,projectId,"LEGACY_RESEARCH_AUTHORIZATION",authorization);

  return {
    plan:await buildPlan(db,userId,projectId),
    authorization,
    jobs:created,
  };
}
async function resumeBudgetStopped(
  db:any,
  userId:string,
  projectId:string,
  chapterNumber:number,
  rawGuard:Record<string, unknown>,
) {
  await projectOf(db,userId,projectId);

  const jobs=await researchRows(db,userId,projectId);
  const source=jobs.find((j:Record<string, unknown>)=>
    Number(j?.chapter_number || 0)===Number(chapterNumber) &&
    researchState(j)==="BUDGET_STOPPED"
  );

  if(!source) {
    throw Object.assign(
      new Error(`PBI 12B.5: no existe BUDGET_STOPPED para el capitulo ${chapterNumber}.`),
      {status:409},
    );
  }

  const meta=integrityMeta(source);
  if(!meta.stoppedBefore) {
    throw Object.assign(
      new Error("PBI 12B.5: el job detenido no conserva stoppedBefore; no se reanuda para evitar reinicio ambiguo."),
      {status:409},
    );
  }

  const priorCheckpoint=
    source?.checkpoint && typeof source.checkpoint==="object"
      ? source.checkpoint
      : {};

  const priorBudget=
    priorCheckpoint?.budgetGuard && typeof priorCheckpoint.budgetGuard==="object"
      ? priorCheckpoint.budgetGuard
      : {};

  const maxSources=Math.max(3,Math.min(12,Number(rawGuard?.max_sources || source?.max_sources || 6)));
  const requestedCalls=Math.max(1,Math.min(30,Number(rawGuard?.max_calls || 16)));
  const maxCalls=Math.max(meta.callsUsed+1,requestedCalls);
  const maxQueries=Math.max(1,Math.min(20,Number(rawGuard?.max_queries || 4)));
  const firstPassOnly=rawGuard?.first_pass_only!==false;

  const {
    stoppedBefore:_oldStoppedBefore,
    stoppedAt:_oldStoppedAt,
    ...priorBudgetClean
  }=priorBudget;

  const resumeCheckpoint={
    ...priorCheckpoint,
    step:meta.stoppedBefore,
    gapClosureStopReason:null,
    stopReason:null,
    budgetGuard:{
      ...priorBudgetClean,
      enabled:true,
      maxCalls,
      maxQueries,
      maxSources,
      firstPassOnly,
      resumedFromJobId:source.id,
      resumedAt:new Date().toISOString(),
      previousCallsUsed:meta.callsUsed,
    },
    completionIntegrity:{
      version:"12B.5",
      resumeFromJobId:source.id,
      originalStopReason:meta.stopReason || "RESEARCH_CREDIT_BUDGET_EXHAUSTED",
      originalStoppedBefore:meta.stoppedBefore,
    },
  };

  const idempotency_key=crypto.createHash("sha256").update(
    [
      "PBI-12B5-SAFE-RESUME",
      source.id,
      chapterNumber,
      meta.callsUsed,
      maxCalls,
      maxQueries,
      maxSources,
      firstPassOnly ? "FIRST" : "FULL",
    ].join("|"),
    "utf8",
  ).digest("hex");

  const {data,error}=await db.from("research_jobs").insert({
    user_id:userId,
    project_id:projectId,
    chapter_number:Number(chapterNumber),
    topic:String(source?.topic || `Research resume capitulo ${chapterNumber}`),
    objective:String(source?.objective || ""),
    depth:String(source?.depth || "SUPREME"),
    max_sources:maxSources,
    manual_urls:Array.isArray(source?.manual_urls) ? source.manual_urls : [],
    idempotency_key,
    status:"QUEUED",
    progress:progressForStep(meta.stoppedBefore),
    checkpoint:resumeCheckpoint,
    result:{
      resume_from_job_id:source.id,
      resume_reason:"RESEARCH_CREDIT_BUDGET_EXHAUSTED",
      previous_calls_used:meta.callsUsed,
    },
  }).select("id,chapter_number,status,progress,checkpoint").single();

  if(error) {
    if(String(error?.code || "")==="23505") {
      throw Object.assign(
        new Error("PBI 12B.5: esta reanudacion ya fue encolada."),
        {status:409},
      );
    }
    throw error;
  }

  const authorization={
    kind:"LEGACY_RESEARCH_RESUME_AUTHORIZATION",
    version:"12B.5",
    project_id:projectId,
    chapter_number:Number(chapterNumber),
    source_job_id:source.id,
    resume_job_id:data?.id || null,
    explicit_user_approval:true,
    resumed_from_step:meta.stoppedBefore,
    previous_calls_used:meta.callsUsed,
    hard_guard:{
      max_sources_per_chapter:maxSources,
      max_provider_calls_total:maxCalls,
      additional_call_capacity:Math.max(0,maxCalls-meta.callsUsed),
      max_queries:maxQueries,
      first_pass_only:firstPassOnly,
    },
    warning:"Solo se encolo la reanudacion. El consumo ocurre cuando Research 11D worker procese el job.",
    authorized_at:new Date().toISOString(),
  };

  await persist(
    db,
    userId,
    projectId,
    "LEGACY_RESEARCH_RESUME_AUTHORIZATION",
    authorization,
  );

  return {
    plan:await buildPlan(db,userId,projectId),
    authorization,
    job:data,
  };
}
export default async function handler(req:any,res:any) {
  try {
    const {user,db}=await ctx(req);
    const method=String(req.method || "GET").toUpperCase();

    if(method==="GET") {
      const projectId=String(req.query?.project_id || "").trim();
      if(!projectId) return res.status(400).json({ok:false,error:"project_id requerido."});
      await projectOf(db,user.id,projectId);
      const current=await buildPlan(db,user.id,projectId);
      const stored=await latest(db,user.id,projectId);
      return res.status(200).json({
        ok:true,
        current,
        stored_plan:stored.plan?.result || null,
        authorization:stored.authorization?.result || null,
      });
    }

    if(method!=="POST") {
      return res.status(405).json({ok:false,error:"Método no permitido."});
    }

    const action=String(req.body?.action || "plan");
    const projectId=String(req.body?.project_id || "").trim();
    if(!projectId) return res.status(400).json({ok:false,error:"project_id requerido."});

    // Encolar investigación gasta IA: mismo acceso y cuota que /api/research-jobs.
    if(action==="resume_budget_stopped" || action==="authorize_and_queue") {
      await guardPaidRequest({kind:"user",userId:String(user.id)},"jobs");
    }

    if(action==="plan") {
      const plan=await buildPlan(db,user.id,projectId);
      const row=await persist(db,user.id,projectId,"LEGACY_BOOTSTRAP_PLAN",plan);
      return res.status(200).json({ok:true,plan,persisted_job_id:row.id,paid_calls:0});
    }

        if(action==="resume_budget_stopped") {
      if(String(req.body?.authorization || "")!=="EXPLICIT_USER_APPROVAL") {
        return res.status(400).json({
          ok:false,
          error:"Se requiere autorizacion explicita antes de reanudar Research 11D.",
        });
      }

      const chapterNumber=Number(req.body?.chapter_number || 0);
      if(!Number.isInteger(chapterNumber) || chapterNumber<=0) {
        return res.status(400).json({ok:false,error:"chapter_number invalido."});
      }

      return res.status(200).json({
        ok:true,
        ...(await resumeBudgetStopped(
          db,
          user.id,
          projectId,
          chapterNumber,
          req.body?.guard || {},
        )),
      });
    }
if(action==="authorize_and_queue") {
      if(String(req.body?.authorization || "")!=="EXPLICIT_USER_APPROVAL") {
        return res.status(400).json({
          ok:false,
          error:"Se requiere autorización explícita antes de encolar Research 11D.",
        });
      }
      return res.status(200).json({
        ok:true,
        ...(await authorizeAndQueue(db,user.id,projectId,req.body?.guard || {})),
      });
    }

    return res.status(400).json({ok:false,error:"Acción Legacy Bootstrap no soportada."});
  } catch(error_: unknown) {
    const error = asCreditError(error_) as ErrorLike;
    return res.status(Number(error?.statusCode || error?.status || 500)).json({
      ok:false,
      error:String(error?.message || error),
    });
  }
}