// Generado desde research-worker.ts (paso CITATIONS). Lógica sin cambios; ctx trae el estado del handler.
import { auditCitations } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runCitationsStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release } = ctx;

      const claims=await auditCitations({claims:checkpoint.claims||[],sources:checkpoint.rankedSources||[]});return {handled:true,value:(release({...checkpoint,step:"GAPS",claims},Number(checkpoint.gapClosurePass||0)>0?96:90))};
    
  return undefined;
}
