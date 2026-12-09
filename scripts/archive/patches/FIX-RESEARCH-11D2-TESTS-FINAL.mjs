import fs from "node:fs";

const testsFile =
  "scripts/research-11d-tests.mjs";

let source =
  fs.readFileSync(
    testsFile,
    "utf8"
  );

if (
  source.includes(
    "11D.2 captura groundingSupports"
  )
) {
  console.log(
    "ℹ️ Tests 11D.2 ya estaban presentes."
  );
  process.exit(0);
}

const lines =
  source.split(/\r?\n/);

const index =
  lines.findIndex(
    line =>
      line.includes(
        "Discovery usa grounding metadata"
      )
  );

if (index < 0) {

  console.log("");
  console.log(
    "Líneas relacionadas con grounding/discovery:"
  );

  lines.forEach(
    (line, i) => {

      if (
        /ground|discovery/i.test(line)
      ) {
        console.log(
          String(i + 1).padStart(4, " "),
          line
        );
      }
    }
  );

  throw new Error(
    "No encontré la etiqueta 'Discovery usa grounding metadata'."
  );
}

console.log(
  "Marker localizado en línea:",
  index + 1
);

console.log(
  "Marker real:",
  lines[index]
);

const additions = [
  "",
  "check(",
  '  "11D.2 captura groundingSupports",',
  '  runtime.includes("groundingSupports")',
  ");",
  "",
  "check(",
  '  "11D.2 preserva groundingExcerpt",',
  '  runtime.includes("groundingExcerpt")',
  ");",
  "",
  "check(",
  '  "11D.2 Evidence usa grounding fallback",',
  '  runtime.includes("GOOGLE_SEARCH_GROUNDING_SUPPORT")',
  ");",
  "",
  "check(",
  '  "11D.2 worker procesa grounding aunque falle extracción",',
  "  worker.includes(",
  `    'source.extractionStatus!=="EXTRACTED"&&!String(source.groundingExcerpt||"").trim()'`,
  "  )",
  ");"
];

lines.splice(
  index + 1,
  0,
  ...additions
);

fs.writeFileSync(
  testsFile,
  lines.join("\n"),
  "utf8"
);

console.log("");
console.log(
  "✅ 4 tests 11D.2 insertados."
);
