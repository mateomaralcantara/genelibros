// Generado desde research-worker.ts (paso CLAIMS). Lógica sin cambios; ctx trae el estado del handler.
import { buildClaims, addUsage } from "../research-intelligence-runtime.js";
import { consolidateResearchInputs } from "./shared.js";
import type { StepCtx, StepResult } from "./context.js";

export async function runClaimsStep(ctx: StepCtx): Promise<StepResult> {
  const { checkpoint, job, release } = ctx;


      const consolidated=
        consolidateResearchInputs(
          checkpoint.rankedSources||[],
          checkpoint.evidence||[]
        );

      const out=
        await buildClaims({
          topic:job.topic,
          evidence:
            consolidated.evidence,
          sources:
            consolidated.sources
        });

      const claimsProgress=
        Number(
          checkpoint.gapClosurePass||0
        )>0
          ? 96
          : 79;

      return {handled:true,value:(release(
        {
          ...checkpoint,

          step:
            "CONTRADICTIONS",

          rankedSources:
            consolidated.sources,

          evidence:
            consolidated.evidence,

          sourceAliases:
            consolidated.sourceAliases,

          researchIntegrity:{
            removedDuplicateSources:
              consolidated.removedSources,

            removedDuplicateEvidence:
              consolidated.removedEvidence
          },

          claims:
            out.claims,

          usage:
            addUsage(
              checkpoint.usage,
              out.usage
            ),

          model:
            out.model
        },

        claimsProgress,

        {
          claims:
            out.claims.length,

          sources:
            consolidated.sources.length,

          evidence:
            consolidated.evidence.length,

          duplicate_sources_removed:
            consolidated.removedSources,

          duplicate_evidence_removed:
            consolidated.removedEvidence
        }
      ))};
    
  return undefined;
}
