import fs from "node:fs";
import assert from "node:assert/strict";

const must = [
  "src/lib/provenance-bibliography/types.ts",
  "src/lib/provenance-bibliography/client.ts",
  "src/server/provenance-bibliography-runtime.ts",
  "src/server/vercel-handlers/provenance-jobs.ts",
  "src/server/vercel-handlers/provenance-worker.ts",
  "src/server/vercel-handlers/provenance-gate.ts",
  "api/provenance-jobs.ts",
  "api/provenance-worker.ts",
  "api/provenance-gate.ts",
  "sql/provenance-12b-engine.sql",
];

for (const file of must) {
  assert.ok(fs.existsSync(file), `Falta ${file}`);
}

const sql = fs.readFileSync("sql/provenance-12b-engine.sql", "utf8");
for (const table of [
  "pbi_jobs",
  "pbi_claims",
  "pbi_claim_evidence",
  "pbi_bibliography_entries",
  "pbi_audits",
]) {
  assert.ok(sql.includes(table), `SQL no contiene ${table}`);
}
assert.match(sql, /enable row level security/i);
assert.match(sql, /claim_pbi_job/i);
assert.match(sql, /for update skip locked/i);
assert.match(sql, /service_role/i);

const runtime = fs.readFileSync("src/server/provenance-bibliography-runtime.ts", "utf8");
assert.match(runtime, /research_sources/);
assert.match(runtime, /research_evidence/);
assert.match(runtime, /research_claims/);
assert.match(runtime, /criticalUnsupported/);
assert.match(runtime, /bibliographyEntry/);
assert.match(runtime, /gatePassed/);

const auto = fs.readFileSync("components/AutonomousPublishingOS.tsx", "utf8");
assert.match(auto, /assertProvenanceGate/);
assert.match(auto, /PBI_12B_PUBLISHING_GATE/);
assert.ok(
  auto.indexOf("assertProvenanceGate(project.id)") <
    auto.indexOf("runOs4PublishingPlan(project, onEvent)"),
  "Gate debe ejecutarse antes de Publishing Director",
);

const ui = fs.readFileSync("components/ProvenanceBibliography12B.tsx", "utf8");
assert.match(ui, /PBI_PHASE2_SERVER_AUDIT/);
assert.match(ui, /AUDITAR LIBRO/);
assert.match(ui, /PUBLISHING GATE/);

const client = fs.readFileSync("src/lib/provenance-bibliography/client.ts", "utf8");
assert.match(client, /PUBLISHING BLOQUEADO POR PBI 12B/);

console.log("PBI_12B_PHASE2_TEST_PASS");
console.log("Persistence + worker + full-book audit + publishing gate present");
console.log("0 LLM calls | 0 provider calls");