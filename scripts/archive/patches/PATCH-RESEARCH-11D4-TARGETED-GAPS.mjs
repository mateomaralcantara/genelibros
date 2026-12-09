import fs from "node:fs";

const runtimeFile =
  "src/server/research-intelligence-runtime.ts";

const workerFile =
  "api/research-worker.ts";

const testsFile =
  "scripts/research-11d-tests.mjs";

function read(file) {
  return fs
    .readFileSync(file, "utf8")
    .replace(/\r\n/g, "\n");
}

function write(file, source) {
  fs.writeFileSync(
    file,
    source,
    "utf8"
  );
}

function replaceOnce(
  source,
  oldValue,
  newValue,
  label
) {
  const count =
    source.split(oldValue).length - 1;

  if (count !== 1) {
    throw new Error(
      `${label}: esperaba 1 coincidencia, encontré ${count}.`
    );
  }

  return source.replace(
    oldValue,
    newValue
  );
}

function section(
  source,
  startMarker,
  endMarker,
  label
) {

  const start =
    source.indexOf(startMarker);

  const end =
    source.indexOf(
      endMarker,
      start + startMarker.length
    );

  if (
    start < 0 ||
    end < 0 ||
    end <= start
  ) {
    throw new Error(
      `No pude aislar ${label}.`
    );
  }

  return {
    start,
    end,
    text:
      source.slice(start, end)
  };
}

// ==========================================================
// 1. DISCOVERY DEBE CONOCER EL PROPÓSITO DEL GAP
// ==========================================================

let runtime =
  read(runtimeFile);

if (
  !runtime.includes(
    'Research purpose: ${input.query.purpose || "General research"}'
  )
) {

  const oldDiscovery =
`Research this query carefully using Google Search: \${input.query.query}
Prioritize official and primary sources, statistics, government publications,
universities, international organizations and recognized institutions.
Do not fabricate URLs, statistics, dates or citations.
Summarize only evidence supported by Google Search grounding.`;

  const newDiscovery =
`Research this query carefully using Google Search: \${input.query.query}
Research purpose: \${input.query.purpose || "General research"}
Target question IDs: \${(input.query.questionIds || []).join(", ") || "none"}

This may be a targeted gap-closure search.
If the purpose describes a missing fact or evidence gap, prioritize sources
that DIRECTLY resolve that exact gap instead of merely discussing the broad topic.

For numerical, financial or historical gaps, prioritize:
- current official statistics,
- official historical series,
- budget execution reports,
- audited financial statements,
- regulatory publications,
- primary contracts or legislation,
- institutional annual reports,
- exact figures with dates and measurement periods.

Prefer official and primary sources, statistics, government publications,
universities, international organizations and recognized institutions.

Distinguish current figures from historical figures.
Do not substitute an old statistic when the request asks for current data.
Do not fabricate URLs, statistics, dates or citations.
Summarize only evidence explicitly supported by Google Search grounding.`;

  runtime =
    replaceOnce(
      runtime,
      oldDiscovery,
      newDiscovery,
      "Grounding targeted purpose"
    );

  console.log(
    "✅ Discovery ahora conoce purpose/questionIds."
  );

} else {

  console.log(
    "ℹ️ Discovery targeted ya instalado."
  );
}

// ==========================================================
// 2. GAP DETECTOR DEBE REEVALUAR LA EVIDENCIA ACTUAL
// ==========================================================

if (
  !runtime.includes(
    "Do not repeat a gap that is already resolved"
  )
) {

  const oldGapDetector =
    'system:"You are RESEARCH_GAP_DETECTOR. Identify what remains insufficiently supported. Missing primary source, stale statistic, single-source dependency or unresolved contradiction is a gap. Do not invent facts. Return JSON only."';

  const newGapDetector =
    'system:"You are RESEARCH_GAP_DETECTOR. Re-evaluate the FULL CURRENT evidence set after every research pass. Identify only material gaps that remain insufficiently supported. Missing primary source, stale statistic, single-source dependency or unresolved contradiction is a gap. Do not repeat a gap that is already resolved by newer explicit evidence. A CRITICAL gap must represent an essential factual requirement that is still missing for safe writing, such as a required current official figure, indispensable primary contractual term, unresolved material contradiction or essential corroboration. If newer supplied evidence explicitly resolves a previously missing statistic, date, period or primary-source requirement, that gap must be considered closed. Never downgrade or close a gap without explicit supplied evidence. Never fill missing facts from memory. Do not invent facts. Return JSON only."';

  runtime =
    replaceOnce(
      runtime,
      oldGapDetector,
      newGapDetector,
      "RESEARCH_GAP_DETECTOR"
    );

  console.log(
    "✅ Gap Detector reevalúa cierre real."
  );

} else {

  console.log(
    "ℹ️ Gap Detector 11D.4 ya instalado."
  );
}

