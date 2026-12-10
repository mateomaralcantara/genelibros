import { readWorkerSource } from "../tests/read-worker.mjs";
import fs from "node:fs";
const read = (f) => fs.readFileSync(f, "utf8");
const sql = read("sql/harness-p0-job-scope.sql");
const worker = readWorkerSource();
const guard = worker; // el Credit Guard está consolidado en el worker
const runner = read("scripts/run-research-worker-local.mjs");
const checks = [
  ["SQL: claim scoped exige job_id", /research_claim_job_scoped[\s\S]*?p_job_id is null then raise exception/.test(sql)],
  ["SQL: claim scoped filtra por id", /where id=p_job_id and dead_letter_at is null/.test(sql)],
  ["SQL: nuevos estados en constraint", /'BUDGET_PAUSED','NEEDS_REVIEW'/.test(sql)],
  ["SQL: COMPLETED requiere dossier", /exists\(select 1 from public\.research_dossiers where job_id=p_job_id\)/.test(sql)],
  ["SQL: sin dossier -> NEEDS_REVIEW", /status='NEEDS_REVIEW'[\s\S]*NO_DOSSIER/.test(sql)],
  ["SQL: pausa por presupuesto", /status='BUDGET_PAUSED'/.test(sql)],
  ["SQL: BUDGET_PAUSED/NEEDS_REVIEW no reclamables", !/research_claim_job[\s\S]{0,400}BUDGET_PAUSED/.test(sql.replace(/research_pause_job_budget[\s\S]*/, ""))],
  ["SQL: funciones sin acceso anon/authenticated", (sql.match(/revoke all on function/g) || []).length >= 4],
  ["Worker: usa claim scoped si hay job_id", worker.includes('"research_claim_job_scoped"') && worker.includes("x-research-job-id")],
  ["Worker: valida formato UUID", worker.includes("HARNESS_P0: job_id invalido")],
  ["Worker: RESEARCH_REQUIRE_JOB_ID bloquea claim global", worker.includes("RESEARCH_REQUIRE_JOB_ID")],
  ["Guard: presupuesto agotado -> BUDGET_PAUSED", guard.includes("research_pause_job_budget") && guard.includes('status:"BUDGET_PAUSED"')],
  ["Guard: ya no declara COMPLETED al agotar presupuesto", !guard.includes('step:"COMPLETED",budgetGuardHit')],
  ["Runner: soporta --job y envia header", runner.includes('"--job"') && runner.includes("x-research-job-id")],
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed++; }
if (failed) { console.error(`\nHARNESS P0: ${failed} fallo(s)`); process.exit(1); }
console.log(`\nHARNESS P0: ${checks.length}/${checks.length} OK`);
