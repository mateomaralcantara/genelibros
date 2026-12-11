// Generado desde research-worker.ts (paso GAP_RANK). Lógica sin cambios; ctx trae el estado del handler.
import { rankSources, mergeSources } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runGapRankStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, MAX_GAP_SOURCES_PER_PASS, researchCreditGuardEnabled, researchMaxSources, release } = ctx;

      const existing=
        checkpoint.rankedSources||[];

      const knownUrls=
        new Set(
          existing
            .map((s:Record<string, unknown>)=>
              String(s?.url||"").trim()
            )
            .filter(Boolean)
        );

      const candidates=
        (checkpoint.gapSources||[])
          .filter(
            (s:Record<string, unknown>)=>
              !knownUrls.has(
                String(s?.url||"").trim()
              )
          );

      const remainingCapacity=
        Math.max(
          0,
          30-existing.length
        );

      const sourceLimit=
        Math.min(
          MAX_GAP_SOURCES_PER_PASS,
          remainingCapacity
        );

      // RESEARCH_GAP_SOURCE_CAP_APPLIED
      const researchGapSourceLimit = researchCreditGuardEnabled
        ? Math.min(Number(sourceLimit || 0), researchMaxSources)
        : Number(sourceLimit || 0);

      const ranked=
        sourceLimit>0
          ? rankSources(candidates, researchGapSourceLimit)
          : [];

      if(!ranked.length){

        const history=[
          ...(checkpoint.gapClosureHistory||[]),
          {
            pass:
              Number(
                checkpoint.gapClosurePass||0
              ),
            queries:
              (checkpoint.gapQueries||[])
                .map(
                  (q:Record<string, unknown>)=>
                    String(q?.query||"")
                )
                .filter(Boolean),
            baseline:
              checkpoint.gapBaseline||null,
            stopped:
              "NO_NEW_SOURCES"
          }
        ];

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"PERSIST",
            gapClosureHistory:history,
            gapClosureStopReason:
              "NO_NEW_SOURCES",

            criticalResolverNoNewSourcesHandled:
              Boolean(
                checkpoint.criticalResolverActive
              ),

            criticalResolverCompleted:
              checkpoint.criticalResolverActive
                ? true
                : checkpoint.criticalResolverCompleted,

            criticalResolverActive:
              false,

            criticalResolverFollowupCompleted:
              checkpoint.criticalResolverFollowupActive
                ? true
                : checkpoint.criticalResolverFollowupCompleted,

            criticalResolverFollowupActive:
              false
          },
          97,
          {
            gap_closure:
              "NO_NEW_SOURCES",
            gap_pass:
              Number(
                checkpoint.gapClosurePass||0
              )
          }
        ))};
      }

      const allSources=
        mergeSources(
          existing,
          ranked
        );

      return {handled:true,value:(release(
        {
          ...checkpoint,
          step:"GAP_EXTRACT",
          rankedSources:allSources,
          gapRankedSources:ranked,
          nextGapExtractIndex:0
        },
        96,
        {
          gap_pass:
            Number(
              checkpoint.gapClosurePass||0
            ),
          new_sources:ranked.length,
          total_sources:allSources.length
        }
      ))};
    
  return undefined;
}