write(
  runtimeFile,
  runtime
);

// ==========================================================
// 3. WORKER: PRIORIZAR CRITICAL SOBRE HIGH
// ==========================================================

let worker =
  read(workerFile);

const dossier =
  section(
    worker,
    '    if(checkpoint.step==="DOSSIER"){',
    '    if(checkpoint.step==="PERSIST"){',
    "DOSSIER"
  );

let dossierText =
  dossier.text;

if (
  !dossierText.includes(
    "criticalGapsForClosure"
  )
) {

  const priorityRegex =
    /      const primaryGaps=[\s\S]*?      const usedQueries=/;

  const match =
    dossierText.match(
      priorityRegex
    );

  if (!match) {
    throw new Error(
      "No encontré selección primaryGaps de 11D.3."
    );
  }

  const replacement =
`      const criticalGapsForClosure=
        gaps.filter(
          (g:any)=>
            g.severity==="CRITICAL"
        );

      const highGapsForClosure=
        gaps.filter(
          (g:any)=>
            g.severity==="HIGH"
        );

      /*
       * 11D.4:
       * Mientras exista UN gap CRITICAL,
       * toda la ronda se dedica exclusivamente
       * a los CRITICAL.
       *
       * HIGH solo entra cuando CRITICAL=0.
       */
      const eligibleGaps=
        criticalGapsForClosure.length
          ? criticalGapsForClosure
          : highGapsForClosure.length
            ? highGapsForClosure
            : gaps.filter(
                (g:any)=>
                  g.severity==="MEDIUM"
              );

      const nextGapQuestionPass=
        pass+1;

      const gapQuestions=
        eligibleGaps.map(
          (gap:any,index:number)=>({
            id:
              "GQ"+
              nextGapQuestionPass+
              "_"+
              (index+1),

            question:
              String(
                gap?.gap||""
              ),

            importance:
              gap?.severity==="CRITICAL"
                ? "CRITICAL"
                : gap?.severity==="HIGH"
                  ? "HIGH"
                  : "MEDIUM",

            evidenceNeeded:[
              "Direct evidence that specifically resolves this research gap",
              "Exact figures, dates and measurement periods when applicable",
              "Primary or official source whenever available",
              "Current data when the gap explicitly requires current information",
              "Independent corroboration when the factual claim is material"
            ]
          })
        );

      const gapQuestionIdByGap=
        new Map(
          eligibleGaps.map(
            (gap:any,index:number)=>[
              String(
                gap?.id||
                gap?.gap||
                index
              ),

              gapQuestions[index]?.id
            ]
          )
        );

      const usedQueries=`;

  dossierText =
    dossierText.replace(
      priorityRegex,
      replacement
    );

  console.log(
    "✅ CRITICAL tiene prioridad absoluta."
  );

} else {

  console.log(
    "ℹ️ Prioridad CRITICAL ya instalada."
  );
}

// ==========================================================
// 4. VINCULAR CADA QUERY A SU GAP ESPECÍFICO
// ==========================================================

if (
  !dossierText.includes(
    "const gapQuestionId="
  )
) {

  const loopMarker =
`      for(
        const gap of eligibleGaps
      ){
        const recommended=`;

  const replacement =
`      for(
        const gap of eligibleGaps
      ){

        const gapQuestionId=
          gapQuestionIdByGap.get(
            String(
              gap?.id||
              gap?.gap||
              ""
            )
          )||"";

        const recommended=`;

  if (
    !dossierText.includes(
      loopMarker
    )
  ) {
    throw new Error(
      "No encontré loop eligibleGaps."
    );
  }

  dossierText =
    dossierText.replace(
      loopMarker,
      replacement
    );

  console.log(
    "✅ Cada query queda ligada a un gapQuestionId."
  );
}

if (
  dossierText.includes(
    "questionIds:[]"
  )
) {

  dossierText =
    dossierText.replace(
      "questionIds:[]",
      "questionIds:gapQuestionId?[gapQuestionId]:[]"
    );

  console.log(
    "✅ ResearchQuery conserva questionIds del gap."
  );
}

// ==========================================================
// 5. PERSISTIR gapQuestions EN EL CHECKPOINT
// ==========================================================

