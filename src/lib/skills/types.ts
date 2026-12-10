/**
 * Arquitectura de Skills por fase.
 *
 * Cada fase del libro (del prompt al cierre) tiene una SkillSpec: una instrucción profunda y
 * estructurada que se inyecta en el system prompt del agente que la ejecuta. Un agente nunca
 * recibe solo «eres el editor»: recibe misión, procedimiento, reglas duras, prohibiciones,
 * rúbrica puntuada, autocomprobación y cómo escalar.
 */
export type PhaseId =
  | "PROMPT_INTAKE" | "ACCESS_GATE" | "PROJECT_SETUP" | "OUTLINE"
  | "MARKET" | "CONCEPT_BATTLE" | "AUTHOR_DNA" | "BLUEPRINT"
  | "RESEARCH" | "KNOWLEDGE_GRAPH" | "SIMULATION" | "CHIEF_APPROVAL"
  | "WRITING" | "FACT_CHECK" | "QUALITY_COUNCIL" | "MASTER_EDIT"
  | "REFINERY" | "PROVENANCE" | "PUBLISH_GATE" | "PUBLISHING"
  | "EXPORT" | "LAUNCH" | "LEARNING";

export const PHASE_ORDER: PhaseId[] = [
  "PROMPT_INTAKE", "ACCESS_GATE", "PROJECT_SETUP", "OUTLINE",
  "MARKET", "CONCEPT_BATTLE", "AUTHOR_DNA", "BLUEPRINT",
  "RESEARCH", "KNOWLEDGE_GRAPH", "SIMULATION", "CHIEF_APPROVAL",
  "WRITING", "FACT_CHECK", "QUALITY_COUNCIL", "MASTER_EDIT",
  "REFINERY", "PROVENANCE", "PUBLISH_GATE", "PUBLISHING",
  "EXPORT", "LAUNCH", "LEARNING",
];

export type RubricItem = { criterion: string; weight: number; pass: string };

export interface SkillSpec {
  phase: PhaseId;
  title: string;
  /** Agentes del catálogo que ejecutan la fase (vacío si la fase es de código/gate). */
  agents: string[];
  /** Una frase: qué resultado concreto debe existir al terminar la fase. */
  mission: string;
  /** Qué necesita recibir; si falta algo crítico, se declara en vez de inventar. */
  inputs: string[];
  /** Pasos en orden. Cada paso es una acción verificable. */
  procedure: string[];
  /** Reglas duras (deben cumplirse siempre). */
  rules: string[];
  /** Antipatrones prohibidos. */
  forbidden: string[];
  /** Rúbrica puntuada; los pesos suman 100. */
  rubric: RubricItem[];
  /** Preguntas que el agente se contesta antes de entregar. */
  selfCheck: string[];
  /** Fallos típicos de la fase y cómo detectarlos. */
  failureModes: string[];
  /** Cuándo bloquear, pedir revisión o reparar. */
  escalation: string[];
  /** Qué se entrega a la fase siguiente (contrato de traspaso). */
  handoff: string;
  /** Énfasis por agente cuando la fase la comparten varios. */
  agentFocus?: Record<string, string>;
}
