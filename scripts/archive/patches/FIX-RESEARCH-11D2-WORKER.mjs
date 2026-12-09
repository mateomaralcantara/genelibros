import fs from "node:fs";

const workerFile = "api/research-worker.ts";
const testsFile  = "scripts/research-11d-tests.mjs";

let worker = fs.readFileSync(workerFile, "utf8");

// ==========================================================
// 1. CAMBIAR GATE DE EVIDENCE
// ==========================================================

if (
  !worker.includes(
    '!String(source.groundingExcerpt || "").trim()'
  )
) {

  const gateRegex =
    /if\s*\(\s*source\.extractionStatus\s*!==\s*["']EXTRACTED["']\s*\)\s*\{/;

  const match = worker.match(gateRegex);

  if (!match || match.index == null) {

    const index =
      worker.indexOf("source.extractionStatus");

    console.log("");
    console.log("CONTEXTO DEL WORKER:");

    if (index >= 0) {
      console.log(
        worker.slice(
          Math.max(0, index - 500),
          Math.min(worker.length, index + 900)
        )
      );
    }

    throw new Error(
      "No pude localizar el gate extractionStatus del worker."
    );
  }

  worker = worker.replace(
    gateRegex,
    `if (
      source.extractionStatus !== "EXTRACTED" &&
      !String(source.groundingExcerpt || "").trim()
    ) {`
  );

  console.log(
    "✅ Gate EVIDENCE actualizado."
  );

} else {

  console.log(
    "ℹ️ Gate EVIDENCE ya estaba actualizado."
  );
}

// ==========================================================
// 2. PERSISTENCIA: USAR GROUNDING CUANDO NO HAY EXCERPT
// ==========================================================

if (
  !worker.includes(
    "source.excerpt || source.groundingExcerpt"
  )
) {

  const excerptRegex =
    /excerpt\s*:\s*source\.excerpt\s*\?\s*String\s*\(\s*source\.excerpt\s*\)\.slice\s*\(\s*0\s*,\s*4000\s*\)\s*:\s*null\s*,?/;

  if (excerptRegex.test(worker)) {

    worker = worker.replace(
      excerptRegex,
      `excerpt:
        source.excerpt || source.groundingExcerpt
          ? String(
              source.excerpt ||
              source.groundingExcerpt
            ).slice(0, 4000)
          : null,`
    );

    console.log(
      "✅ Persistencia excerpt + grounding actualizada."
    );

  } else {

    console.log(
      "⚠️ No encontré el patrón antiguo de excerpt; continuaré porque no bloquea la ejecución."
    );
  }
}

// ==========================================================
// 3. METADATA DE GROUNDING
// ==========================================================

if (
  !worker.includes(
    "groundingEvidenceAvailable"
  )
) {

  const metadataRegex =
    /extractionError\s*:\s*source\.extractionError\s*,/;

  if (metadataRegex.test(worker)) {

    worker = worker.replace(
      metadataRegex,
      `extractionError: source.extractionError,
        groundingSupportCount:
          source.groundingSupportCount || 0,
        groundingEvidenceAvailable:
          Boolean(source.groundingExcerpt),
        evidenceFallback:
          !source.excerpt &&
          Boolean(source.groundingExcerpt)
            ? "GOOGLE_SEARCH_GROUNDING_SUPPORT"
            : null,`
    );

    console.log(
      "✅ Metadata grounding añadida."
    );

  } else {

    console.log(
      "⚠️ No encontré extractionError metadata; no es bloqueo funcional."
    );
  }
}

fs.writeFileSync(
  workerFile,
  worker,
  "utf8"
);

// ==========================================================
// 4. TESTS 11D.2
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
      "No encontré marker de grounding metadata en tests."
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
  "11D.2 worker no descarta grounding evidence",
  worker.includes("source.groundingExcerpt")
);`
  );

  console.log(
    "✅ Cuatro tests 11D.2 añadidos."
  );

} else {

  console.log(
    "ℹ️ Tests 11D.2 ya estaban añadidos."
  );
}

fs.writeFileSync(
  testsFile,
  tests,
  "utf8"
);

// ==========================================================
// 5. VALIDAR EL ESTADO COMPLETO 11D.2
// ==========================================================

const runtime =
  fs.readFileSync(
    "src/server/research-intelligence-runtime.ts",
    "utf8"
  );

const types =
  fs.readFileSync(
    "src/lib/research-intelligence/types.ts",
    "utf8"
  );

const finalWorker =
  fs.readFileSync(
    workerFile,
    "utf8"
  );

const requirements = [
  [
    "types groundingExcerpt",
    types.includes("groundingExcerpt?:")
  ],
  [
    "runtime groundingSupports",
    runtime.includes("groundingSupports")
  ],
  [
    "runtime groundingExcerpt",
    runtime.includes("groundingExcerpt")
  ],
  [
    "runtime fallback",
    runtime.includes(
      "GOOGLE_SEARCH_GROUNDING_SUPPORT"
    )
  ],
  [
    "worker groundingExcerpt",
    finalWorker.includes(
      "source.groundingExcerpt"
    )
  ],
  [
    "worker gate fallback",
    finalWorker.includes(
      '!String(source.groundingExcerpt || "").trim()'
    )
  ]
];

for (const [name, ok] of requirements) {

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
  " GENELIBROS 11D.2 INTEGRACION COMPLETADA"
);
console.log(
  "=============================================="
);
