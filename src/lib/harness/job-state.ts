/** Máquina de estados común a todas las colas (espejo de sql/harness-p0-job-scope.sql). */
export const JOB_STATES = ["QUEUED", "RUNNING", "RETRYING", "BUDGET_PAUSED", "NEEDS_REVIEW", "COMPLETED", "FAILED", "DEAD_LETTER"] as const;
export type JobState = (typeof JOB_STATES)[number];

const T: Record<JobState, JobState[]> = {
  QUEUED: ["RUNNING", "FAILED"],
  RUNNING: ["QUEUED", "RETRYING", "BUDGET_PAUSED", "NEEDS_REVIEW", "COMPLETED", "FAILED", "DEAD_LETTER"],
  RETRYING: ["RUNNING", "DEAD_LETTER", "FAILED"],
  BUDGET_PAUSED: ["QUEUED", "FAILED"], // solo se reanuda por decisión explícita
  NEEDS_REVIEW: ["QUEUED", "COMPLETED", "FAILED"], // revisión humana
  COMPLETED: [],
  FAILED: ["QUEUED"],
  DEAD_LETTER: ["QUEUED"],
};

export const isTerminal = (s: JobState) => s === "COMPLETED";
/** Solo estos estados los puede reclamar un worker. BUDGET_PAUSED y NEEDS_REVIEW nunca. */
export const isClaimable = (s: JobState) => s === "QUEUED" || s === "RETRYING";
export const canTransition = (from: JobState, to: JobState) => T[from].includes(to);

export function assertTransition(from: JobState, to: JobState): void {
  if (!canTransition(from, to)) throw new Error(`HARNESS: transición inválida ${from} → ${to}`);
}

/** Un trabajo solo es COMPLETED si produjo su artefacto validado. */
export function finalState(args: { outputPresent: boolean; outputValid?: boolean; budgetExhausted?: boolean }): JobState {
  if (args.budgetExhausted && !args.outputPresent) return "BUDGET_PAUSED";
  if (!args.outputPresent) return "NEEDS_REVIEW";
  if (args.outputValid === false) return "NEEDS_REVIEW";
  return "COMPLETED";
}
