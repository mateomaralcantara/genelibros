// Generado desde research-worker.ts (paso CONTRADICTIONS). Lógica sin cambios; ctx trae el estado del handler.
import { detectContradictions, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runContradictionsStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, checkpoint, release } = ctx;

      await heartbeat();const out=await detectContradictions({claims:checkpoint.claims||[],evidence:checkpoint.evidence||[],sources:checkpoint.rankedSources||[]});
      return {handled:true,value:(release({...checkpoint,step:"VERIFY",contradictions:out.contradictions,usage:addUsage(checkpoint.usage,out.usage),model:out.model},Number(checkpoint.gapClosurePass||0)>0?96:83,{contradictions:out.contradictions.length}))};
    
  return undefined;
}
