import fs from "node:fs";

const file = "scripts/research-11d-tests.mjs";

let source = fs.readFileSync(file, "utf8");

const oldCheck =
  /check\(\s*["']Extractor limita respuesta web["']\s*,\s*runtime\.includes\(["']1_500_000["']\)\s*\);/;

if (!oldCheck.test(source)) {
  throw new Error(
    "No encontré el test antiguo de límite web."
  );
}

source = source.replace(
  oldCheck,
  `check(
  "Extractor limita respuesta web",
  runtime.includes("MAX_FETCH_BYTES = 2_000_000") &&
  runtime.includes("readResponseTextLimited") &&
  runtime.includes("reader.cancel")
);`
);

fs.writeFileSync(file, source, "utf8");

console.log("✅ Test 11D actualizado al Safe Extractor V2.");
