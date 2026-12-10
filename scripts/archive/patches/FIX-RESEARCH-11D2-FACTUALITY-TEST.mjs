import fs from "node:fs";

const file =
  "scripts/research-11d-tests.mjs";

let source =
  fs.readFileSync(
    file,
    "utf8"
  );

const oldLine =
  'check("Evidence no inventa hechos",runtime.includes("Extract only evidence explicitly supported"));';

const newBlock = `check(
  "Evidence no inventa hechos",
  /extract\\s+only\\s+evidence\\s+explicitly\\s+supported/i.test(runtime) &&
  runtime.includes("Never infer missing numbers") &&
  runtime.includes("do not fill the gap from memory")
);`;

if (!source.includes(oldLine)) {

  const index =
    source.indexOf(
      "Evidence no inventa hechos"
    );

  if (index >= 0) {
    console.log("");
    console.log("Contexto real:");
    console.log(
      source.slice(
        Math.max(0, index - 200),
        Math.min(
          source.length,
          index + 350
        )
      )
    );
  }

  throw new Error(
    "No encontré el test antiguo de factualidad."
  );
}

source =
  source.replace(
    oldLine,
    newBlock
  );

fs.writeFileSync(
  file,
  source,
  "utf8"
);

console.log(
  "✅ Test factuality actualizado."
);

console.log(
  "✅ Verifica evidencia soportada."
);

console.log(
  "✅ Verifica prohibición de inferir datos faltantes."
);

console.log(
  "✅ Verifica prohibición de completar desde memoria."
);
