// Verifica que el código fuente YA contiene todos los parches históricos.
// Copia src/ api/ scripts/ a un directorio temporal, re-ejecuta los 12 parches archivados
// y exige que no cambien nada (idempotencia). Si hay diferencias, el repo y lo que se
// despliega han divergido. 0 LLM, 0 red. No modifica el repositorio.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ORDER = [
  "patch-research-gap-source-cap", "patch-research-document-ingestion", "patch-pdf-parse-node-runtime",
  "patch-research-evidence-semantics", "patch-research-credit-guard", "patch-research-router-preauth",
  "patch-deep-work-v58", "patch-deep-work-credit-guard", "patch-deep-work-model-compat",
  "patch-deep-work-json-sanitizer", "patch-deep-work-longform-text", "patch-deep-work-research-override",
];
// Parches que apuntaban al research-worker monolítico: ese archivo se dividió en
// src/server/research-worker/step-*.ts y ya no tiene las anclas. Su comportamiento
// está cubierto por scripts/research-*-tests.mjs (que el gate ejecuta).
const SPLIT_TARGETS = new Set(["patch-research-gap-source-cap", "patch-research-document-ingestion", "patch-research-credit-guard"]);
const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "genelibros-verify-"));
for (const d of ["src", "api", "scripts"]) fs.cpSync(path.join(ROOT, d), path.join(tmp, d), { recursive: true });
for (const f of ["package.json", "tsconfig.json"]) if (fs.existsSync(f)) fs.copyFileSync(f, path.join(tmp, f));

for (const name of ORDER) {
  if (SPLIT_TARGETS.has(name)) continue;
  const script = path.join(ROOT, "scripts", "archive", "patches", `${name}.mjs`);
  const r = spawnSync(process.execPath, [script], { cwd: tmp, encoding: "utf8" });
  if (r.status !== 0) { console.error(`FAIL ${name}\n${(r.stderr || r.stdout).slice(-400)}`); process.exit(1); }
}

const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p, out) : out.push(p); } return out; };
const drift = [];
for (const d of ["src", "api"]) for (const f of walk(path.join(tmp, d))) {
  const rel = path.relative(tmp, f);
  if (fs.readFileSync(f, "utf8") !== fs.readFileSync(path.join(ROOT, rel), "utf8")) drift.push(rel);
}
for (const f of fs.readdirSync(path.join(tmp, "scripts")).filter((n) => n.endsWith(".template.txt"))) {
  if (fs.readFileSync(path.join(tmp, "scripts", f), "utf8") !== fs.readFileSync(path.join(ROOT, "scripts", f), "utf8")) drift.push(`scripts/${f}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
if (drift.length) { console.error(`DRIFT: ${drift.length} archivo(s) cambiarían al re-aplicar los parches:\n  ${drift.join("\n  ")}`); process.exit(1); }
console.log(`OK: ${ORDER.length - SPLIT_TARGETS.size} parches archivados son no-op (${SPLIT_TARGETS.size} omitidos: su destino se modularizó); el código fuente ya los contiene (0 LLM, 0 red).`);
