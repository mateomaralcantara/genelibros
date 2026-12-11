// Generado desde research-worker.ts (paso PERSIST). Lógica sin cambios; ctx trae el estado del handler.
import { estimateCostUsd } from "../../lib/harness/pricing.js";
import { finalState } from "../../lib/harness/job-state.js";
import { json } from "./shared.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runPersistStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, admin, job, workerId, recordEvent, res } = ctx;

      const dossier=checkpoint.dossier;if(!dossier)throw new Error("Falta dossier para persistir.");
      const {data:dossierRow,error:dossierError}=await admin.from("research_dossiers").upsert({job_id:job.id,user_id:job.user_id,project_id:job.project_id,chapter_number:job.chapter_number,topic:job.topic,model:checkpoint.model,coverage_score:dossier.coverageScore,evidence_score:dossier.evidenceScore,factual_confidence_score:dossier.factualConfidenceScore,ready_for_writing:dossier.readyForWriting,result:dossier,usage:checkpoint.usage,completed_at:new Date().toISOString()},{onConflict:"job_id"}).select("id").single();if(dossierError)throw dossierError;
      if((checkpoint.rankedSources||[]).length){const {error}=await admin.from("research_sources").upsert((checkpoint.rankedSources||[]).map((s:Record<string, unknown>)=>({job_id:job.id,user_id:job.user_id,project_id:job.project_id,source_key:s.id,url:s.url,title:s.title,publisher:s.publisher,author:s.author,published_at:s.publishedAt,retrieved_at:s.retrievedAt,source_class:s.sourceClass,credibility_score:s.credibilityScore,metadata:{queryIds:s.queryIds,grounded:s.grounded,extractionStatus:s.extractionStatus,extractionError:s.extractionError,groundingSupportCount:s.groundingSupportCount||0,groundingEvidenceAvailable:Boolean(s.groundingExcerpt),evidenceFallback:!s.excerpt&&s.groundingExcerpt?"GOOGLE_SEARCH_GROUNDING_SUPPORT":null},excerpt:(s.excerpt||s.groundingExcerpt)?String(s.excerpt||s.groundingExcerpt).slice(0,4000):null})),{onConflict:"job_id,source_key"});if(error)throw error;}
      if((checkpoint.evidence||[]).length){const {error}=await admin.from("research_evidence").upsert((checkpoint.evidence||[]).map((e:Record<string, unknown>)=>({job_id:job.id,user_id:job.user_id,project_id:job.project_id,evidence_key:e.id,source_key:e.sourceId,question_ids:e.questionIds,evidence:e.evidence,relevance_score:e.relevanceScore,confidence_score:e.confidenceScore,supports:e.supports,limitations:e.limitations})),{onConflict:"job_id,evidence_key"});if(error)throw error;}
      if((checkpoint.claims||[]).length){const {error}=await admin.from("research_claims").upsert((checkpoint.claims||[]).map((c:Record<string, unknown>)=>({job_id:job.id,user_id:job.user_id,project_id:job.project_id,claim_key:c.id,claim:c.claim,verification_status:c.status,confidence_score:c.confidenceScore,evidence_ids:c.evidenceIds,source_ids:c.sourceIds,contradiction_ids:c.contradictionIds,citation_ready:c.citationReady})),{onConflict:"job_id,claim_key"});if(error)throw error;}
      const result={dossier_id:dossierRow.id,readyForWriting:dossier.readyForWriting,coverageScore:dossier.coverageScore,evidenceScore:dossier.evidenceScore,factualConfidenceScore:dossier.factualConfidenceScore,sources:dossier.sources.length,evidence:dossier.evidence.length,claims:dossier.claims.length,contradictions:dossier.contradictions.length,gaps:dossier.gaps.length,usage:checkpoint.usage,model:checkpoint.model,estimatedCost:estimateCostUsd(String(checkpoint.model||"unknown"),Number(checkpoint.usage?.inputTokens||0),Number(checkpoint.usage?.outputTokens||0),process.env.OS4_MODEL_PRICING_JSON),gapClosurePass:Number(checkpoint.gapClosurePass||0),gapClosureStopReason:checkpoint.gapClosureStopReason||null};
      const {error:completeError}=await admin.rpc("research_complete_job",{p_job_id:job.id,p_worker_id:workerId,p_result:result,p_checkpoint:{...checkpoint,step:"COMPLETED"}});if(completeError)throw completeError;
      // HARNESS: se informa el estado REAL del job (la BD decide: sin dossier => NEEDS_REVIEW), nunca un COMPLETED asumido.
      const expectedState = finalState({ outputPresent: Boolean(dossierRow?.id), outputValid: true });
      const {data:afterRow}=await admin.from("research_jobs").select("status").eq("id",job.id).maybeSingle();
      const actualState = String(afterRow?.status || expectedState);
      await recordEvent(actualState === "COMPLETED" ? "JOB_COMPLETED" : "JOB_NEEDS_REVIEW", { expectedState, actualState, dossierId: dossierRow?.id || null });
      return {handled:true,value:(json(res,200,{ok:actualState==="COMPLETED",job_id:job.id,status:actualState,progress:actualState==="COMPLETED"?100:Number(job.progress||0),result}))};
    
  return undefined;
}
