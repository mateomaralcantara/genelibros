import fs from "node:fs";

const file = "./src/server/refinery-runtime.ts";
let s = fs.readFileSync(file, "utf8");

const MARKER = "GENELIBROS_11B_PARTIAL_MANUSCRIPT_GATE";

if (s.includes(MARKER)) {
  throw new Error(
    "GUARD: PARTIAL_MANUSCRIPT_GATE ya está instalado. No se modifica nada."
  );
}

const auditMarker =
  "export async function auditManuscript(args: {";

const auditStart = s.indexOf(auditMarker);

if (auditStart < 0) {
  throw new Error("GUARD: no encontré auditManuscript().");
}

const durableMarker =
  "// GENELIBROS_11B2_DURABLE_EXPORTS";

const auditEnd = s.indexOf(durableMarker, auditStart);

if (auditEnd < 0) {
  throw new Error(
    "GUARD: no encontré el límite durable después de auditManuscript()."
  );
}

/* ============================================================
   HELPERS
   ============================================================ */

const helpers = `

// ${MARKER}

function projectStateObject(project: AnyRow): AnyRow {
  const raw = project?.state;

  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as AnyRow;
  }

  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);

      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed)
      ) {
        return parsed as AnyRow;
      }
    } catch {
      // Estado no parseable: no asumimos completitud.
    }
  }

  return {};
}

function expectedChapterCount(project: AnyRow): number {
  const state = projectStateObject(project);

  const nestedOutline =
    Array.isArray(state?.outline_12)
      ? state.outline_12
      : [];

  const directOutline =
    Array.isArray(project?.outline_12)
      ? project.outline_12
      : [];

  const outline =
    nestedOutline.length
      ? nestedOutline
      : directOutline;

  return outline.filter(Boolean).length;
}

function manuscriptIsComplete(
  project: AnyRow,
  chapters: ManuscriptChapterInput[],
): boolean {
  const expected = expectedChapterCount(project);

  // Sin blueprint explícito no declaramos el libro completo.
  if (expected <= 0) return false;

  return chapters.length >= expected;
}

function chapterAverageScore(
  audits: ManuscriptChapterAudit[],
): number {
  if (!audits.length) return 0;

  return clampScore(
    audits.reduce(
      (sum, audit) =>
        sum + clampScore(audit.overallScore),
      0,
    ) / audits.length,
  );
}

function chapterDimensionAverage(
  audits: ManuscriptChapterAudit[],
  key: keyof ChapterAuditScores,
): number {
  if (!audits.length) return 0;

  return clampScore(
    audits.reduce(
      (sum, audit) =>
        sum + clampScore(audit.scores?.[key]),
      0,
    ) / audits.length,
  );
}

function provisionalGlobalFromChapters(
  project: AnyRow,
  chapters: ManuscriptChapterInput[],
  audits: ManuscriptChapterAudit[],
  currentWords: number,
): ManuscriptGlobalAudit {
  const score = chapterAverageScore(audits);
  const expected = expectedChapterCount(project);

  const scores: ManuscriptGlobalScores = {
    structure: chapterDimensionAverage(audits, "structure"),
    centralThesis: chapterDimensionAverage(audits, "thesis"),
    depth: chapterDimensionAverage(audits, "depth"),
    clarity: chapterDimensionAverage(audits, "clarity"),
    nonRepetition: chapterDimensionAverage(audits, "redundancy"),
    continuity: chapterDimensionAverage(audits, "continuity"),
    style: chapterDimensionAverage(audits, "style"),
    pacing: chapterDimensionAverage(audits, "pacing"),
    originality: chapterDimensionAverage(audits, "originality"),
    factuality: chapterDimensionAverage(audits, "factuality"),
    evidence: chapterDimensionAverage(audits, "evidence"),

    // Estas tres dimensiones requieren libro completo.
    introduction: 0,
    conclusion: 0,
    commercialValue: 0,

    publishability:
      chapterDimensionAverage(audits, "publishability"),
  };

  return {
    scores,
    overallScore: score,
    verdict: deterministicGlobalVerdict(score),

    centralThesis:
      audits
        .map((audit) => clean(audit.thesis))
        .filter(Boolean)
        .join(" | ")
        .slice(0, 4000),

    promiseToReader: "",

    strongestElements:
      audits
        .flatMap((audit) => audit.strengths || [])
        .filter(Boolean)
        .slice(0, 30),

    // No hacemos afirmaciones sobre EL LIBRO COMPLETO.
    globalProblems: [],

    missingElements: [],

    factualRisks:
      audits
        .flatMap((audit) => audit.unsupportedClaims || [])
        .filter(Boolean)
        .slice(0, 40),

    structuralRecommendations:
      audits
        .flatMap(
          (audit) => audit.editorialInstructions || [],
        )
        .filter(Boolean)
        .slice(0, 40),

    crossChapterOverlaps: [],

    // Surgery global queda diferida.
    surgeryPlan: [],

    recommendedReductionPercent: 0,
    recommendedWordCount: currentWords,

    finalEditorialBrief:
      "GLOBAL AUDIT DEFERRED: manuscrito incompleto. " +
      "Se han auditado " +
      chapters.length +
      " de " +
      expected +
      " capítulos previstos. " +
      "El overallScore mostrado es provisional y corresponde " +
      "al promedio determinista de los capítulos existentes. " +
      "No se ejecutó Global Council ni se consumieron tokens " +
      "para evaluar el libro como obra terminada.",

    confidence: 0,
  };
}
`;

