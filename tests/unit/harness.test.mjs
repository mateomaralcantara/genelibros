import { readWorkerSource } from "../read-worker.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { estimateCostUsd, UNKNOWN_MODEL_PRICE, CostLedger, canTransition, assertTransition, isClaimable, finalState, EventLog, planMission, authorizeJob, isJobAuthorized, nextRunnable, agentForSkill, validateGraph, fromBibliographyExpress } from "../../src/lib/harness/index.ts";

/* ---------- precios y ledger ---------- */
test("modelo conocido usa su tarifa publicada", () => {
  const c = estimateCostUsd("gemini-2.5-flash", 1_000_000, 1_000_000);
  assert.equal(c.usd, 2.8);
  assert.equal(c.estimated, false);
});
test("modelo DESCONOCIDO no cuesta 0: precio conservador y marcado estimado", () => {
  const c = estimateCostUsd("gemini-3.6-flash", 1_000_000, 100_000);
  assert.ok(c.usd > 0);
  assert.equal(c.estimated, true);
  assert.equal(c.price, UNKNOWN_MODEL_PRICE);
});
test("override por JSON reemplaza la tarifa y un JSON inválido se ignora", () => {
  assert.equal(estimateCostUsd("x", 1_000_000, 0, '{"x":{"inputPerMillionUsd":2,"outputPerMillionUsd":4}}').usd, 2);
  assert.equal(estimateCostUsd("x", 1_000_000, 0, "{no json").estimated, true);
});
test("tokens negativos o nulos no generan costo negativo", () => {
  assert.equal(estimateCostUsd("gemini-2.5-pro", -5, -5).usd, 0);
});
test("el runtime de OS4 usa el pricing del harness y ya no devuelve 0 por modelo desconocido", () => {
  const src = fs.readFileSync("src/server/os4-runtime.ts", "utf8");
  assert.match(src, /from "\.\.\/lib\/harness\/pricing\.js"/);
  assert.doesNotMatch(src, /if \(!price\) return 0/);
});
test("el worker de Research reporta costo estimado con el pricing del harness", () => {
  const src = readWorkerSource();
  assert.match(src, /estimateCostUsd/);
  assert.match(src, /research_claim_job_scoped/);
});

test("ledger agrega por job, modelo, tarea y capítulo", () => {
  const l = new CostLedger();
  l.record({ jobId: "j1", chapter: 1, task: "RESEARCH", model: "gemini-2.5-pro", inputTokens: 100_000, outputTokens: 10_000 });
  l.record({ jobId: "j1", chapter: 2, task: "VERIFY", model: "gemini-2.5-flash", inputTokens: 200_000, outputTokens: 5_000 });
  l.record({ jobId: "j2", chapter: 1, task: "RESEARCH", model: "modelo-nuevo", inputTokens: 1000, outputTokens: 1000 });
  assert.equal(l.forJob("j1").calls, 2);
  assert.equal(l.total().calls, 3);
  assert.equal(Object.keys(l.by("model")).length, 3);
  assert.equal(l.by("task").RESEARCH.calls, 2);
  assert.equal(l.forJob("j2").hasEstimated, true);
  assert.equal(l.forJob("j1").hasEstimated, false);
});
test("presupuesto: bloquea por llamadas y por dinero ANTES de la siguiente llamada", () => {
  const l = new CostLedger();
  for (let i = 0; i < 3; i++) l.record({ jobId: "j", task: "T", model: "gemini-2.5-pro", inputTokens: 100_000, outputTokens: 10_000 });
  assert.equal(l.check("j", { maxCalls: 3 }).reason, "BUDGET_CALLS_EXHAUSTED");
  assert.equal(l.check("j", { maxCalls: 4 }).allowed, true);
  const spent = l.forJob("j").usd;
  assert.equal(l.check("j", { maxUsd: spent + 0.01 }, 0.5).reason, "BUDGET_USD_EXHAUSTED");
  assert.equal(l.check("j", { maxUsd: spent + 1 }, 0.5).allowed, true);
  assert.equal(l.check("otro-job", { maxCalls: 1 }).allowed, true, "el tope es por job");
});

