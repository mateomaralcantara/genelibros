import fs from "node:fs";

const testsFile =
  "scripts/research-11d-tests.mjs";

const workerFile =
  "api/research-worker.ts";

let tests =
  fs.readFileSync(
    testsFile,
    "utf8"
  ).replace(/\r\n/g, "\n");

const worker =
  fs.readFileSync(
    workerFile,
    "utf8"
  );

const requiredWorkerMarkers = [
  'checkpoint.step==="GAP_DISCOVER"',
  'checkpoint.step==="GAP_RANK"',
  'checkpoint.step==="GAP_EXTRACT"',
  'checkpoint.step==="GAP_EVIDENCE"',
  "MAX_GAP_CLOSURE_PASSES = 2",
  "MAX_GAP_QUERIES_PER_PASS = 12",
  "MAX_GAP_SOURCES_PER_PASS = 6",
  "gapClosureHistory",
  "gapBaseline",
  "NO_MATERIAL_IMPROVEMENT",
  "NO_NEW_SOURCES",
  "groundingEvidenceAvailable"
];

console.log("");
console.log("=== VALIDANDO WORKER 11D.3 ===");

for (const marker of requiredWorkerMarkers) {

  if (!worker.includes(marker)) {
    throw new Error(
      `Worker incompleto: ${marker}`
    );
  }

  console.log(
    "✅",
    marker
  );
}

if (
  tests.includes(
    "11D.3 procesa GAP_DISCOVER"
  )
) {

  console.log("");
  console.log(
    "ℹ️ Tests 11D.3 ya estaban instalados."
  );

} else {

  const lines =
    tests.split("\n");

  // Preferimos insertar antes de los tests de seguridad
  // del worker. Es un marker más estable que PERSIST.
  let index =
    lines.findIndex(
      line =>
        line.includes(
          "Worker secret server-side"
        )
    );

  // Fallback 1
  if (index < 0) {
    index =
      lines.findIndex(
        line =>
          line.includes(
            "Worker heartbeat"
          )
      );
  }

  // Fallback 2
  if (index < 0) {
    index =
      lines.findIndex(
        line =>
          line.includes(
            "Jobs autentica JWT"
          )
      );
  }

  if (index < 0) {

    console.log("");
    console.log(
      "Tests relacionados con Worker:"
    );

    lines.forEach(
      (line, i) => {

        if (
          /worker|persist|heartbeat|secret/i
            .test(line)
        ) {
          console.log(
            String(i + 1).padStart(4, " "),
            line
          );
        }
      }
    );

    throw new Error(
      "No pude localizar punto seguro de inserción."
    );
  }

  console.log("");
  console.log(
    "Insertando tests antes de línea:",
    index + 1
  );

  console.log(
    "Marker real:",
    lines[index]
  );

  const additions = [

    'check("11D.3 procesa GAP_DISCOVER",worker.includes(\'checkpoint.step==="GAP_DISCOVER"\'));',

    'check("11D.3 procesa GAP_RANK",worker.includes(\'checkpoint.step==="GAP_RANK"\'));',

    'check("11D.3 procesa GAP_EXTRACT",worker.includes(\'checkpoint.step==="GAP_EXTRACT"\'));',

    'check("11D.3 procesa GAP_EVIDENCE",worker.includes(\'checkpoint.step==="GAP_EVIDENCE"\'));',

    'check("11D.3 máximo 2 rondas",worker.includes("MAX_GAP_CLOSURE_PASSES = 2"));',

    'check("11D.3 máximo 12 queries por ronda",worker.includes("MAX_GAP_QUERIES_PER_PASS = 12"));',

    'check("11D.3 máximo 6 fuentes nuevas por ronda",worker.includes("MAX_GAP_SOURCES_PER_PASS = 6"));',

    'check("11D.3 conserva historial",worker.includes("gapClosureHistory"));',

    'check("11D.3 frena sin mejora material",worker.includes("NO_MATERIAL_IMPROVEMENT"));',

    'check("11D.3 frena si no aparecen fuentes nuevas",worker.includes("NO_NEW_SOURCES"));',

    'check("11D.3 persiste grounding evidence",worker.includes("groundingEvidenceAvailable") && worker.includes("s.excerpt||s.groundingExcerpt"));'
  ];

  lines.splice(
    index,
    0,
    ...additions,
    ""
  );

  tests =
    lines.join("\n");

  fs.writeFileSync(
    testsFile,
    tests,
    "utf8"
  );

  console.log("");
  console.log(
    "✅ 11 tests 11D.3 instalados."
  );
}

console.log("");
console.log(
  "✅ FIX TESTS 11D.3 TERMINADO"
);
