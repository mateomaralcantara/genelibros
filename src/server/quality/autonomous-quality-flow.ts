import {
  classifyChapterQuality,
  GENELIBROS_MAX_AUTO_IMPROVEMENTS,
  type ChapterQualityState,
} from "../../lib/chapter-quality-policy.js";

export interface QualityEvaluation {
  score: number;

  weaknesses?: string[];
  requiredActions?: string[];

  dimensions?: Record<
    string,
    number | string | boolean | null | undefined
  >;

  metadata?: Record<string, unknown>;
}

export interface QualityHistoryEntry {
  cycle: number;
  score: number;
  state: ChapterQualityState;
}

export interface AutonomousQualityResult<TChapter> {
  chapter: TChapter;

  originalScore: number;
  finalScore: number;

  finalState: ChapterQualityState;

  automaticImprovements: number;
  evaluations: number;

  stoppedBecause:
    | "APPROVED"
    | "OPTIONAL_IMPROVEMENT"
    | "MAX_AUTO_IMPROVEMENTS";

  history: QualityHistoryEntry[];

  lastEvaluation: QualityEvaluation;
}

export interface AutonomousQualityDependencies<TChapter> {

  /**
   * Quality Judge.
   */
  evaluate: (
    chapter: TChapter,
  ) => Promise<QualityEvaluation>;

  /**
   * Diagnóstico opcional.
   *
   * Puede transformar el diagnóstico del juez antes
   * de enviarlo a los especialistas.
   */
  diagnose?: (
    chapter: TChapter,
    evaluation: QualityEvaluation,
  ) => Promise<QualityEvaluation>;

  /**
   * Familia de especialistas.
   *
   * IMPORTANTE:
   * esta función solamente será llamada si score < 7.6.
   */
  improve: (
    chapter: TChapter,
    diagnosis: QualityEvaluation,
    context: {
      automaticAttempt: number;
    },
  ) => Promise<TChapter>;

  /**
   * Telemetría/persistencia opcional.
   */
  onStateChange?: (
    data: {
      score: number;
      state: ChapterQualityState;
      automaticImprovements: number;
    },
  ) => Promise<void> | void;
}

/**
 * GENELIBROS V13
 *
 * REGLA ECONÓMICA:
 *
 * score < 7.6:
 *   mejora automática
 *
 * 7.6 <= score < 9:
 *   STOP
 *   mejora opcional
 *
 * score >= 9:
 *   STOP
 *   aprobado
 */
export async function runAutonomousQualityFlow<TChapter>(
  initialChapter: TChapter,
  dependencies: AutonomousQualityDependencies<TChapter>,
): Promise<AutonomousQualityResult<TChapter>> {

  let chapter = initialChapter;

  let automaticImprovements = 0;
  let evaluations = 0;

  let originalScore: number | null = null;

  const history: QualityHistoryEntry[] = [];

  while (true) {

    // ========================================================
    // QUALITY JUDGE
    // ========================================================

    const evaluation =
      await dependencies.evaluate(chapter);

    evaluations += 1;

    const classification =
      classifyChapterQuality(
        evaluation.score,
      );

    if (originalScore === null) {
      originalScore = classification.score;
    }

    history.push({
      cycle: evaluations,
      score: classification.score,
      state: classification.state,
    });

    await dependencies.onStateChange?.({
      score: classification.score,
      state: classification.state,
      automaticImprovements,
    });

    // ========================================================
    // >= 9.0
    // APPROVED
    // ========================================================

    if (classification.state === "APPROVED") {

      return {
        chapter,

        originalScore,
        finalScore: classification.score,

        finalState: "APPROVED",

        automaticImprovements,
        evaluations,

        stoppedBecause: "APPROVED",

        history,

        lastEvaluation: evaluation,
      };
    }

    // ========================================================
    // 7.6 - 8.9
    // OPTIONAL
    //
    // REGLA CRÍTICA:
    // NO MÁS LLAMADAS AUTOMÁTICAS.
    // ========================================================

    if (
      classification.state ===
      "OPTIONAL_IMPROVEMENT"
    ) {

      return {
        chapter,

        originalScore,
        finalScore: classification.score,

        finalState: "OPTIONAL_IMPROVEMENT",

        automaticImprovements,
        evaluations,

        stoppedBecause: "OPTIONAL_IMPROVEMENT",

        history,

        lastEvaluation: evaluation,
      };
    }

    // ========================================================
    // < 7.6
    // MAX ATTEMPTS GUARD
    // ========================================================

    if (
      automaticImprovements >=
      GENELIBROS_MAX_AUTO_IMPROVEMENTS
    ) {

      return {
        chapter,

        originalScore,
        finalScore: classification.score,

        finalState: "QUALITY_REVIEW",

        automaticImprovements,
        evaluations,

        stoppedBecause:
          "MAX_AUTO_IMPROVEMENTS",

        history,

        lastEvaluation: evaluation,
      };
    }

    // ========================================================
    // DIAGNOSIS
    // ========================================================

    const diagnosis =
      dependencies.diagnose
        ? await dependencies.diagnose(
            chapter,
            evaluation,
          )
        : evaluation;

    // ========================================================
    // SURGICAL IMPROVEMENT
    // ========================================================

    chapter =
      await dependencies.improve(
        chapter,
        diagnosis,
        {
          automaticAttempt:
            automaticImprovements + 1,
        },
      );

    automaticImprovements += 1;

    // vuelve arriba:
    // QUALITY JUDGE reevaluará la nueva versión.
  }
}