/* ---------- máquina de estados ---------- */
test("COMPLETED solo con artefacto válido; sin salida y sin presupuesto → NEEDS_REVIEW", () => {
  assert.equal(finalState({ outputPresent: true, outputValid: true }), "COMPLETED");
  assert.equal(finalState({ outputPresent: false }), "NEEDS_REVIEW");
  assert.equal(finalState({ outputPresent: true, outputValid: false }), "NEEDS_REVIEW");
  assert.equal(finalState({ outputPresent: false, budgetExhausted: true }), "BUDGET_PAUSED");
});
test("transiciones: RUNNING→BUDGET_PAUSED ok; BUDGET_PAUSED→RUNNING y COMPLETED→* prohibidas", () => {
  assert.ok(canTransition("RUNNING", "BUDGET_PAUSED"));
  assert.ok(canTransition("BUDGET_PAUSED", "QUEUED"));
  assert.ok(!canTransition("BUDGET_PAUSED", "RUNNING"));
  assert.ok(!canTransition("COMPLETED", "QUEUED"));
  assert.ok(!canTransition("QUEUED", "COMPLETED"));
  assert.throws(() => assertTransition("QUEUED", "COMPLETED"), /transición inválida/);
});
test("solo QUEUED y RETRYING son reclamables por un worker", () => {
  const claimable = ["QUEUED", "RETRYING", "RUNNING", "BUDGET_PAUSED", "NEEDS_REVIEW", "COMPLETED", "FAILED", "DEAD_LETTER"].filter(isClaimable);
  assert.deepEqual(claimable, ["QUEUED", "RETRYING"]);
});

/* ---------- eventos ---------- */
test("EventLog es append-only, inmutable y round-trip JSONL", () => {
  const log = new EventLog(() => new Date("2026-12-09T00:00:00Z"));
  const e = log.append("JOB_CLAIMED", { worker: "w1" }, "j1");
  log.append("BUDGET_PAUSED", { calls: 18 }, "j1");
  log.append("JOB_CLAIMED", { worker: "w2" }, "j2");
  assert.equal(log.forJob("j1").length, 2);
  assert.equal(log.ofType("JOB_CLAIMED").length, 2);
  assert.equal(e.seq, 1);
  assert.throws(() => { "use strict"; e.type = "X"; }, TypeError);
  const copy = EventLog.fromJsonl(log.toJsonl());
  assert.equal(copy.all().length, 3);
  assert.equal(copy.all()[1].data.calls, 18);
});

