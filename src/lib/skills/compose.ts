import type { SkillSpec } from "./types.js";

const list = (items: string[]) => items.map((x, i) => `${i + 1}. ${x}`).join("\n");
const bullets = (items: string[]) => items.map((x) => `- ${x}`).join("\n");

/** Convierte una SkillSpec en el bloque de instrucciones que se antepone al prompt del agente. */
export function composeSkillBlock(spec: SkillSpec, agentId?: string): string {
  const focus = agentId && spec.agentFocus?.[agentId];
  return [
    `FASE: ${spec.title} (${spec.phase})`,
    `MISIÓN: ${spec.mission}`,
    focus ? `TU ENFOQUE EN ESTA FASE: ${focus}` : "",
    "ENTRADAS (si falta algo crítico, decláralo como gap; no lo inventes):",
    bullets(spec.inputs),
    "PROCEDIMIENTO (síguelo en orden):",
    list(spec.procedure),
    "REGLAS DURAS:",
    bullets(spec.rules),
    "PROHIBIDO:",
    bullets(spec.forbidden),
    "RÚBRICA (puntúa cada criterio; pesos suman 100):",
    bullets(spec.rubric.map((r) => `${r.criterion} [${r.weight}]: ${r.pass}`)),
    "AUTOCOMPROBACIÓN ANTES DE ENTREGAR:",
    bullets(spec.selfCheck),
    "FALLOS TÍPICOS A EVITAR:",
    bullets(spec.failureModes),
    "ESCALAMIENTO:",
    bullets(spec.escalation),
    `TRASPASO (descriptivo; el esquema de SALIDA de tu rol manda sobre este resumen): ${spec.handoff}`,
  ].filter(Boolean).join("\n");
}
