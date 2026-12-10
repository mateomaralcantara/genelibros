// Generado desde research-worker.ts (paso FINAL_BLOCKER_FOLLOWUP). Lógica sin cambios; ctx trae el estado del handler.
import type { StepCtx, StepResult } from "./context.js";

export async function runFinalBlockerFollowupStep(ctx: StepCtx): Promise<StepResult> {
  const { heartbeat, checkpoint, release } = ctx;

      await heartbeat();

      const followupQueries=
        Array.isArray(
          checkpoint.finalBlockerFollowupQueries
        )
          ? checkpoint.finalBlockerFollowupQueries
          : [];

      const followupQuestions=
        Array.isArray(
          checkpoint.finalBlockerFollowupQuestions
        )
          ? checkpoint.finalBlockerFollowupQuestions
          : [];

      /*
       * Nada nuevo que buscar:
       * finalizar conservadoramente.
       */
      if(!followupQueries.length){
        return {handled:true,value:(release(
          {
            ...checkpoint,

            step:"PERSIST",

            criticalResolverActive:
              false,

            criticalResolverFollowupActive:
              false,

            criticalResolverFollowupCompleted:
              true,

            gapClosureStopReason:
              "FINAL_BLOCKER_FOLLOWUP_NO_NEW_QUERIES"
          },
          97,
          {
            final_blocker_followup:
              "NO_NEW_QUERIES"
          }
        ))};
      }

      return {handled:true,value:(release(
        {
          ...checkpoint,

          step:"GAP_DISCOVER",

          criticalResolverActive:
            false,

          criticalResolverCompleted:
            true,

          criticalResolverFollowupActive:
            true,

          criticalResolverFollowupCompleted:
            false,

          gapQueries:
            followupQueries,

          gapQuestions:
            followupQuestions,

          nextGapQueryIndex:
            0,

          gapSources:
            [],

          gapRankedSources:
            [],

          nextGapExtractIndex:
            0,

          nextGapEvidenceIndex:
            0,

          gapEvidenceAdded:
            0,

          gapClosureStopReason:
            null
        },
        96,
        {
          final_blocker_followup:
            "STARTED",

          followup_queries:
            followupQueries.length
        }
      ))};
    
  return undefined;
}