/* ---------- misión ---------- */
const CH19 = Array.from({ length: 19 }, (_, i) => i + 1);
test("misión 'bibliografía a los 19 capítulos sin modificar contenido': 57 tareas, 0 LLM, 0 USD, sin mutar el manuscrito", () => {
  const m = planMission({ goal: "Agrega bibliografía verificable a los 19 capítulos de Sembrando el Futuro, sin modificar su contenido", projectId: "proj-1", chapters: CH19 });
  assert.equal(m.tasks.length, 57);
  assert.equal(m.constraints.noContentChange, true);
  assert.ok(m.tasks.every((t) => !t.llm && !t.mutatesManuscript));
  assert.equal(m.budget.maxCalls, 0);
  assert.equal(m.budget.maxUsd, 0);
});
test("misión: dependencias EXTRACT → FIND → CITE respetadas por nextRunnable", () => {
  const m = planMission({ goal: "bibliografía por capítulo", projectId: "p", chapters: [1, 2] });
  const first = nextRunnable(m, new Set()).map((t) => t.id).sort();
  assert.deepEqual(first, ["EXTRACT_CLAIMS:c1", "EXTRACT_CLAIMS:c2"]);
  const second = nextRunnable(m, new Set(["EXTRACT_CLAIMS:c1"])).map((t) => t.id);
  assert.ok(second.includes("FIND_SOURCES:c1") && !second.includes("CITE:c1"));
});
test("misión de investigación asigna agente real del catálogo y presupuesto por capítulo", () => {
  const m = planMission({ goal: "Investiga el capítulo 3", projectId: "p", chapters: [3], maxUsdPerChapter: 0.4 });
  assert.equal(m.tasks[0].kind, "RESEARCH");
  assert.equal(m.tasks[0].agent, "RESEARCH_DIRECTOR");
  assert.equal(m.tasks[0].budget.maxCalls, 18);
  assert.equal(m.budget.maxUsd, 0.4);
});
test("scope guard: solo los jobs autorizados pueden ejecutarse", () => {
  let m = planMission({ goal: "investiga", projectId: "p", chapters: [1, 2] });
  assert.equal(isJobAuthorized(m, "job-1"), false);
  m = authorizeJob(m, "job-1", "RESEARCH:c1");
  assert.equal(isJobAuthorized(m, "job-1"), true);
  assert.equal(isJobAuthorized(m, "job-2"), false);
  assert.throws(() => authorizeJob(m, "job-3", "RESEARCH:c99"), /no pertenece/);
});
test("'libro completo' sin la restricción sí puede mutar; con 'sin modificar' se filtra", () => {
  const free = planMission({ goal: "Escribe el libro completo", projectId: "p", chapters: [1] });
  assert.ok(free.tasks.some((t) => t.mutatesManuscript));
  const locked = planMission({ goal: "libro completo sin modificar el contenido", projectId: "p", chapters: [1] });
  assert.equal(locked.tasks.length, 0);
});
test("agentForSkill solo devuelve agentes READY", () => {
  assert.equal(agentForSkill("research_plan"), "RESEARCH_DIRECTOR");
  assert.equal(agentForSkill("skill_inexistente"), null);
});

/* ---------- contrato de evidencia ---------- */
test("contrato: coincidencias de Bibliografía Express entran como CANDIDATE y nunca como VERIFIED", () => {
  const g = fromBibliographyExpress("book-1", [{ chapter: 1, references: [{ id: "doi:1", title: "T", apa: "A", doi: "1" }, { id: "doi:2", title: "U", apa: "B" }], matches: [{ claimId: "c1-1", referenceId: "doi:1", score: 0.6 }], pendingClaims: [{ id: "c1-2", chapter: 1, sentence: "Afirmación sin fuente." }] }]);
  assert.equal(g.claims.find((c) => c.id === "c1-1").status, "CANDIDATE");
  assert.equal(g.claims.find((c) => c.id === "c1-2").status, "UNSUPPORTED");
  assert.ok(g.claims.every((c) => c.status !== "VERIFIED"));
  assert.deepEqual(validateGraph(g).map((i) => `${i.code}:${i.detail}`), ["ORPHAN_SOURCE:doi:2"]);
});
test("contrato: detecta verificación falsa, claim citable sin fuente, enlaces rotos e IDs duplicados", () => {
  const g = { bookId: "b", claims: [{ id: "a", chapter: 1, text: "x", status: "VERIFIED", citationReady: true }, { id: "a", chapter: 1, text: "y", status: "CANDIDATE", citationReady: true }], sources: [{ id: "s", title: "t", apa: "a", origin: "manual" }], links: [{ claimId: "zzz", sourceId: "s" }] };
  const codes = validateGraph(g).map((i) => i.code);
  for (const c of ["DUPLICATE_ID", "LINK_TO_UNKNOWN", "CLAIM_WITHOUT_SOURCE", "FALSE_VERIFICATION"]) assert.ok(codes.includes(c), c);
});
test("contrato: VERIFIED con cita textual (quote) es válido", () => {
  const g = { bookId: "b", claims: [{ id: "a", chapter: 1, text: "x", status: "VERIFIED", citationReady: true }], sources: [{ id: "s", title: "t", apa: "a", origin: "research-11d" }], links: [{ claimId: "a", sourceId: "s", quote: "texto literal de la fuente" }] };
  assert.deepEqual(validateGraph(g), []);
});