s =
  s.slice(0, auditStart) +
  helpers +
  "\n" +
  s.slice(auditStart);

/* ============================================================
   RELOCALIZAR AUDIT DESPUÉS DE INSERTAR HELPERS
   ============================================================ */

const newAuditStart = s.indexOf(auditMarker);
const newAuditEnd = s.indexOf(
  durableMarker,
  newAuditStart,
);

if (newAuditStart < 0 || newAuditEnd < 0) {
  throw new Error(
    "GUARD: no pude relocalizar auditManuscript()."
  );
}

let auditBlock = s.slice(
  newAuditStart,
  newAuditEnd,
);

/* ============================================================
   REEMPLAZAR GLOBAL SIEMPRE-ACTIVO
   ============================================================ */

const globalRegion =
/  const globalResponse = await generateJson\([\s\S]*?  const global = normalizeGlobal\([\s\S]*?\n  \);\r?\n/;

const match = auditBlock.match(globalRegion);

if (!match) {
  throw new Error(
    "GUARD: no encontré el bloque global actual de auditManuscript()."
  );
}

const replacement = `  const currentWords = chapters.reduce(
    (sum, chapter) =>
      sum + wordCount(chapter.content),
    0,
  );

  const expectedChapters =
    expectedChapterCount(args.project);

  const manuscriptComplete =
    manuscriptIsComplete(
      args.project,
      chapters,
    );

  let global: ManuscriptGlobalAudit;

  if (manuscriptComplete) {
    const globalResponse = await generateJson(
      globalPrompt(
        args.project,
        chapters,
        chapterAudits,
        deterministic,
        mode,
      ),
      0.08,
    );

    usage.calls += 1;
    usage.inputTokens +=
      globalResponse.usage.inputTokens;
    usage.outputTokens +=
      globalResponse.usage.outputTokens;
    usage.totalTokens +=
      globalResponse.usage.totalTokens;

    global = normalizeGlobal(
      globalResponse.data,
      currentWords,
      deterministic.lexicalOverlapMatrix,
      chapterAudits,
    );
  } else {
    warnings.push(
      "GLOBAL_DEFERRED_INCOMPLETE_MANUSCRIPT:" +
      chapters.length +
      "/" +
      expectedChapters,
    );

    global = provisionalGlobalFromChapters(
      args.project,
      chapters,
      chapterAudits,
      currentWords,
    );
  }
`;

auditBlock = auditBlock.replace(
  globalRegion,
  replacement,
);

s =
  s.slice(0, newAuditStart) +
  auditBlock +
  s.slice(newAuditEnd);

/* ============================================================
   POST-GUARDS
   ============================================================ */

const finalAuditStart =
  s.indexOf(auditMarker);

const finalAuditEnd =
  s.indexOf(
    durableMarker,
    finalAuditStart,
  );

const finalAudit =
  s.slice(finalAuditStart, finalAuditEnd);

for (const required of [
  MARKER,
  "expectedChapterCount",
  "manuscriptIsComplete",
  "provisionalGlobalFromChapters",
  "GLOBAL_DEFERRED_INCOMPLETE_MANUSCRIPT",
  "if (manuscriptComplete)",
]) {
  if (!s.includes(required)) {
    throw new Error(
      "POST-GUARD FALLÓ: " + required
    );
  }
}

if (
  !finalAudit.includes(
    "global = provisionalGlobalFromChapters"
  )
) {
  throw new Error(
    "POST-GUARD: audit parcial no quedó instalado."
  );
}

if (
  !finalAudit.includes(
    "global = normalizeGlobal("
  )
) {
  throw new Error(
    "POST-GUARD: audit global completo desapareció."
  );
}

fs.writeFileSync(file, s, "utf8");

console.log("PARTIAL_MANUSCRIPT_GATE=INSTALLED");
console.log("GLOBAL_COUNCIL_WHEN_INCOMPLETE=SKIPPED");
console.log("AI_CALLS_DURING_PATCH=0");
console.log("MODEL_TOKENS_DURING_PATCH=0");
