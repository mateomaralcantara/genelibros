import fs from "node:fs";

const file = "scripts/research-11d-tests.mjs";

const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

const targetIndex = lines.findIndex(line =>
  line.includes("Limita respuesta web") ||
  line.includes("limita respuesta web")
);

if (targetIndex < 0) {
  console.log("Tests relacionados con respuesta/web:");

  lines.forEach((line, index) => {
    if (
      /respuesta|web|extractor/i.test(line)
    ) {
      console.log(
        String(index + 1).padStart(4, " "),
        line
      );
    }
  });

  throw new Error(
    "No encontré el test 'Limita respuesta web'."
  );
}

console.log(
  "Test localizado en línea:",
  targetIndex + 1
);

console.log("");
console.log("ANTES:");
console.log(
  lines
    .slice(
      Math.max(0, targetIndex - 2),
      Math.min(lines.length, targetIndex + 3)
    )
    .join("\n")
);

// Encontrar inicio del check(...)
let start = targetIndex;

while (
  start > 0 &&
  !lines[start].includes("check(")
) {
  start--;
}

if (!lines[start].includes("check(")) {
  throw new Error(
    "No pude localizar el inicio de check(...)."
  );
}

// Encontrar final del check
let end = targetIndex;

while (
  end < lines.length &&
  !lines[end].includes(");")
) {
  end++;
}

if (end >= lines.length) {
  throw new Error(
    "No pude localizar el final de check(...)."
  );
}

const replacement = [
  'check(',
  '  "Extractor limita respuesta web",',
  '  runtime.includes("MAX_FETCH_BYTES = 2_000_000") &&',
  '  runtime.includes("readResponseTextLimited") &&',
  '  runtime.includes("reader.cancel")',
  ');'
];

lines.splice(
  start,
  end - start + 1,
  ...replacement
);

fs.writeFileSync(
  file,
  lines.join("\n"),
  "utf8"
);

console.log("");
console.log("DESPUÉS:");
console.log(replacement.join("\n"));

console.log("");
console.log(
  "✅ Test actualizado al Safe Extractor 11D.1 V2."
);
