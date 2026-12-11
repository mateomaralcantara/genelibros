import test from "node:test";
import assert from "node:assert/strict";
import { SKILL_SPECS, PHASE_ORDER, skillForAgent, skillForPhase, skillPromptForAgent, composeSkillBlock } from "../../src/lib/skills/index.ts";
import { AGENT_CATALOG, READY_OS4_AGENT_IDS } from "../../src/lib/brain/agent-registry.ts";

test("las 23 fases tienen skill, en orden y sin duplicados", () => {
  assert.equal(PHASE_ORDER.length, 23);
  assert.deepEqual(SKILL_SPECS.map((s) => s.phase), PHASE_ORDER);
  assert.equal(new Set(SKILL_SPECS.map((s) => s.phase)).size, 23);
});

test("cada skill es profunda: misión, procedimiento, reglas, prohibiciones, rúbrica y autocomprobación", () => {
  for (const s of SKILL_SPECS) {
    const where = s.phase;
    assert.ok(s.mission.length >= 40, `${where}: misión corta`);
    assert.ok(s.inputs.length >= 2, `${where}: entradas`);
    assert.ok(s.procedure.length >= 5, `${where}: procedimiento (>=5 pasos)`);
    assert.ok(s.rules.length >= 3, `${where}: reglas`);
    assert.ok(s.forbidden.length >= 3, `${where}: prohibiciones`);
    assert.ok(s.rubric.length >= 3, `${where}: rúbrica`);
    assert.equal(s.rubric.reduce((a, r) => a + r.weight, 0), 100, `${where}: la rúbrica debe sumar 100`);
    assert.ok(s.selfCheck.length >= 2, `${where}: autocomprobación`);
    assert.ok(s.failureModes.length >= 2, `${where}: fallos típicos`);
    assert.ok(s.escalation.length >= 1, `${where}: escalamiento`);
    assert.ok(s.handoff.length >= 20, `${where}: traspaso`);
  }
});

test("los 18 agentes de OS4 tienen skill y existen en el catálogo", () => {
  const ids = new Set(AGENT_CATALOG.map((a) => a.id));
  for (const id of READY_OS4_AGENT_IDS) assert.ok(skillForAgent(id), `sin skill: ${id}`);
  for (const s of SKILL_SPECS) for (const a of s.agents) assert.ok(ids.has(a), `${s.phase}: agente inexistente ${a}`);
  assert.equal(READY_OS4_AGENT_IDS.length, 18);
});

test("fases compartidas por varios agentes definen el enfoque de cada uno", () => {
  const council = skillForPhase("QUALITY_COUNCIL");
  for (const a of council.agents) assert.ok(council.agentFocus?.[a]?.length > 30, `enfoque de ${a}`);
  assert.match(skillPromptForAgent("ADVERSARIAL_CRITIC"), /TU ENFOQUE EN ESTA FASE: Actúa como el lector escéptico/);
});

test("el bloque compuesto contiene todas las secciones y es de tamaño acotado", () => {
  for (const s of SKILL_SPECS) {
    const t = composeSkillBlock(s, s.agents[0]);
    for (const h of ["MISIÓN:", "PROCEDIMIENTO", "REGLAS DURAS:", "PROHIBIDO:", "RÚBRICA", "AUTOCOMPROBACIÓN", "ESCALAMIENTO:", "TRASPASO"]) assert.ok(t.includes(h), `${s.phase}: falta ${h}`);
    assert.ok(t.length < 6500, `${s.phase}: bloque demasiado largo (${t.length})`);
  }
});

test("el runtime de OS4 inyecta la skill en cada agente y en el escritor", async () => {
  const fs = await import("node:fs");
  const src = fs.readFileSync("src/server/os4-runtime.ts", "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /skillPromptForAgent\(agent\)/);
  assert.match(src, /skillForPhase\("WRITING"\)/);
  assert.match(src, /systemInstruction: AGENT_PROMPTS\[args\.agent\]/);
});
