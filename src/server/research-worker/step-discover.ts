import type { ErrorLike } from "../../lib/error-like.js";
// Generado desde research-worker.ts (paso DISCOVER). Lógica sin cambios; ctx trae el estado del handler.
import { discoverGroundedSources, mergeSources, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runDiscoverStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release, heartbeat } = ctx;

      const queries=checkpoint.queries||[];const index=Number(checkpoint.nextQueryIndex||0);
      if(index>=queries.length)return {handled:true,value:(release({...checkpoint,step:"RANK"},32))};
      await heartbeat();
      try{const out=await discoverGroundedSources({query:queries[index]});const merged=mergeSources(checkpoint.sources||[],out.sources);return {handled:true,value:(release({...checkpoint,step:"DISCOVER",nextQueryIndex:index+1,sources:merged,usage:addUsage(checkpoint.usage,out.usage),model:out.model},Math.min(31,15+Math.round(((index+1)/Math.max(1,queries.length))*16)),{query:index+1,queries:queries.length,sources:merged.length}))};}
      catch(error_: unknown){
        const error = error_ as ErrorLike;const warnings=[...(checkpoint.warnings||[]),`Search query ${index+1}: ${error?.message||"grounding search failed"}`];if(index===queries.length-1&&!(checkpoint.sources||[]).length)throw error;return {handled:true,value:(release({...checkpoint,step:"DISCOVER",nextQueryIndex:index+1,warnings},Math.min(31,15+Math.round(((index+1)/Math.max(1,queries.length))*16))))};}
    
  return undefined;
}
