// Generado desde research-worker.ts (paso GAPS). Lógica sin cambios; ctx trae el estado del handler.
import { detectResearchGaps, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runGapsStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, job, checkpoint, release } = ctx;

      await heartbeat();const out=await detectResearchGaps({topic:job.topic,questions:checkpoint.strategy?.questions||[],claims:checkpoint.claims||[],evidence:checkpoint.evidence||[],sources:checkpoint.rankedSources||[]});
      return {handled:true,value:(release({...checkpoint,step:"DOSSIER",gaps:out.gaps,usage:addUsage(checkpoint.usage,out.usage),model:out.model},Number(checkpoint.gapClosurePass||0)>0?96:93,{gaps:out.gaps.length}))};
    
  return undefined;
}