if (
  !dossierText.includes(
    "          gapQuestions,"
  )
) {

  const oldCheckpoint =
`          gapQueries,

          nextGapQueryIndex:0,`;

  const newCheckpoint =
`          gapQueries,

          gapQuestions,

          nextGapQueryIndex:0,`;

  if (
    !dossierText.includes(
      oldCheckpoint
    )
  ) {
    throw new Error(
      "No encontré checkpoint gapQueries."
    );
  }

  dossierText =
    dossierText.replace(
      oldCheckpoint,
      newCheckpoint
    );

  console.log(
    "✅ gapQuestions guardadas en checkpoint."
  );
}

// Reensamblar DOSSIER

worker =
  worker.slice(
    0,
    dossier.start
  ) +
  dossierText +
  worker.slice(
    dossier.end
  );

// ==========================================================
// 6. GAP_EVIDENCE USA LAS PREGUNTAS ESPECÍFICAS
// ==========================================================

const gapEvidence =
  section(
    worker,
    '    if(checkpoint.step==="GAP_EVIDENCE"){',
    '    if(checkpoint.step==="DOSSIER"){',
    "GAP_EVIDENCE"
  );

let gapEvidenceText =
  gapEvidence.text;

if (
  !gapEvidenceText.includes(
    "(checkpoint.gapQuestions||[]).length"
  )
) {

  const oldQuestions =
`          questions:
            checkpoint.strategy
              ?.questions||[]`;

  const newQuestions =
`          questions:
            (checkpoint.gapQuestions||[]).length
              ? checkpoint.gapQuestions
              : checkpoint.strategy
                  ?.questions||[]`;

  if (
    !gapEvidenceText.includes(
      oldQuestions
    )
  ) {
    throw new Error(
      "No encontré questions generales en GAP_EVIDENCE."
    );
  }

  gapEvidenceText =
    gapEvidenceText.replace(
      oldQuestions,
      newQuestions
    );

  console.log(
    "✅ GAP_EVIDENCE analiza exactamente los gaps."
  );
}

worker =
  worker.slice(
    0,
    gapEvidence.start
  ) +
  gapEvidenceText +
  worker.slice(
    gapEvidence.end
  );

// ==========================================================
// 7. VALIDACIÓN ESTÁTICA WORKER
// ==========================================================

const workerRequirements = [
  "criticalGapsForClosure",
  "highGapsForClosure",
  "gapQuestions",
  "gapQuestionIdByGap",
  "questionIds:gapQuestionId?[gapQuestionId]:[]",
  "(checkpoint.gapQuestions||[]).length"
];

for (
  const marker of workerRequirements
) {

  if (
    !worker.includes(marker)
  ) {
    throw new Error(
      `Worker 11D.4 incompleto: ${marker}`
    );
  }
}

write(
  workerFile,
  worker
);

// ==========================================================
// 8. TESTS 11D.4
// ==========================================================

let tests =
  read(testsFile);

if (
  !tests.includes(
    "11D.4 prioriza CRITICAL gaps"
  )
) {

  const lines =
    tests.split("\n");

  const index =
    lines.findIndex(
      line =>
        line.includes(
          "Worker secret server-side"
        )
    );

  if (index < 0) {
    throw new Error(
      "No encontré punto de inserción de tests 11D.4."
    );
  }

  const additions = [

    'check("11D.4 prioriza CRITICAL gaps",worker.includes("criticalGapsForClosure")&&worker.includes("highGapsForClosure"));',

    'check("11D.4 crea preguntas específicas por gap",worker.includes("gapQuestions")&&worker.includes("gapQuestionIdByGap"));',

    'check("11D.4 GAP_EVIDENCE usa gapQuestions",worker.includes("(checkpoint.gapQuestions||[]).length"));',

    'check("11D.4 Discovery conoce propósito",runtime.includes(\'Research purpose: ${input.query.purpose || "General research"}\'));',

    'check("11D.4 Gap Detector reevalúa cierre",runtime.includes("Do not repeat a gap that is already resolved"));'
  ];

  lines.splice(
    index,
    0,
    ...additions,
    ""
  );

  tests =
    lines.join("\n");

  write(
    testsFile,
    tests
  );

  console.log(
    "✅ 5 tests 11D.4 añadidos."
  );

} else {

  console.log(
    "ℹ️ Tests 11D.4 ya instalados."
  );
}

console.log("");
console.log(
  "============================================================"
);
console.log(
  " GENELIBROS 11D.4 PATCH APLICADO"
);
console.log(
  "============================================================"
);
console.log(
  "✅ CRITICAL-first"
);
console.log(
  "✅ Gap-specific questions"
);
console.log(
  "✅ Query -> Gap linkage"
);
console.log(
  "✅ Targeted Google Grounding"
);
console.log(
  "✅ Gap closure re-evaluation"
);
console.log(
  "✅ Quality Gate NO modificado"
);
