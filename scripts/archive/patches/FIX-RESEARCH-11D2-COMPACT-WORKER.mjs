import fs from "node:fs";

const workerFile = "api/research-worker.ts";
const testsFile  = "scripts/research-11d-tests.mjs";
const runtimeFile =
  "src/server/research-intelligence-runtime.ts";
const typesFile =
  "src/lib/research-intelligence/types.ts";

let worker =
  fs.readFileSync(workerFile, "utf8");

// ==========================================================
// 1. PATCH EXACTO DEL GATE COMPACTO
// ==========================================================

const oldCompact =
  'if(source.extractionStatus!=="EXTRACTED")return release(';

const newCompact =
  'if(source.extractionStatus!=="EXTRACTED"&&!String(source.groundingExcerpt||"").trim())return release(';

if (worker.includes(newCompact)) {

  console.log(
    "ℹ️ Gate grounding ya estaba aplicado."
  );

} else {

  const count =
    worker.split(oldCompact).length - 1;

  console.log(
    "Gate compacto encontrado:",
    count
  );

  if (count !== 1) {

    throw new Error(
      `Esperaba 1 gate compacto EVIDENCE; encontré ${count}.`
    );
  }

  worker =
    worker.replace(
      oldCompact,
      newCompact
    );

  console.log(
    "✅ Gate EVIDENCE compacto actualizado."
  );
}

fs.writeFileSync(
  workerFile,
  worker,
  "utf8"
);

// ==========================================================
// 2. AÑADIR TESTS 11D.2
// ==========================================================

let tests =
  fs.readFileSync(
    testsFile,
    "utf8"
  );

if (
  !tests.includes(
    "11D.2 captura groundingSupports"
  )
) {

  const marker =
    'check("Discovery usa grounding metadata", runtime.includes("groundingMetadata"));';

  if (!tests.includes(marker)) {

    throw new Error(
      "No encontré marker de grounding metadata."
    );
  }

  tests = tests.replace(
    marker,
    `${marker}

check(
  "11D.2 captura groundingSupports",
  runtime.includes("groundingSupports")
);

check(
  "11D.2 preserva groundingExcerpt",
  runtime.includes("groundingExcerpt")
);

check(
  "11D.2 Evidence usa grounding fallback",
  runtime.includes(
    "GOOGLE_SEARCH_GROUNDING_SUPPORT"
  )
);

check(
  "11D.2 worker procesa grounding aunque falle extracción",
  worker.includes(
    'source.extractionStatus!=="EXTRACTED"&&!String(source.groundingExcerpt||"").trim()'
  )
);`
  );

  console.log(
    "✅ 4 tests 11D.2 añadidos."
  );

} else {

  console.log(
    "ℹ️ Tests 11D.2 ya estaban presentes."
  );
}

fs.writeFileSync(
  testsFile,
  tests,
  "utf8"
);

// ==========================================================
// 3. VALIDAR ESTADO REAL
// ==========================================================

const runtime =
  fs.readFileSync(
    runtimeFile,
    "utf8"
  );

const types =
  fs.readFileSync(
    typesFile,
    "utf8"
  );

const finalWorker =
  fs.readFileSync(
    workerFile,
    "utf8"
  );

const checks = [
  [
    "ResearchSource groundingExcerpt",
    types.includes(
      "groundingExcerpt?:"
    )
  ],

  [
    "ResearchSource groundingSupportCount",
    types.includes(
      "groundingSupportCount?:"
    )
  ],

  [
    "Runtime groundingSupports",
    runtime.includes(
      "groundingSupports"
    )
  ],

  [
    "Runtime groundingExcerpt",
    runtime.includes(
      "groundingExcerpt"
    )
  ],

  [
    "Runtime Evidence fallback",
    runtime.includes(
      "GOOGLE_SEARCH_GROUNDING_SUPPORT"
    )
  ],

  [
    "Worker grounding gate",
    finalWorker.includes(
      'source.extractionStatus!=="EXTRACTED"&&!String(source.groundingExcerpt||"").trim()'
    )
  ]
];

for (const [name, ok] of checks) {

  if (!ok) {

    throw new Error(
      `11D.2 incompleta: ${name}`
    );
  }

  console.log(
    `✅ ${name}`
  );
}

console.log("");
console.log(
  "=============================================="
);

console.log(
  " GENELIBROS 11D.2 INTEGRACION COMPLETA"
);

console.log(
  "=============================================="
);
