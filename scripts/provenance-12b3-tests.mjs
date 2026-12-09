import fs from "node:fs";
import assert from "node:assert/strict";

for (const file of [
  "components/LegacyManuscriptBootstrap12B3.tsx",
  "src/lib/provenance-bibliography/bootstrap-client.ts",
  "src/server/vercel-handlers/provenance-bootstrap.ts",
  "api/provenance-bootstrap.ts",
]) assert.ok(fs.existsSync(file),`Falta ${file}`);

const ui=fs.readFileSync("components/LegacyManuscriptBootstrap12B3.tsx","utf8");
const server=fs.readFileSync("src/server/vercel-handlers/provenance-bootstrap.ts","utf8");
const supreme=fs.readFileSync("components/SupremeAdvancedControl.tsx","utf8");

assert.match(ui,/PREPARAR PLAN 0\$/);
assert.match(ui,/AUTORIZAR Y ENCOLAR RESEARCH/);
assert.match(ui,/window\.confirm/);
assert.match(ui,/RESEARCH REQUIRED/);
assert.match(ui,/0 LLM \/ 0 provider calls/);

assert.match(server,/LEGACY_BOOTSTRAP_PLAN/);
assert.match(server,/LEGACY_RESEARCH_AUTHORIZATION/);
assert.match(server,/EXPLICIT_USER_APPROVAL/);
assert.match(server,/research_jobs/);
assert.match(server,/factualHints/);
assert.match(server,/idempotency_key/);
assert.match(server,/depth:"SUPREME"/);
assert.match(server,/max_sources:12/);
assert.match(server,/PBI_12B3_LEGACY_BOOTSTRAP/);

assert.ok(!/gemini|openai|anthropic|claude/i.test(server));
assert.ok(!/fetch\(\s*["']https?:\/\//i.test(server));

assert.match(supreme,/GENELIBROS_PBI_12B3_LEGACY_BOOTSTRAP/);
assert.match(supreme,/LegacyManuscriptBootstrap12B3/);

console.log("PBI_12B3_LEGACY_BOOTSTRAP_TEST_PASS");
console.log("Plan 0$ + explicit authorization + Research queue");
console.log("Installer/runtime planning: 0 LLM calls | 0 provider calls");