import type { StepCtx, StepResult } from "./context.js";
import { runInitStep } from "./step-init.js";
import { runStrategyStep } from "./step-strategy.js";
import { runQueriesStep } from "./step-queries.js";
import { runDiscoverStep } from "./step-discover.js";
import { runRankStep } from "./step-rank.js";
import { runExtractStep } from "./step-extract.js";
import { runEvidenceStep } from "./step-evidence.js";
import { runClaimsStep } from "./step-claims.js";
import { runContradictionsStep } from "./step-contradictions.js";
import { runVerifyStep } from "./step-verify.js";
import { runCitationsStep } from "./step-citations.js";
import { runGapsStep } from "./step-gaps.js";
import { runGapDiscoverStep } from "./step-gap-discover.js";
import { runGapRankStep } from "./step-gap-rank.js";
import { runGapExtractStep } from "./step-gap-extract.js";
import { runGapEvidenceStep } from "./step-gap-evidence.js";
import { runFinalBlockerFollowupStep } from "./step-final-blocker-followup.js";
import { runCriticalResolveStep } from "./step-critical-resolve.js";
import { runDossierStep } from "./step-dossier.js";
import { runPersistStep } from "./step-persist.js";

/** Orden de ejecución de la máquina de estados (cada paso decide si le toca por checkpoint.step). */
export const STEPS: Array<[string, (ctx: StepCtx) => Promise<StepResult>]> = [
  ["INIT", runInitStep],
  ["STRATEGY", runStrategyStep],
  ["QUERIES", runQueriesStep],
  ["DISCOVER", runDiscoverStep],
  ["RANK", runRankStep],
  ["EXTRACT", runExtractStep],
  ["EVIDENCE", runEvidenceStep],
  ["CLAIMS", runClaimsStep],
  ["CONTRADICTIONS", runContradictionsStep],
  ["VERIFY", runVerifyStep],
  ["CITATIONS", runCitationsStep],
  ["GAPS", runGapsStep],
  ["GAP_DISCOVER", runGapDiscoverStep],
  ["GAP_RANK", runGapRankStep],
  ["GAP_EXTRACT", runGapExtractStep],
  ["GAP_EVIDENCE", runGapEvidenceStep],
  ["FINAL_BLOCKER_FOLLOWUP", runFinalBlockerFollowupStep],
  ["CRITICAL_RESOLVE", runCriticalResolveStep],
  ["DOSSIER", runDossierStep],
  ["PERSIST", runPersistStep],
];
