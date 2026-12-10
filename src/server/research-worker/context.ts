import type { VercelRequest, VercelResponse } from "./shared.js";

/** Estado que el handler comparte con cada paso del pipeline. */
export type StepCtx = {
  admin: any;
  job: any;
  release: (nextCheckpoint: any, progress: number, result?: any) => Promise<any>;
  checkpoint: any;
  heartbeat: () => Promise<void>;
  researchCreditGuardEnabled: boolean;
  researchMaxQueries: number;
  researchMaxSources: number;
  MAX_GAP_SOURCES_PER_PASS: number;
  MAX_CRITICAL_RESOLVER_QUERIES: number;
  researchFirstPassOnly: boolean;
  researchBudgetGuard: any;
  researchMaxCalls: number;
  MAX_FINAL_BLOCKER_FOLLOWUP_QUERIES: number;
  MAX_GAP_CLOSURE_PASSES: number;
  MAX_GAP_QUERIES_PER_PASS: number;
  workerId: string;
  recordEvent: (type: string, data?: Record<string, unknown>) => Promise<void>;
  res: VercelResponse;
  req: VercelRequest;
};

/** Un paso devuelve { handled, value } cuando ya respondió; undefined si el flujo debe continuar. */
export type StepResult = { handled: true; value: unknown } | undefined;
