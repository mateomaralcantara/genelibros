import { readWorkerSource } from "../read-worker.mjs";
// Comprueba que el Harness está CONECTADO al runtime real (no solo existe como librería).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const worker = readWorkerSource();
test("worker de Research: reclamo scoped, ledger, presupuesto en USD y eventos", () => {
  assert.match(worker, /research_claim_job_scoped/);
  assert.match(worker, /new CostLedger\(/);
  assert.match(worker, /RESEARCH_MAX_USD/);
  assert.match(worker, /RESEARCH_USD_BUDGET_EXHAUSTED/);
  assert.match(worker, /recordEvent\("BUDGET_PAUSED"/);
});
test("worker de Research: informa el estado REAL del job y no un COMPLETED asumido", () => {
  assert.match(worker, /finalState\(/);
  assert.match(worker, /select\("status"\)\.eq\("id",job\.id\)/);
  assert.match(worker, /research_pause_job_budget/);
  assert.doesNotMatch(worker, /budgetCompleteError[\s\S]{0,400}research_complete_job/);
});
test("API: la ruta de misiones está enrutada y autenticada", () => {
  const router = fs.readFileSync("api/research-intelligence.ts", "utf8");
  const handler = fs.readFileSync("src/server/vercel-handlers/harness-mission.ts", "utf8");
  const vercel = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
  assert.match(router, /case "mission"/);
  assert.ok(vercel.rewrites.some((r) => r.source === "/api/harness-mission"));
  assert.match(handler, /planMission/);
  assert.match(handler, /No autenticado/);
  assert.match(handler, /user_id", user\.id/, "verifica propiedad del proyecto");
});
test("Provenance usa el contrato de evidencia y deja de fijar orphan_citations en 0", () => {
  const src = fs.readFileSync("src/server/provenance-bibliography-runtime.ts", "utf8");
  assert.match(src, /validateGraph\(contractGraph\)/);
  assert.doesNotMatch(src, /orphan_citations: 0,/);
});
test("producción no parchea el código en el build", () => {
  const vercel = JSON.parse(fs.readFileSync("vercel.json", "utf8"));
  assert.equal(vercel.buildCommand, "vite build");
  const scripts = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts;
  const patching = Object.entries(scripts).filter(([, v]) => /scripts\/(patch|fix)-/i.test(String(v)));
  assert.deepEqual(patching, []);
});
