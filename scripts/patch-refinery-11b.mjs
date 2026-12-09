import fs from "node:fs";
import path from "node:path";

const root = process.argv[2] ? path.resolve(process.argv[2]) : process.cwd();

const registryPath = path.join(root, "src/lib/brain/agent-registry.ts");
if (!fs.existsSync(registryPath)) {
  throw new Error(
    "No existe src/lib/brain/agent-registry.ts. Instala primero Fase 11A.",
  );
}

let registry = fs.readFileSync(registryPath, "utf8");

const plannedNeedle =
  'planned("MANUSCRIPT_AUDITOR", "REFINERY", "Diagnóstico global de un manuscrito terminado.", ["manuscript_audit", "book_score", "editorial_diagnosis"], "DEEP"),';

const readyReplacement =
  'ready("MANUSCRIPT_AUDITOR", "REFINERY", "Diagnóstico global de un manuscrito terminado.", ["manuscript_audit", "book_score", "editorial_diagnosis"], "DEEP", { legacyOs4: false }),';

if (registry.includes(plannedNeedle)) {
  registry = registry.replace(plannedNeedle, readyReplacement);
} else if (!registry.includes(readyReplacement)) {
  throw new Error(
    "No pude localizar MANUSCRIPT_AUDITOR de 11A. No haré un parche ambiguo.",
  );
}

fs.writeFileSync(registryPath, registry, "utf8");

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
pkg.scripts ||= {};
pkg.scripts["refinery:11b:test"] = "node scripts/refinery-11b-tests.mjs";
pkg.scripts["refinery:verify"] =
  "npm run brain:11a:test && npm run refinery:11b:test && npm run typecheck && npm run build";
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, "utf8");

console.log("✅ MANUSCRIPT_AUDITOR: PLANNED -> READY");
console.log("✅ package.json: refinery:11b:test + refinery:verify");
