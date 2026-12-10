import type { ErrorLike } from "../../lib/error-like.js";
import { createClient } from "@supabase/supabase-js";
import { CostLedger } from "../../lib/harness/ledger.js";
import { EventLog } from "../../lib/harness/events.js";
import { json, workerToken, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, WORKER_SECRET } from "../research-worker/shared.js";
import type { VercelRequest, VercelResponse } from "../research-worker/shared.js";
import type { StepCtx } from "../research-worker/context.js";
import { STEPS } from "../research-worker/steps.js";

export const maxDuration = 300;

export default async function handler(req:VercelRequest,res:VercelResponse){

const MAX_GAP_CLOSURE_PASSES = 2;
const MAX_GAP_QUERIES_PER_PASS = 12;
const MAX_GAP_SOURCES_PER_PASS = 6;
const MAX_CRITICAL_RESOLVER_QUERIES = 8;
const MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES = 4;

  let admin: any = null;let job:any=null;const workerId=`research-${process.pid}-${Date.now()}`;
  try{
    if(req.method!=="POST")return json(res,405,{error:"Método no permitido."});
    if(!SUPABASE_URL||!SUPABASE_SERVICE_ROLE_KEY||!WORKER_SECRET)return json(res,500,{error:"Faltan variables del Research worker."});
    if(workerToken(req)!==WORKER_SECRET)return json(res,401,{error:"Worker no autorizado."});
    admin=createClient(SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
    await admin.rpc("research_sweep_jobs");
    const scopedJobId=String((Array.isArray(req.headers["x-research-job-id"])?req.headers["x-research-job-id"][0]:req.headers["x-research-job-id"])||(Array.isArray(req.query?.job_id)?req.query.job_id[0]:req.query?.job_id)||req.body?.job_id||process.env.RESEARCH_WORKER_JOB_ID||"").trim();
    if(!scopedJobId&&["1","true","on"].includes(String(process.env.RESEARCH_REQUIRE_JOB_ID||"").toLowerCase()))return json(res,400,{error:"HARNESS_P0: job_id obligatorio (RESEARCH_REQUIRE_JOB_ID=1)."});
    if(scopedJobId&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scopedJobId))return json(res,400,{error:"HARNESS_P0: job_id invalido."});
    const {data:claimed,error:claimError}=scopedJobId
      ?await admin.rpc("research_claim_job_scoped",{p_worker_id:workerId,p_job_id:scopedJobId,p_lease_seconds:240})
      :await admin.rpc("research_claim_job",{p_worker_id:workerId,p_lease_seconds:240});
    if(claimError)throw claimError;
    job=Array.isArray(claimed)?claimed[0]:claimed;
    if(!job)return json(res,200,{ok:true,idle:true,message:"No hay Research jobs activos."});
    const checkpoint={...(job.checkpoint||{}),step:job.checkpoint?.step||"INIT",usage:job.checkpoint?.usage||{calls:0,inputTokens:0,outputTokens:0,totalTokens:0},warnings:job.checkpoint?.warnings||[]};
    const researchBudgetGuard = checkpoint.budgetGuard && typeof checkpoint.budgetGuard === "object" ? checkpoint.budgetGuard : {};
    const researchCreditGuardEnabled = !["0", "false", "off"].includes(String(process.env.RESEARCH_CREDIT_GUARD || "1").trim().toLowerCase());
    const researchMaxQueries = Math.max(1, Math.min(18, Number(researchBudgetGuard.maxQueries || process.env.RESEARCH_MAX_QUERIES || 5)));
    const researchMaxSources = Math.max(1, Math.min(30, Number(researchBudgetGuard.maxSources || process.env.RESEARCH_MAX_SOURCES || 6)));
    const researchMaxCalls = Math.max(1, Number(researchBudgetGuard.maxCalls || process.env.RESEARCH_MAX_LLM_CALLS || 18));
    const researchFirstPassOnly = researchCreditGuardEnabled && researchBudgetGuard.firstPassOnly !== false;
    const researchLlmSteps = new Set(["STRATEGY","QUERIES","DISCOVER","EVIDENCE","GAP_DISCOVER","GAP_EVIDENCE","CLAIMS","CONTRADICTIONS","VERIFY","GAPS","DOSSIER","CRITICAL_RESOLVE"]);
    const release=async(nextCheckpoint:Record<string, unknown>,progress:number,result:unknown={})=>{const {error}=await admin!.rpc("research_release_job",{p_job_id:job.id,p_worker_id:workerId,p_checkpoint:nextCheckpoint,p_progress:progress,p_result:result});if(error)throw error;return json(res,200,{ok:true,job_id:job.id,status:"QUEUED",progress,step:checkpoint.step,next_step:nextCheckpoint.step,result});};
    const heartbeat=async()=>{const {error}=await admin!.rpc("research_heartbeat_job",{p_job_id:job.id,p_worker_id:workerId,p_lease_seconds:240});if(error)throw error;};
    // HARNESS: eventos auditables, ledger de costos y presupuesto en dinero (RESEARCH_MAX_USD o checkpoint.budgetGuard.maxUsd).
    const harnessEvents = new EventLog();
    const recordEvent = async (type: string, data: Record<string, unknown> = {}) => {
      const ev = harnessEvents.append(type, data, job.id);
      try { await admin!.from("harness_events").insert({ job_id: job.id, seq: ev.seq, type: ev.type, data: ev.data, worker_id: workerId }); } catch { /* tabla opcional */ }
    };
    const researchMaxUsd = Number(researchBudgetGuard.maxUsd || process.env.RESEARCH_MAX_USD || 0);
    const budgetLedger = new CostLedger(process.env.OS4_MODEL_PRICING_JSON);
    budgetLedger.record({ jobId: job.id, task: String(checkpoint.step), model: String(checkpoint.model || "unknown"), inputTokens: Number(checkpoint.usage?.inputTokens || 0), outputTokens: Number(checkpoint.usage?.outputTokens || 0) });
    const usdCheck = budgetLedger.check(job.id, { maxUsd: researchMaxUsd > 0 ? researchMaxUsd : undefined });
    await recordEvent("JOB_CLAIMED", { step: checkpoint.step, calls: Number(checkpoint.usage?.calls || 0), spentUsd: usdCheck.spentUsd });
    if (researchCreditGuardEnabled && researchLlmSteps.has(checkpoint.step) && (Number(checkpoint.usage?.calls || 0) >= researchMaxCalls || !usdCheck.allowed)) {
      const budgetResult = {
        readyForWriting:false,
        budgetExhausted:true,
        gapClosureStopReason: usdCheck.allowed ? "RESEARCH_CREDIT_BUDGET_EXHAUSTED" : "RESEARCH_USD_BUDGET_EXHAUSTED",
        usage:checkpoint.usage,
        budgetGuard:{
          enabled:true,
          maxCalls:researchMaxCalls,
          maxUsd:researchMaxUsd || null,
          spentUsd:usdCheck.spentUsd,
          costEstimated:budgetLedger.total().hasEstimated,
          callsUsed:Number(checkpoint.usage?.calls || 0),
          stoppedBefore:checkpoint.step,
          maxQueries:researchMaxQueries,
          maxSources:researchMaxSources,
          firstPassOnly:researchFirstPassOnly
        }
      };
      const {error:budgetCompleteError}=await admin.rpc("research_pause_job_budget",{
        p_job_id:job.id,
        p_worker_id:workerId,
        p_result:budgetResult,
        p_checkpoint:{...checkpoint,budgetGuardHit:budgetResult.budgetGuard}
      });
      if(budgetCompleteError)throw budgetCompleteError;
      await recordEvent("BUDGET_PAUSED", budgetResult.budgetGuard);
      return json(res,200,{ok:true,job_id:job.id,status:"BUDGET_PAUSED",progress:Number(job.progress||0),result:budgetResult,message:"RESEARCH_CREDIT_BUDGET_EXHAUSTED"});
    }

    // Máquina de estados: cada paso vive en src/server/research-worker/step-*.ts
    const ctx: StepCtx = { admin, job, release, checkpoint, heartbeat, researchCreditGuardEnabled, researchMaxQueries, researchMaxSources, MAX_GAP_SOURCES_PER_PASS, MAX_CRITICAL_RESOLVER_QUERIES, researchFirstPassOnly, researchBudgetGuard, researchMaxCalls, MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES, MAX_GAP_CLOSURE_PASSES, MAX_GAP_QUERIES_PER_PASS, workerId, recordEvent, res, req };
    for (const [step, run] of STEPS) {
      if (checkpoint.step === step) {
        const outcome = await run(ctx);
        if (outcome) return outcome.value;
      }
    }


    if(checkpoint.step==="COMPLETED")return json(res,200,{ok:true,job_id:job.id,status:"COMPLETED",progress:100,result:job.result});
    throw new Error(`Research step desconocido: ${checkpoint.step}`);
  }catch(error_: unknown){
    const error = error_ as ErrorLike;if(admin&&job?.id){try{await admin.rpc("research_fail_job",{p_job_id:job.id,p_worker_id:workerId,p_error:error?.message||"Research worker error."});}catch{}}
    return json(res,500,{ok:false,job_id:job?.id||null,status:job?"RETRYING":"ERROR",error:error?.message||"Research worker error."});}
}