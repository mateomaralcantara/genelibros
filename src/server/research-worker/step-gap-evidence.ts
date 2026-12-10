// Generado desde research-worker.ts (paso GAP_EVIDENCE). Lógica sin cambios; ctx trae el estado del handler.
import { analyzeEvidence, addUsage } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runGapEvidenceStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release, heartbeat } = ctx;

      const gapSources=
        checkpoint.gapRankedSources||[];

      const index=
        Number(
          checkpoint.nextGapEvidenceIndex||0
        );

      if(index>=gapSources.length){

        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"CLAIMS"
          },
          96,
          {
            gap_pass:
              Number(
                checkpoint.gapClosurePass||0
              ),
            gap_evidence_added:
              Number(
                checkpoint.gapEvidenceAdded||0
              ),
            evidence_total:
              (checkpoint.evidence||[])
                .length
          }
        ))};
      }

      const source=
        gapSources[index];

      if(
        source.extractionStatus!=="EXTRACTED" &&
        !String(
          source.groundingExcerpt||""
        ).trim()
      ){
        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"GAP_EVIDENCE",
            nextGapEvidenceIndex:index+1
          },
          96,
          {
            gap_pass:
              Number(
                checkpoint.gapClosurePass||0
              ),
            skipped:index+1
          }
        ))};
      }

      await heartbeat();

      const out=
        await analyzeEvidence({
          source,
          questions:
            (checkpoint.gapQuestions||[]).length
              ? checkpoint.gapQuestions
              : checkpoint.strategy
                  ?.questions||[]
        });

      const beforeCount=
        (checkpoint.evidence||[])
          .length;

      const evidenceMap=
        new Map<string,any>();

      for(
        const item of [
          ...(checkpoint.evidence||[]),
          ...out.evidence
        ]
      ){
        if(item?.id){
          evidenceMap.set(
            item.id,
            item
          );
        }
      }

      const evidence=
        Array.from(
          evidenceMap.values()
        );

      const added=
        Math.max(
          0,
          evidence.length-beforeCount
        );

      return {handled:true,value:(release(
        {
          ...checkpoint,
          step:"GAP_EVIDENCE",
          nextGapEvidenceIndex:index+1,
          evidence,
          gapEvidenceAdded:
            Number(
              checkpoint.gapEvidenceAdded||0
            )+added,
          usage:addUsage(
            checkpoint.usage,
            out.usage
          ),
          model:out.model
        },
        96,
        {
          gap_pass:
            Number(
              checkpoint.gapClosurePass||0
            ),
          analyzed:index+1,
          gap_sources:gapSources.length,
          evidence_total:evidence.length,
          evidence_added:added
        }
      ))};
    
  return undefined;
}
