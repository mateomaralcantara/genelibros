import type { ErrorLike } from "../../lib/error-like.js";
// Generado desde research-worker.ts (paso GAP_DISCOVER). Lógica sin cambios; ctx trae el estado del handler.
import { discoverGroundedSources, mergeSources, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runGapDiscoverStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release, heartbeat } = ctx;

      const queries=checkpoint.gapQueries||[];
      const index=Number(checkpoint.nextGapQueryIndex||0);

      if(index>=queries.length){
        return {handled:true,value:(release(
          {...checkpoint,step:"GAP_RANK"},
          96,
          {
            gap_pass:Number(checkpoint.gapClosurePass||0),
            gap_queries:queries.length,
            discovered_gap_sources:(checkpoint.gapSources||[]).length
          }
        ))};
      }

      await heartbeat();

      try{
        const out=await discoverGroundedSources({
          query:queries[index]
        });

        const merged=mergeSources(
          checkpoint.gapSources||[],
          out.sources
        );

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"GAP_DISCOVER",
            nextGapQueryIndex:index+1,
            gapSources:merged,
            usage:addUsage(
              checkpoint.usage,
              out.usage
            ),
            model:out.model
          },
          96,
          {
            gap_pass:Number(checkpoint.gapClosurePass||0),
            gap_query:index+1,
            gap_queries:queries.length,
            gap_sources:merged.length
          }
        ))};

      }catch(error_: unknown){
        const error = error_ as ErrorLike;

        const warnings=[
          ...(checkpoint.warnings||[]),
          "Gap search query "+
            (index+1)+
            ": "+
            (error?.message||
              "grounding search failed")
        ];

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"GAP_DISCOVER",
            nextGapQueryIndex:index+1,
            warnings
          },
          96,
          {
            gap_pass:Number(checkpoint.gapClosurePass||0),
            gap_query:index+1,
            gap_search_failed:true
          }
        ))};
      }
    
  return undefined;
}
