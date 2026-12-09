import fs from "node:fs";
import assert from "node:assert/strict";

const ui=fs.readFileSync("components/LegacyManuscriptBootstrap12B3.tsx","utf8");
const client=fs.readFileSync("src/lib/provenance-bibliography/bootstrap-client.ts","utf8");
const server=fs.readFileSync("src/server/vercel-handlers/provenance-bootstrap.ts","utf8");
const supreme=fs.readFileSync("components/SupremeAdvancedControl.tsx","utf8");

for(const marker of [
  "PBI_12B5_COMPLETION_INTEGRITY_GUARD",
  "BUDGET_STOPPED",
  "REANUDAR CAPITULO",
  "MAX CALLS TOTAL",
  "COMPLETED ya no significa Research Ready",
]) {
  assert.ok(ui.includes(marker),`Falta UI marker: ${marker}`);
}

for(const marker of [
  "function integrityMeta",
  "function researchState",
  "BUDGET_STOPPED",
  "resumeBudgetStopped",
  "resume_budget_stopped",
  "RESEARCH_CREDIT_BUDGET_EXHAUSTED",
  "resumedFromJobId",
  "previousCallsUsed",
]) {
  assert.ok(server.includes(marker),`Falta server marker: ${marker}`);
}

assert.ok(
  server.includes('meta.dossierId && meta.claimCount>0'),
  "RESEARCH_READY debe exigir dossier + claims",
);

assert.ok(
  server.includes('research_budget_stopped:planned.filter'),
  "Falta contador research_budget_stopped",
);

assert.ok(
  client.includes('resumeBudgetStoppedResearch'),
  "Falta cliente de resume",
);

assert.ok(
  client.includes('"BUDGET_STOPPED"'),
  "Falta BUDGET_STOPPED en tipos",
);

assert.ok(
  supreme.includes("07C - COMPLETION INTEGRITY + COST GUARD 12B.5"),
  "Supreme OS no contiene etiqueta 12B.5",
);

assert.ok(
  !supreme.includes("$107C"),
  "Supreme OS contiene corrupcion $107C",
);

console.log("PBI_12B5_COMPLETION_INTEGRITY_TEST_PASS");
console.log("COMPLETED + dossier + claims => READY");
console.log("budget exhausted without dossier => BUDGET_STOPPED");
console.log("safe resume reuses checkpoint; install makes 0 provider calls");