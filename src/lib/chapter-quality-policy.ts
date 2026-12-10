/**
 * GENELIBROS 6.4 — QUALITY POLICY V13
 *
 * CONTRATO OFICIAL:
 *
 * 0.0 - 7.5   => REQUIRES_IMPROVEMENT
 * 7.6 - 8.9   => OPTIONAL_IMPROVEMENT
 * 9.0 - 10.0  => APPROVED
 *
 * El motor automático SOLO reescribe cuando score < 7.6.
 */

export const GENELIBROS_MIN_ACCEPTABLE_SCORE = 7.6;
export const GENELIBROS_APPROVED_SCORE = 9.0;
export const GENELIBROS_MAX_AUTO_IMPROVEMENTS = 3;

export type ChapterQualityState =
  | "REQUIRES_IMPROVEMENT"
  | "OPTIONAL_IMPROVEMENT"
  | "APPROVED"
  | "QUALITY_REVIEW";

export interface ChapterQualityClassification {
  score: number;
  state: ChapterQualityState;
  label: string;
  automaticImprovementAllowed: boolean;
  blocksAutomaticCompletion: boolean;
}

function normalizeScore(score: number): number {
  if (!Number.isFinite(score)) {
    throw new Error("GENELIBROS_V13_INVALID_SCORE");
  }

  return Math.min(10, Math.max(0, score));
}

export function classifyChapterQuality(
  rawScore: number,
): ChapterQualityClassification {

  const score = normalizeScore(rawScore);

  if (score >= GENELIBROS_APPROVED_SCORE) {
    return {
      score,
      state: "APPROVED",
      label: "Aprobado",
      automaticImprovementAllowed: false,
      blocksAutomaticCompletion: false,
    };
  }

  if (score >= GENELIBROS_MIN_ACCEPTABLE_SCORE) {
    return {
      score,
      state: "OPTIONAL_IMPROVEMENT",
      label: "Mejora opcional",
      automaticImprovementAllowed: false,
      blocksAutomaticCompletion: false,
    };
  }

  return {
    score,
    state: "REQUIRES_IMPROVEMENT",
    label: "Requiere mejora",
    automaticImprovementAllowed: true,
    blocksAutomaticCompletion: true,
  };
}

export function shouldAutoImprove(score: number): boolean {
  return (
    classifyChapterQuality(score).state ===
    "REQUIRES_IMPROVEMENT"
  );
}

export function isApproved(score: number): boolean {
  return classifyChapterQuality(score).state === "APPROVED";
}

export function isOptionalImprovement(score: number): boolean {
  return (
    classifyChapterQuality(score).state ===
    "OPTIONAL_IMPROVEMENT"
  );
}
