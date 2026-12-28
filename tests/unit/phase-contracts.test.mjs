// Contratos ejecutables de las fases que son código (no prompt) y de la inyección de skills.
// Cada prueba comprueba que el código cumple lo que dice la SkillSpec de su fase.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { skillForPhase } from "../../src/lib/skills/index.ts";

const lf = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const before = (src, a, b, msg) => {
  const ia = src.indexOf(a), ib = src.indexOf(b);
  assert.ok(ia >= 0, `${msg}: no encuentro «${a}»`);
  assert.ok(ib >= 0, `${msg}: no encuentro «${b}»`);
  assert.ok(ia < ib, msg);
};

test("ACCESS_GATE: acceso aprobado antes de cuota, y todo endpoint que llama a un modelo usa la guardia", () => {
  const guard = lf("src/server/request-guard.ts");
  before(guard, "await requireApprovedAccess(principal);", "await enforceQuota(principal, bucket);", "aprobación antes que cuota");
  assert.match(guard, /ACCESS_GATE_FAIL_CLOSED/, "modo estricto disponible");
  assert.match(guard, /process\.env\.VERCEL_ENV === "production" && !flag\("ACCESS_GATE_FAIL_OPEN"\)/, "fail-closed por defecto en producción");
  for (const f of ["api/composer.ts", "api/os4.ts", "api/research.ts"]) {
    const src = lf(f);
    assert.match(src, /guardPaidRequest\(/, `${f} debe llamar a guardPaidRequest`);
  }
  assert.match(lf("api/composer.ts"), /requireUserOrWorker\(req\)/, "composer comprueba identidad primero");
  before(lf("api/composer.ts"), "requireUserOrWorker(req)", "guardPaidRequest(principal", "identidad antes que guardia");
});

test("CRÉDITOS: todo endpoint síncrono con modelo cobra antes de generar; bootstrap exige acceso antes de encolar", () => {
  before(lf("api/composer.ts"), "charge = await chargeCredits(", "new GoogleGenAI(", "composer cobra antes");
  before(lf("api/os4.ts"), "charge = await chargeCredits(", "await generateJson({", "os4 cobra antes");
  before(lf("src/server/vercel-handlers/manuscript-audit.ts"), "charge = await chargeCredits(", "await auditManuscript({", "auditoría cobra antes");
  before(lf("src/server/vercel-handlers/provenance-bootstrap.ts"), "await guardPaidRequest(", "...(await authorizeAndQueue(", "guardia antes de encolar");
});

test("PROJECT_SETUP: el proyecto pertenece al usuario autenticado y nace con el estado inicializado", () => {
  const repo = lf("src/data/repo.ts");
  const fn = repo.slice(repo.indexOf("export async function createProject"), repo.indexOf("export async function updateProject"));
  before(fn, "requireUserId()", ".insert(", "identidad antes de insertar");
  assert.match(fn, /user_id: uid/);
  before(fn, ".gte('created_at', since)", ".insert(", "anti-duplicados antes de insertar");
  assert.match(repo, /CREATE_PROJECT_DEDUPE_WINDOW_MS = 30_000/);
  for (const k of ["dossier: payload.dossier ?? {}", "outline_12: payload.outline_12 ?? []", "continuity_pack: payload.continuity_pack ?? {}"]) assert.ok(fn.includes(k), `estado inicial: ${k}`);
});

test("PROVENANCE: el gate exige auditoría aprobada, 0 críticos, 0 fuentes inválidas y afirmaciones", () => {
  const gate = lf("src/server/vercel-handlers/provenance-gate.ts");
  assert.match(gate, /Boolean\(audit\.gate_passed\)\s*&&\s*critical === 0\s*&&\s*invalid === 0\s*&&\s*hasClaims/);
  assert.match(gate, /401/, "rechaza sin sesión");
});

test("PUBLISH_GATE: la publicación no puede ejecutarse sin pasar por el gate de Provenance", () => {
  const ui = lf("components/AutonomousPublishingOS.tsx");
  before(ui, "await assertProvenanceGate(project.id)", "await runOs4PublishingPlan(project, onEvent)", "gate antes de publicar");
  const client = lf("src/lib/provenance-bibliography/client.ts");
  assert.match(client, /if \(!gate\.allowed\)[\s\S]{0,400}throw new Error\(/, "el gate lanza error si no está permitido");
});

test("EXPORT: el servidor valida formato y proyecto; el cliente genera PDF y Word", () => {
  const api = lf("api/export.ts");
  assert.match(api, /EXPORT_FORMATS = \["pdf", "docx", "epub"\]/);
  assert.match(api, /project_id requerido/);
  assert.match(api, /Formato inválido/);
  assert.match(lf("utils/download.ts"), /buildPdf\(book[\s\S]+Packer\.toBlob\(buildDocx\(book/);
  assert.match(lf("utils/pdfBook.ts"), /new jsPDF/);
  assert.match(lf("utils/wordBook.ts"), /new Document/);
});

test("Inyección: PROMPT_INTAKE y OUTLINE entran al composer en la propuesta; REFINERY en la refinería", () => {
  const composer = lf("api/composer.ts");
  assert.match(composer, /systemInstruction: systemPromptForAction\(getAction\(task\)\)/);
  assert.match(composer, /\['PROMPT_INTAKE', 'OUTLINE'\]/);
  assert.match(composer, /if \(action !== 'GENERATE_PROPOSAL'\) return SYSTEM_PROMPT;/);
  const ref = lf("src/server/refinery-execution-runtime.ts");
  assert.match(ref, /skillForPhase\("REFINERY"\)/);
  assert.match(ref, /systemInstruction: REFINERY_SKILL/);
  for (const p of ["PROMPT_INTAKE", "OUTLINE", "REFINERY"]) assert.ok(skillForPhase(p));
});
