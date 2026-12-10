// Generado desde research-worker.ts (paso RANK). Lógica sin cambios; ctx trae el estado del handler.
import { rankSources } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runRankStep(ctx: StepCtx): Promise<StepResult> {
  const { researchCreditGuardEnabled, job, researchMaxSources, checkpoint, release } = ctx;

      // RESEARCH_SOURCE_CAP_APPLIED
      if(researchCreditGuardEnabled){
        job.max_sources=Math.min(Number(job.max_sources||10),researchMaxSources);
      }
      const ranked=rankSources(checkpoint.sources||[],Number(job.max_sources||10));if(!ranked.length)throw new Error("Research Intelligence no obtuvo fuentes utilizables.");
      return {handled:true,value:(release({...checkpoint,step:"EXTRACT",rankedSources:ranked,nextExtractIndex:0},36,{ranked_sources:ranked.length}))};
    
  return undefined;
}
