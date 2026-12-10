// Prueba el SQL REAL (research-11d-engine + harness-p0) en Postgres embebido (PGlite). 0 LLM, 0 red.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

let PGlite;
try { ({ PGlite } = await import("@electric-sql/pglite")); } catch { /* opcional */ }
const skip = PGlite ? false : "instala @electric-sql/pglite (npm i -D @electric-sql/pglite) para ejecutar las pruebas de SQL";

const U = "11111111-1111-1111-1111-111111111111";
const P = "22222222-2222-2222-2222-222222222222";
const ids = { A: "aaaaaaaa-0000-0000-0000-000000000001", B: "aaaaaaaa-0000-0000-0000-000000000002", C: "aaaaaaaa-0000-0000-0000-000000000003" };

async function freshDb() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select '${U}'::uuid $$;
    create table public.projects (id uuid primary key);
    insert into auth.users values ('${U}');
    insert into public.projects values ('${P}');
  `);
  // PGlite no incluye pgcrypto; gen_random_uuid() ya es nativo desde PG13.
  await db.exec(fs.readFileSync("sql/research-11d-engine.sql", "utf8").replace(/create extension if not exists pgcrypto;/g, ""));
  await db.exec(fs.readFileSync("sql/harness-p0-job-scope.sql", "utf8"));
  for (const [k, id] of Object.entries(ids)) {
    await db.query(`insert into public.research_jobs(id,user_id,project_id,chapter_number,topic,idempotency_key) values ($1,$2,$3,$4,$5,$6)`, [id, U, P, k.charCodeAt(0) - 64, `tema ${k}`, `k-${k}`]);
  }
  return db;
}
const status = async (db, id) => (await db.query(`select status from public.research_jobs where id=$1`, [id])).rows[0].status;
const addDossier = (db, id) => db.query(`insert into public.research_dossiers(job_id,user_id,project_id,topic,model,result) values ($1,$2,$3,'t','m','{}'::jsonb)`, [id, U, P]);

test("claim scoped toma SOLO el job autorizado y deja los demás en cola", { skip }, async () => {
  const db = await freshDb();
  const r = await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.B]);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].id, ids.B);
  assert.equal(await status(db, ids.B), "RUNNING");
  assert.equal(await status(db, ids.A), "QUEUED");
  assert.equal(await status(db, ids.C), "QUEUED");
});

test("el claim global heredado SÍ toma cualquier job (por eso el worker usa el scoped)", { skip }, async () => {
  const db = await freshDb();
  const r = await db.query(`select * from public.research_claim_job('w1',240)`);
  assert.equal(r.rows.length, 1); // evidencia del riesgo P0 original
});

test("claim scoped: id inexistente → 0 filas; id nulo → error", { skip }, async () => {
  const db = await freshDb();
  const none = await db.query(`select * from public.research_claim_job_scoped('w1','ffffffff-0000-0000-0000-00000000ffff',240)`);
  assert.equal(none.rows.length, 0);
  await assert.rejects(() => db.query(`select * from public.research_claim_job_scoped('w1',null,240)`), /job_id es obligatorio/);
});

test("un job RUNNING con lease vigente no se puede reclamar por otro worker", { skip }, async () => {
  const db = await freshDb();
  await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.A]);
  const again = await db.query(`select * from public.research_claim_job_scoped('w2',$1,240)`, [ids.A]);
  assert.equal(again.rows.length, 0);
});

test("complete SIN dossier → NEEDS_REVIEW (nunca COMPLETED)", { skip }, async () => {
  const db = await freshDb();
  await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.A]);
  const ok = await db.query(`select public.research_complete_job($1,'w1','{"budgetExhausted":true}'::jsonb,'{}'::jsonb) as ok`, [ids.A]);
  assert.equal(ok.rows[0].ok, true);
  assert.equal(await status(db, ids.A), "NEEDS_REVIEW");
  const res = (await db.query(`select result from public.research_jobs where id=$1`, [ids.A])).rows[0].result;
  assert.equal(res.output_validated, false);
  assert.equal(res.reason, "NO_DOSSIER");
});

test("complete CON dossier → COMPLETED", { skip }, async () => {
  const db = await freshDb();
  await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.A]);
  await addDossier(db, ids.A);
  await db.query(`select public.research_complete_job($1,'w1','{}'::jsonb,'{}'::jsonb)`, [ids.A]);
  assert.equal(await status(db, ids.A), "COMPLETED");
});

test("complete por un worker que no es dueño no cambia nada", { skip }, async () => {
  const db = await freshDb();
  await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.A]);
  await addDossier(db, ids.A);
  const r = await db.query(`select public.research_complete_job($1,'intruso','{}'::jsonb,'{}'::jsonb) as ok`, [ids.A]);
  assert.equal(r.rows[0].ok, false);
  assert.equal(await status(db, ids.A), "RUNNING");
});

test("presupuesto agotado → BUDGET_PAUSED, no reclamable, y se reanuda con más tope", { skip }, async () => {
  const db = await freshDb();
  await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.A]);
  await db.query(`select public.research_pause_job_budget($1,'w1','{"budgetExhausted":true}'::jsonb,'{"budgetGuard":{"maxCalls":18},"step":"VERIFY"}'::jsonb)`, [ids.A]);
  assert.equal(await status(db, ids.A), "BUDGET_PAUSED");
  const scoped = await db.query(`select * from public.research_claim_job_scoped('w1',$1,240)`, [ids.A]);
  assert.equal(scoped.rows.length, 0);
  // el claim global solo puede tomar B o C, nunca el pausado
  for (let i = 0; i < 3; i++) { const g = await db.query(`select * from public.research_claim_job('w9',240)`); if (g.rows[0]) assert.notEqual(g.rows[0].id, ids.A); }
  const resumed = await db.query(`select public.research_resume_budget_paused($1,10) as ok`, [ids.A]);
  assert.equal(resumed.rows[0].ok, true);
  const row = (await db.query(`select status,checkpoint from public.research_jobs where id=$1`, [ids.A])).rows[0];
  assert.equal(row.status, "QUEUED");
  assert.equal(row.checkpoint.budgetGuard.maxCalls, 28);
  assert.equal(row.checkpoint.step, "VERIFY", "conserva el checkpoint");
});

test("la restricción de estados rechaza valores inválidos y acepta los nuevos", { skip }, async () => {
  const db = await freshDb();
  await assert.rejects(() => db.query(`update public.research_jobs set status='INVENTADO' where id=$1`, [ids.A]));
  await db.query(`update public.research_jobs set status='NEEDS_REVIEW' where id=$1`, [ids.A]);
  assert.equal(await status(db, ids.A), "NEEDS_REVIEW");
});

test("anon/authenticated no pueden ejecutar las funciones del worker", { skip }, async () => {
  const db = await freshDb();
  const r = await db.query(`select has_function_privilege('authenticated','public.research_claim_job_scoped(text,uuid,integer)','execute') as a, has_function_privilege('anon','public.research_complete_job(uuid,text,jsonb,jsonb)','execute') as b, has_function_privilege('authenticated','public.research_pause_job_budget(uuid,text,jsonb,jsonb)','execute') as c`);
  assert.deepEqual(r.rows[0], { a: false, b: false, c: false });
});

test("harness_events: se puede insertar, es append-only y no es escribible por anon/authenticated", { skip }, async () => {
  const db = await freshDb();
  await db.exec(fs.readFileSync("sql/harness-events.sql", "utf8"));
  await db.query(`insert into public.harness_events(job_id,seq,type,data,worker_id) values ($1,1,'JOB_CLAIMED','{"step":"INIT"}'::jsonb,'w1')`, [ids.A]);
  const n = await db.query(`select count(*)::int as n from public.harness_events where job_id=$1`, [ids.A]);
  assert.equal(n.rows[0].n, 1);
  await assert.rejects(() => db.query(`update public.harness_events set type='X'`), /append-only/);
  await assert.rejects(() => db.query(`delete from public.harness_events`), /append-only/);
  const p = await db.query(`select has_table_privilege('authenticated','public.harness_events','insert') as i, has_table_privilege('anon','public.harness_events','delete') as d`);
  assert.deepEqual(p.rows[0], { i: false, d: false });
});

test("harness_events: la BD numera seq por job aunque cada tick envíe seq=1, y es append-only", { skip }, async () => {
  const db = await freshDb();
  await db.exec(fs.readFileSync("sql/harness-events.sql", "utf8"));
  for (let i = 0; i < 3; i++) await db.query(`insert into public.harness_events(job_id,seq,type) values ($1,1,'JOB_CLAIMED')`, [ids.A]);
  await db.query(`insert into public.harness_events(job_id,seq,type) values ($1,1,'BUDGET_PAUSED')`, [ids.A]);
  await db.query(`insert into public.harness_events(job_id,seq,type) values ($1,1,'JOB_CLAIMED')`, [ids.B]);
  const a = (await db.query(`select seq,type from public.harness_events where job_id=$1 order by id`, [ids.A])).rows;
  assert.deepEqual(a.map((r) => r.seq), [1, 2, 3, 4]);
  assert.equal(a[3].type, "BUDGET_PAUSED");
  const b = (await db.query(`select seq from public.harness_events where job_id=$1`, [ids.B])).rows;
  assert.deepEqual(b.map((r) => r.seq), [1], "cada job tiene su propia numeración");
  await assert.rejects(() => db.query(`update public.harness_events set type='X'`), /append-only/);
  await assert.rejects(() => db.query(`delete from public.harness_events`), /append-only/);
});
