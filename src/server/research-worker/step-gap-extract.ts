import type { ErrorLike } from "../../lib/error-like.js";
// Generado desde research-worker.ts (paso GAP_EXTRACT). Lógica sin cambios; ctx trae el estado del handler.
import { extractSource } from "../research-intelligence-runtime.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runGapExtractStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, release, heartbeat } = ctx;

      const gapSources=
        checkpoint.gapRankedSources||[];

      const index=
        Number(
          checkpoint.nextGapExtractIndex||0
        );

      if(index>=gapSources.length){
        return {handled:true,value:(release(
          {
            ...checkpoint,
            step:"GAP_EVIDENCE",
            nextGapEvidenceIndex:0,
            gapEvidenceAdded:0
          },
          96
        ))};
      }

      await heartbeat();

      const updatedGap=[
        ...gapSources
      ];

      try{
        updatedGap[index]=
          await extractSource(
            updatedGap[index]
          );

      }catch(error_: unknown){
        const error = error_ as ErrorLike;

        updatedGap[index]={
          ...updatedGap[index],
          extractionStatus:"FAILED",
          extractionError:
            error?.message||
            "No se pudo extraer la fuente."
        };
      }

      const updatedSource=
        updatedGap[index];

      const allSources=
        (checkpoint.rankedSources||[])
          .map(
            (source:Record<string, unknown>)=>
              source.id===updatedSource.id
                ? updatedSource
                : source
          );

      return {handled:true,value:(release(
        {
          ...checkpoint,
          step:"GAP_EXTRACT",
          rankedSources:allSources,
          gapRankedSources:updatedGap,
          nextGapExtractIndex:index+1
        },
        96,
        {
          gap_pass:
            Number(
              checkpoint.gapClosurePass||0
            ),
          extracted:index+1,
          gap_sources:gapSources.length,
          status:
            updatedSource.extractionStatus
        }
      ))};
    
  return undefined;
}
