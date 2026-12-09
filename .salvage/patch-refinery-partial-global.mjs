import fs from "node:fs";

const runtimePath =
  "./src/server/refinery-runtime.ts";

const workerPath =
  "./src/server/vercel-handlers/refinement-worker.ts";

let runtime = fs.readFileSync(runtimePath, "utf8");
let worker  = fs.readFileSync(workerPath, "utf8");

const MARKER =
  "GENELIBROS_11B3_PARTIAL_GLOBAL_GATE";

function replaceOnce(text, oldText, newText, label) {
  const first = text.indexOf(oldText);

  if (first < 0) {
    throw new Error(
      "GUARD FALLÓ: " + label
    );
  }

  const second =
    text.indexOf(oldText, first + oldText.length);

  if (second >= 0) {
    throw new Error(
      "GUARD FALLÓ: más de una coincidencia: " + label
    );
  }

  return (
    text.slice(0, first) +
    newText +
    text.slice(first + oldText.length)
  );
}

if (worker.includes(MARKER)) {
  throw new Error(
    "GUARD: 11B.3 PARTIAL GLOBAL GATE ya está instalado."
  );
}

/* ============================================================
   1. EXPORTAR WRAPPER DETERMINISTA DESDE AUDITOR
   ============================================================ */

const auditFunction =
  `export async function auditManuscript(args: {`;

if (
  !runtime.includes(
    "function provisionalGlobalFromChapters("
  )
) {
  throw new Error(
    "GUARD: no existe provisionalGlobalFromChapters en refinery-runtime."
  );
}

const wrapper = `
export function provisionalGlobalForIncompleteManuscript(
  project: AnyRow,
  chapters: ManuscriptChapterInput[],
  audits: ManuscriptChapterAudit[],
): ManuscriptGlobalAudit {
  const currentWords = chapters.reduce(
    (sum, chapter) =>
      sum + wordCount(chapter.content),
    0,
  );

  return provisionalGlobalFromChapters(
    project,
    chapters,
    audits,
    currentWords,
  );
}

`;

if (
  !runtime.includes(
    "export function provisionalGlobalForIncompleteManuscript("
  )
) {
  runtime = replaceOnce(
    runtime,
    auditFunction,
    wrapper + auditFunction,
    "export provisional global wrapper",
  );
}

/* ============================================================
   2. CONECTAR WRAPPER AL REFINEMENT WORKER
   ============================================================ */

const oldImport = `import {
  auditGlobalManuscriptStep,
  auditSingleChapterStep,
} from "../../server/refinery-runtime.js";`;

const newImport = `import {
  auditGlobalManuscriptStep,
  auditSingleChapterStep,
  provisionalGlobalForIncompleteManuscript,
} from "../../server/refinery-runtime.js";`;

worker = replaceOnce(
  worker,
  oldImport,
  newImport,
  "refinement worker runtime import",
);

/* ============================================================
   3. GLOBAL REAL SOLO SI EL MANUSCRITO ESTÁ COMPLETO
   ============================================================ */

const oldGlobal = `  const deterministic = manuscriptDeterministicMetrics(projectedChapters);
  await heartbeat(supabase, job.id, workerId);
  const globalAfter = await auditGlobalManuscriptStep({
    project,
    chapters: projectedChapters,
    audits: projectedAudits,
    deterministic,
    mode: job.mode,
  });
  result.usage = mergeUsage(result.usage, globalAfter.usage);

  const before = evaluation.result.global;
  const after = globalAfter.global;`;

const newGlobal = `  // ${MARKER}
  const deterministic =
    manuscriptDeterministicMetrics(projectedChapters);

  await heartbeat(
    supabase,
    job.id,
    workerId,
  );

  const before = evaluation.result.global;

  const baselineWarnings =
    Array.isArray(evaluation.result?.warnings)
      ? evaluation.result.warnings
          .map((x: unknown) => clean(x))
          .filter(Boolean)
      : [];

  const baselineDeferred =
    baselineWarnings.some(
      (warning: string) =>
        warning.startsWith(
          "GLOBAL_DEFERRED_INCOMPLETE_MANUSCRIPT:"
        ),
    ) ||
    clean(
      before?.finalEditorialBrief
    ).startsWith(
      "GLOBAL AUDIT DEFERRED:"
    );

  let after: AnyRow;

  if (baselineDeferred) {
    /*
     * Manuscrito parcial:
     * - NO ejecutar Global Council.
     * - NO gastar llamada Gemini global.
     * - Recalcular score provisional usando las
     *   auditorías de los capítulos proyectados.
     */
    after =
      provisionalGlobalForIncompleteManuscript(
        project,
        projectedChapters,
        projectedAudits,
      );

    const baselineMarker =
      baselineWarnings.find(
        (warning: string) =>
          warning.startsWith(
            "GLOBAL_DEFERRED_INCOMPLETE_MANUSCRIPT:"
          ),
      ) ||
      "GLOBAL_DEFERRED_INCOMPLETE_MANUSCRIPT";

    const refineryWarning =
      "REFINERY_GLOBAL_DEFERRED:" +
      baselineMarker;

    const resultRow = result as AnyRow;

    const currentWarnings =
      Array.isArray(resultRow.warnings)
        ? resultRow.warnings
            .map((x: unknown) => clean(x))
            .filter(Boolean)
        : [];

    if (
      !currentWarnings.includes(
        refineryWarning
      )
    ) {
      currentWarnings.push(
        refineryWarning
      );
    }

    resultRow.warnings =
      currentWarnings;

    resultRow.globalAuditDeferred =
      true;

    resultRow.globalAuditAiCalls =
      0;
  } else {
    /*
     * Manuscrito completo:
     * Global Council sigue funcionando normalmente.
     */
    const globalAfter =
      await auditGlobalManuscriptStep({
        project,
        chapters: projectedChapters,
        audits: projectedAudits,
        deterministic,
        mode: job.mode,
      });

    result.usage =
      mergeUsage(
        result.usage,
        globalAfter.usage,
      );

    after = globalAfter.global;

    const resultRow = result as AnyRow;

    resultRow.globalAuditDeferred =
      false;

    resultRow.globalAuditAiCalls = 1;
  }`;

worker = replaceOnce(
  worker,
  oldGlobal,
  newGlobal,
  "11B.3 FINAL_GLOBAL conditional gate",
);

/* ============================================================
   4. POST-GUARDS
   ============================================================ */

for (const needle of [
  MARKER,
  "baselineDeferred",
  "provisionalGlobalForIncompleteManuscript",
  "REFINERY_GLOBAL_DEFERRED:",
  "globalAuditAiCalls",
  "if (baselineDeferred)",
  "await auditGlobalManuscriptStep({",
]) {
  if (!worker.includes(needle)) {
    throw new Error(
      "POST-GUARD worker: falta " + needle
    );
  }
}

if (
  !runtime.includes(
    "export function provisionalGlobalForIncompleteManuscript("
  )
) {
  throw new Error(
    "POST-GUARD runtime: wrapper no exportado."
  );
}

fs.writeFileSync(
  runtimePath,
  runtime,
  "utf8",
);

fs.writeFileSync(
  workerPath,
  worker,
  "utf8",
);

console.log(
  "REFINERY_11B3_PARTIAL_GLOBAL_GATE=INSTALLED"
);

console.log(
  "INCOMPLETE_GLOBAL_COUNCIL=SKIPPED"
);

console.log(
  "COMPLETE_GLOBAL_COUNCIL=PRESERVED"
);

console.log(
  "PATCH_AI_CALLS=0"
);

console.log(
  "PATCH_MODEL_TOKENS=0"
);

