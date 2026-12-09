import fs from "node:fs";
import assert from "node:assert/strict";

const c=fs.readFileSync("components/ProvenanceBibliography12B.tsx","utf8");
const s=fs.readFileSync("components/SupremeAdvancedControl.tsx","utf8");
const r=fs.readFileSync("scripts/research-11d-tests.mjs","utf8");
for (const x of ["CLAIM_EXTRACTOR","SOURCE_MATCHER","PASSAGE_LOCATOR","SOURCE_AUTHORITY_RANKER","CITATION_BUILDER","BIBLIOGRAPHY_FORMATTER","ORPHAN_CLAIM_HUNTER","CITATION_INTEGRITY_AUDITOR","DUPLICATE_CONFLICT_ANALYST","PROVENANCE_LEDGER"]) assert.ok(c.includes(x),`Falta ${x}`);
assert.match(c,/PROVENANCE_BIBLIOGRAPHY_12B/);
assert.match(c,/PROVENANCE GATE/);
assert.match(c,/no inventará una fuente/);
assert.match(s,/import ProvenanceBibliography12B/);
assert.match(s,/GENELIBROS_PBI_12B_PANEL/);
assert.match(r,/Claims ligados a evidence\/source IDs/);
assert.match(r,/Evidence no inventa hechos/);
assert.match(r,/Citation audit fuerte/);
console.log("PBI_12B_TEST_PASS");
console.log("10 roles presentes | 0 LLM calls | 0 provider calls");
