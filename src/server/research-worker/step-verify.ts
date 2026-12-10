// Generado desde research-worker.ts (paso VERIFY). Lógica sin cambios; ctx trae el estado del handler.
import { verifyClaims, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runVerifyStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, checkpoint, release } = ctx;

      await heartbeat();const out=await verifyClaims({claims:checkpoint.claims||[],contradictions:checkpoint.contradictions||[],evidence:checkpoint.evidence||[],sources:checkpoint.rankedSources||[]});
      return {handled:true,value:(release({...checkpoint,step:"CITATIONS",claims:out.claims,usage:addUsage(checkpoint.usage,out.usage),model:out.model},Number(checkpoint.gapClosurePass||0)>0?96:87))};
    
  return undefined;
}
