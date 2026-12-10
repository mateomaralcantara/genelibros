// Generado desde research-worker.ts (paso QUERIES). Lógica sin cambios; ctx trae el estado del handler.
import { buildQueries, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runQueriesStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, job, checkpoint, researchCreditGuardEnabled, researchMaxQueries, release } = ctx;

      await heartbeat();const out=await buildQueries({topic:job.topic,questions:checkpoint.strategy?.questions||[]});
      // RESEARCH_QUERY_CAP_APPLIED
      if(researchCreditGuardEnabled){
        out.queries=Array.isArray(out.queries)?out.queries.slice(0,researchMaxQueries):[];
      }
      return {handled:true,value:(release({...checkpoint,step:"DISCOVER",queries:out.queries,nextQueryIndex:0,usage:addUsage(checkpoint.usage,out.usage),model:out.model},14))};
    
  return undefined;
}
