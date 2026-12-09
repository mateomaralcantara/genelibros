import { AGENT_CATALOG } from "../brain/agent-registry.js";

export type TaskKind = "EXTRACT_CLAIMS" | "FIND_SOURCES" | "RESEARCH" | "WRITE_CHAPTER" | "AUDIT" | "CITE" | "OS4_FULL_BOOK";

export type MissionTask = {
  id: string;
  kind: TaskKind;
  chapter?: number;
  /** Agente del catálogo que posee la skill (null si la tarea es determinística y no requiere agente). */
  agent: string | null;
  skill: string | null;
  llm: boolean;
  deps: string[];
  budget: { maxCalls: number; maxUsd: number };
  mutatesManuscript: boolean;
};

export type Mission = {
  id: string;
  goal: string;
  projectId: string;
  constraints: { noContentChange: boolean };
  tasks: MissionTask[];
  /** jobId → taskId. Solo estos jobs pueden ejecutarse (scope guard). */
  authorized: Record<string, string>;
  budget: { maxCalls: number; maxUsd: number };
};

export function agentForSkill(skill: string): string | null {
  const ready = AGENT_CATALOG.filter((a) => a.status === "READY" && a.capabilities.includes(skill));
  return ready[0]?.id ?? null;
}

const lower = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function planMission(input: { goal: string; projectId: string; chapters: number[]; maxUsdPerChapter?: number }): Mission {
  const g = lower(input.goal);
  const noContentChange = /sin (modificar|cambiar|alterar|tocar)|no (modifiques|cambies|alteres)|conserva/.test(g);
  const tasks: MissionTask[] = [];
  const perChapterUsd = input.maxUsdPerChapter ?? 0.5;
  const add = (t: Omit<MissionTask, "id" | "mutatesManuscript"> & { mutatesManuscript?: boolean }) => {
    const task: MissionTask = { mutatesManuscript: false, ...t, id: `${t.kind}${t.chapter != null ? `:c${t.chapter}` : ""}` };
    tasks.push(task);
    return task.id;
  };

  if (/libro completo|full book|todo el libro/.test(g)) {
    add({ kind: "OS4_FULL_BOOK", agent: agentForSkill("book_blueprint"), skill: "book_blueprint", llm: true, deps: [], budget: { maxCalls: 200, maxUsd: perChapterUsd * Math.max(1, input.chapters.length) * 4 }, mutatesManuscript: true });
  } else if (/bibliograf|referencias|fuentes|citas/.test(g)) {
    for (const ch of input.chapters) {
      const a = add({ kind: "EXTRACT_CLAIMS", chapter: ch, agent: null, skill: "claim_mapping", llm: false, deps: [], budget: { maxCalls: 0, maxUsd: 0 } });
      const b = add({ kind: "FIND_SOURCES", chapter: ch, agent: null, skill: "source_requirements", llm: false, deps: [a], budget: { maxCalls: 0, maxUsd: 0 } });
      add({ kind: "CITE", chapter: ch, agent: agentForSkill("claim_mapping"), skill: "claim_mapping", llm: false, deps: [b], budget: { maxCalls: 0, maxUsd: 0 } });
    }
  } else if (/investig|research/.test(g)) {
    for (const ch of input.chapters) add({ kind: "RESEARCH", chapter: ch, agent: agentForSkill("research_plan"), skill: "research_plan", llm: true, deps: [], budget: { maxCalls: 18, maxUsd: perChapterUsd } });
  } else {
    for (const ch of input.chapters) add({ kind: "AUDIT", chapter: ch, agent: agentForSkill("claim_mapping"), skill: "claim_mapping", llm: true, deps: [], budget: { maxCalls: 6, maxUsd: perChapterUsd / 2 } });
  }

  // Invariante: una misión "sin modificar el contenido" jamás incluye tareas que mutan el manuscrito.
  const safe = noContentChange ? tasks.filter((t) => !t.mutatesManuscript) : tasks;
  return {
    id: `mission-${lower(input.projectId).slice(0, 8)}-${safe.length}`,
    goal: input.goal,
    projectId: input.projectId,
    constraints: { noContentChange },
    tasks: safe,
    authorized: {},
    budget: { maxCalls: safe.reduce((s, t) => s + t.budget.maxCalls, 0), maxUsd: Math.round(safe.reduce((s, t) => s + t.budget.maxUsd, 0) * 1e6) / 1e6 },
  };
}

export function authorizeJob(m: Mission, jobId: string, taskId: string): Mission {
  if (!m.tasks.some((t) => t.id === taskId)) throw new Error(`HARNESS: la tarea ${taskId} no pertenece a la misión`);
  return { ...m, authorized: { ...m.authorized, [jobId]: taskId } };
}

/** Scope guard: ¿este job puede ejecutarse en esta misión? */
export const isJobAuthorized = (m: Mission, jobId: string) => Object.prototype.hasOwnProperty.call(m.authorized, jobId);

export function nextRunnable(m: Mission, done: Set<string>): MissionTask[] {
  return m.tasks.filter((t) => !done.has(t.id) && t.deps.every((d) => done.has(d)));
}
