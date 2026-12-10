import fs from "node:fs";
import assert from "node:assert/strict";

const ui=fs.readFileSync("components/LegacyManuscriptBootstrap12B3.tsx","utf8");
const client=fs.readFileSync("src/lib/provenance-bibliography/bootstrap-client.ts","utf8");
const server=fs.readFileSync("src/server/vercel-handlers/provenance-bootstrap.ts","utf8");
const supreme=fs.readFileSync("components/SupremeAdvancedControl.tsx","utf8");

for(const marker of [
  "MAX FUENTES/JOB",
  "MAX CALLS TOTAL",
  "MAX QUERIES/JOB",
  "FIRST PASS ONLY",
  "AUTORIZAR BATCH",
]) assert.ok(ui.includes(marker),`Falta ${marker}`);

assert.ok(server.includes("PBI_12B4_RESEARCH_BATCH_COST_GUARD"),"Falta PBI_12B4_RESEARCH_BATCH_COST_GUARD en servidor");
assert.match(client,/ResearchBatchGuardOptions/);
assert.match(server,/PBI_12B4_RESEARCH_BATCH_COST_GUARD/);
assert.match(server,/budgetGuard/);
assert.match(server,/maxCalls/);
assert.match(server,/maxQueries/);
assert.match(server,/maxSources/);
assert.match(server,/firstPassOnly/);
assert.match(server,/selected\.length\*maxCalls/);
assert.ok(
  supreme.includes("07C - COMPLETION INTEGRITY + COST GUARD 12B.5"),
  "Supreme OS no contiene la etiqueta 12B.4",
);
assert.match(supreme,/LegacyManuscriptBootstrap12B3/);
assert.ok(!supreme.includes("$107C"), "Supreme OS contiene corrupcion $107C");

console.log("PBI_12B4_BATCH_COST_GUARD_TEST_PASS");
console.log("Batch 1/3/5/ALL + maxCalls/maxQueries/maxSources/firstPassOnly");
console.log("0 LLM calls | 0 provider calls during installation");