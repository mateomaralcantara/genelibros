import type { PhaseId, SkillSpec } from "./types.js";
import { PHASE_ORDER } from "./types.js";
import { INTAKE_SKILLS } from "./phases-intake.js";
import { DESIGN_SKILLS } from "./phases-design.js";
import { PRODUCTION_SKILLS } from "./phases-production.js";
import { CLOSING_SKILLS } from "./phases-closing.js";
import { composeSkillBlock } from "./compose.js";

export type { PhaseId, SkillSpec, RubricItem } from "./types.js";
export { PHASE_ORDER } from "./types.js";
export { composeSkillBlock } from "./compose.js";

export const SKILL_SPECS: SkillSpec[] = [...INTAKE_SKILLS, ...DESIGN_SKILLS, ...PRODUCTION_SKILLS, ...CLOSING_SKILLS]
  .sort((a, b) => PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase));

export const skillForPhase = (phase: PhaseId): SkillSpec | undefined => SKILL_SPECS.find((s) => s.phase === phase);
export const skillForAgent = (agentId: string): SkillSpec | undefined => SKILL_SPECS.find((s) => s.agents.includes(agentId));

/** Bloque de instrucciones profundas para un agente (o cadena vacía si no tiene skill). */
export function skillPromptForAgent(agentId: string): string {
  const spec = skillForAgent(agentId);
  return spec ? composeSkillBlock(spec, agentId) : "";
}
