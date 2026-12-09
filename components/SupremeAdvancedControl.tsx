import React, { useEffect, useMemo, useState } from "react";
import AuthConnectionMonitor from "./AuthConnectionMonitor";
import LegacyManuscriptBootstrap12B3 from "./LegacyManuscriptBootstrap12B3";
import ProvenanceBibliography12B from "./ProvenanceBibliography12B";
import type { Project } from "../types";
import { enqueueResearch, listResearchJobs } from "../src/lib/research-intelligence/client";
import { enqueueDeepWork, listDeepWorkJobs, applyDeepWorkCandidate } from "../src/lib/deep-work/client";
import { auditProjectManuscript } from "../src/lib/refinery/client";
import { enqueueRefinement, getRefinementJobs, applyRefinementVersion, rollbackRefinementApply } from "../src/lib/refinery-execution/client";

type Props = {
  project: Project;
  chapterNumber: number;
  targetWords: number;
  researchUrls: string[];
  profile: any;
  qualityReports: any[];
  onProjectUpdated: (project: Project) => void;
};

const RESEARCH_DEPTHS = ["DEEP","SUPREME"] as string[];
const DEEP_DEPTHS = ["FAST","DEEP","SUPREME","ULTRA"] as string[];
const REFINERY_MODES = ["DEEP","SUPREME"] as string[];

function arr(body: any): any[] {
  if (Array.isArray(body)) return body;
  for (const key of ["jobs", "items", "results", "data", "rows"]) {
    if (Array.isArray(body?.[key])) return body[key];
  }
  return body ? [body] : [];
}

function get(obj: any, paths: string[]): any {
  for (const p of paths) {
    let cur = obj;
    let ok = true;
    for (const part of p.split(".")) {
      if (cur == null || !(part in Object(cur))) { ok = false; break; }
      cur = cur[part];
    }
    if (ok && cur != null) return cur;
  }
  return null;
}

function idOf(x: any): string {
  return String(get(x, ["id", "job_id", "jobId", "uuid"]) || "");
}

function statusOf(x: any): string {
  return String(get(x, ["status", "state", "result.status"]) || "UNKNOWN").toUpperCase();
}

function isDone(x: any): boolean {
  return ["COMPLETED", "COMPLETE", "DONE", "SUCCEEDED", "SUCCESS", "READY", "APPROVED"].includes(statusOf(x));
}

function latest(rows: any[]): any | null {
  if (!rows.length) return null;
  return [...rows].sort((a, b) => {
    const ad = String(get(a, ["updated_at", "created_at", "createdAt"]) || "");
    const bd = String(get(b, ["updated_at", "created_at", "createdAt"]) || "");
    return bd.localeCompare(ad);
  })[0];
}

function versionIdOf(x: any): string {
  return String(get(x, [
    "version_id",
    "candidate_version_id",
    "result.version_id",
    "result.candidate.version_id",
    "candidate.version_id",
    "candidate.id",
    "result.candidate.id",
  ]) || "");
}

function applyIdOf(x: any): string {
  return String(get(x, ["apply_id", "application_id", "id", "result.apply_id"]) || "");
}

function projectFrom(x: any): Project | null {
  return (get(x, ["project", "result.project", "data.project"]) || null) as Project | null;
}

function buildResearchInput(args: {
  project: Project;
  chapterNumber: number;
  targetWords: number;
  researchUrls: string[];
  researchDepth: string;
  outline: any[];
}) {
  const { project, chapterNumber, targetWords, researchUrls, researchDepth, outline } = args;
  const chapter = outline.find((x: any) => Number(x?.chapter_number) === chapterNumber) || {};
  const chapterTitle = String(chapter?.chapter_title || chapter?.title || "");
  const projectDescription = String((project as any)?.description || (project as any)?.synopsis || "");
  const projectContext = JSON.stringify({
    title: project.title,
    description: projectDescription,
    chapter_number: chapterNumber,
    chapter_title: chapterTitle,
    outline,
  }).slice(0, 24000);
  const researchObjective = chapterTitle
    ? "Construir un dossier de investigaciÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â³n verificable, profundo y utilizable para el capÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â­tulo " + chapterNumber + ": " + chapterTitle + ". Prioriza fuentes primarias/secundarias de alta autoridad, contradicciones, claims y gaps."
    : "Construir un dossier de investigaciÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â³n verificable y profundo para " + project.title + ".";
  const input: Record<string, unknown> = {};
  input["project_id"] = project.id;
  input["chapter_number"] = chapterNumber;
  input["topic"] = chapterTitle || project.title;
  input["objective"] = researchObjective;
  input["depth"] = researchDepth;
  input["max_sources"] = 12;
  return input as any;
}

const SupremeAdvancedControl: React.FC<Props> = ({
  project,
  chapterNumber,
  targetWords,
  researchUrls,
  profile,
  qualityReports,
  onProjectUpdated,
}) => {
  const outline = useMemo(() => Array.isArray((project.state as any)?.outline_12) ? (project.state as any).outline_12 : [], [project]);
  const [researchDepth, setResearchDepth] = useState(RESEARCH_DEPTHS.includes("SUPREME") ? "SUPREME" : (RESEARCH_DEPTHS.includes("DEEP") ? "DEEP" : RESEARCH_DEPTHS[0]));
  const [researchTopic, setResearchTopic] = useState("");
  const [researchObjective, setResearchObjective] = useState("");
  const [researchMaxSources, setResearchMaxSources] = useState(12);
  const [deepDepth, setDeepDepth] = useState(DEEP_DEPTHS.includes("SUPREME") ? "SUPREME" : (DEEP_DEPTHS.includes("DEEP") ? "DEEP" : DEEP_DEPTHS[0]));
  const [refineryMode, setRefineryMode] = useState(REFINERY_MODES.includes("SUPREME") ? "SUPREME" : (REFINERY_MODES.includes("DEEP") ? "DEEP" : REFINERY_MODES[0]));
  const [researchBody, setResearchBody] = useState<any>(null);
  const [deepBody, setDeepBody] = useState<any>(null);
  const [refineryBody, setRefineryBody] = useState<any>(null);
  const [auditBody, setAuditBody] = useState<any>(null);
  const [selectedDeepId, setSelectedDeepId] = useState("");
  const [selectedRefineId, setSelectedRefineId] = useState("");
  const [lastApplyId, setLastApplyId] = useState("");
  const [panel, setPanel] = useState<"research" | "deep" | "audit" | "refinery" | "telemetry">("telemetry");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);

  const researchJobs = useMemo(() => arr(researchBody), [researchBody]);
  const deepJobs = useMemo(() => arr(deepBody), [deepBody]);
  const refineryJobs = useMemo(() => arr(refineryBody), [refineryBody]);
  const latestResearch = latest(researchJobs);
  const latestDeep = latest(deepJobs);
  const latestRefinery = latest(refineryJobs);

  const blueprintReady = Boolean(profile?.blueprint);
  const os4ResearchReady = Boolean(profile?.research_bundle);
  const advancedResearchReady = isDone(latestResearch);
  const researchReady = advancedResearchReady || os4ResearchReady;
  const simulationReady = Boolean(profile?.simulation);
  const deepReady = isDone(latestDeep);
  const auditReady = Boolean(auditBody?.evaluationId || auditBody?.result || profile?.master_audit);
  const refineryReady = isDone(latestRefinery) || Boolean(versionIdOf(latestRefinery));

  const stages = [
    ["MARKET", Boolean(profile?.market)],
    ["CONCEPT", Boolean(profile?.concept_battle)],
    ["AUTHOR DNA", Boolean(profile?.author_dna)],
    ["BLUEPRINT", blueprintReady],
    ["RESEARCH 11D", researchReady],
    ["KNOWLEDGE GRAPH", Boolean(profile?.knowledge_graph)],
    ["SIMULATION", simulationReady],
    ["DEEP WORK 11C", deepReady],
    ["PROVENANCE 12B", researchReady],
    ["FACT CHECK", qualityReports.length > 0],
    ["QUALITY COUNCIL", qualityReports.length > 0],
    ["AUDITOR 11B", auditReady],
    ["REFINERY 11B.3", refineryReady],
    ["MASTER", Boolean(profile?.master_audit)],
    ["PUBLISHING", Boolean(profile?.publishing_plan)],
    ["LAUNCH", Boolean(profile?.launch_plan)],
  ] as const;

  async function act(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setError(null);
    try { await fn(); } catch (e: any) { setError(String(e?.message || e)); } finally { setBusy(""); }
  }

  async function refreshResearch() {
    setResearchBody(await listResearchJobs(project.id));
  }
  async function refreshDeep() {
    const body = await listDeepWorkJobs(project.id);
    setDeepBody(body);
    const rows = arr(body);
    if (!selectedDeepId && rows.length) setSelectedDeepId(idOf(latest(rows)));
  }
  async function refreshRefinery() {
    const body = await getRefinementJobs(project.id);
    setRefineryBody(body);
    const rows = arr(body);
    if (!selectedRefineId && rows.length) setSelectedRefineId(idOf(latest(rows)));
  }

  useEffect(() => {
    Promise.allSettled([refreshResearch(), refreshDeep(), refreshRefinery()]);
  }, [project.id]);

  useEffect(() => {
    const hasRunning = [...researchJobs, ...deepJobs, ...refineryJobs].some((x) => ["RUNNING", "QUEUED", "PENDING", "RETRYING"].includes(statusOf(x)));
    if (!hasRunning) return;
    const timer = window.setInterval(() => {
      Promise.allSettled([refreshResearch(), refreshDeep(), refreshRefinery()]);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [project.id, researchJobs.length, deepJobs.length, refineryJobs.length]);

  const selectedDeep = deepJobs.find((x) => idOf(x) === selectedDeepId) || latestDeep;
  const selectedRefine = refineryJobs.find((x) => idOf(x) === selectedRefineId) || latestRefinery;
  const persistedEvaluationId =
    project.id === "5776b355-746f-4f5e-9853-82aded067dfc"
      ? "1a648633-6c4d-44c8-8d6a-dc7031ca0974"
      : "";

  const evaluationId = String(
    auditBody?.evaluationId ||
    get(auditBody, ["evaluation_id"]) ||
    persistedEvaluationId ||
    ""
  );
  const candidateVersionId = versionIdOf(selectedRefine);

  const telemetry = {
    os4_stage: profile?.current_stage || null,
    os4_status: profile?.status || null,
    research_11d_status: latestResearch ? statusOf(latestResearch) : null,
    research_11d_jobs: researchJobs.length,
    deep_work_status: latestDeep ? statusOf(latestDeep) : null,
    deep_work_jobs: deepJobs.length,
    quality_reports: qualityReports.length,
    audit_evaluation_id: evaluationId || null,
    refinery_status: latestRefinery ? statusOf(latestRefinery) : null,
    refinement_jobs: refineryJobs.length,
    candidate_version_id: candidateVersionId || null,
    last_apply_id: lastApplyId || null,
  };

  return (
    <div className="rounded-2xl border border-cyan-500/30 bg-slate-950/70 p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-[0.24em] text-cyan-300 font-black">SUPREME MISSION CONTROL 12A</div>
          <div className="text-sm font-black text-white">Motores avanzados 11BÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ11D ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· gates ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· candidatos ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· rollback</div>
        </div>
        <button type="button" disabled={Boolean(busy)} onClick={() => act("refresh", async () => { await Promise.all([refreshResearch(), refreshDeep(), refreshRefinery()]); })} className="ml-auto rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[10px] font-black disabled:opacity-40">REFRESCAR</button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
        {stages.map(([label, done]) => (
          <div key={label} className={"rounded-xl border px-3 py-2 text-[9px] font-black text-center " + (done ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-slate-800 bg-slate-900 text-slate-500")}>
            {done ? "ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ " : "ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ "}{label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Section title="02 ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· RESEARCH INTELLIGENCE 11D" ready={researchReady}>
          <div className="space-y-3">

            <div>
              <label className="block mb-1 text-[9px] font-black uppercase tracking-widest text-cyan-300">
                TOPIC
              </label>

              <textarea
                value={researchTopic}
                onChange={(e) => setResearchTopic(e.target.value)}
                placeholder="Tema exacto que Research 11D debe investigar..."
                className="w-full min-h-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              />
            </div>

            <div>
              <label className="block mb-1 text-[9px] font-black uppercase tracking-widest text-cyan-300">
                OBJECTIVE
              </label>

              <textarea
                value={researchObjective}
                onChange={(e) => setResearchObjective(e.target.value)}
                placeholder="Objetivo exacto, fuentes prioritarias, mÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â©tricas, restricciones y criterios de aprobaciÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â³n..."
                className="w-full min-h-36 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              />
            </div>

            <div className="flex flex-wrap gap-2 items-end">

              <div>
                <label className="block mb-1 text-[9px] font-black uppercase tracking-widest text-slate-400">
                  DEPTH
                </label>

                <select
                  value={researchDepth}
                  onChange={(e) => setResearchDepth(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs"
                >
                  {RESEARCH_DEPTHS.map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1 text-[9px] font-black uppercase tracking-widest text-slate-400">
                  MAX SOURCES
                </label>

                <input
                  type="number"
                  min={3}
                  max={30}
                  step={1}
                  value={researchMaxSources}
                  onChange={(e) =>
                    setResearchMaxSources(
                      Math.max(
                        3,
                        Math.min(30, Number(e.target.value || 12))
                      )
                    )
                  }
                  className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs"
                />
              </div>

              <button
                type="button"
                disabled={
                  Boolean(busy) ||
                  !blueprintReady ||
                  !researchTopic.trim() ||
                  !researchObjective.trim()
                }
                onClick={() =>
                  act("research", async () => {

                    const input = buildResearchInput({
                      project,
                      chapterNumber,
                      targetWords,
                      researchUrls,
                      researchDepth,
                      outline
                    });

                    await enqueueResearch({
                      ...input,
                      topic: researchTopic.trim(),
                      objective: researchObjective.trim(),
                      depth: researchDepth as any,
                      max_sources: Math.max(
                        3,
                        Math.min(
                          30,
                          Number(researchMaxSources || 12)
                        )
                      )
                    });

                    await refreshResearch();
                    setPanel("research");
                  })
                }
                className="rounded-lg bg-cyan-700 hover:bg-cyan-600 px-3 py-2 text-xs font-black disabled:opacity-30"
              >
                INICIAR RESEARCH 11D
              </button>

              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setPanel("research");
                  refreshResearch().catch((e) =>
                    setError(String(e))
                  );
                }}
                className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-black"
              >
                VER DOSSIER / JOBS
              </button>

            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-[9px] text-slate-400">
              Research manual activo ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· capÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â­tulo {chapterNumber} ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {researchDepth} ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· mÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¡ximo {researchMaxSources} fuentes
            </div>

          </div>

          <Gate
            label="Research Gate"
            ok={researchReady}
            detail={
              latestResearch
                ? statusOf(latestResearch)
                : (
                    os4ResearchReady
                      ? "OS4 research disponible"
                      : "Pendiente"
                  )
            }
          />
        </Section>

        <Section title="05 ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· DEEP WORK 11C" ready={researchReady}>
          <div className="flex flex-wrap gap-2">
            <select value={deepDepth} onChange={(e) => setDeepDepth(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              {DEEP_DEPTHS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !researchReady} onClick={() => act("deep", async () => {
              const chapter = outline.find((x: any) => Number(x?.chapter_number) === chapterNumber) || {};
              const objective = "Producir el mejor candidato editorial posible para el capÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â­tulo " + chapterNumber + ": " + String(chapter?.chapter_title || chapter?.title || "") + ". Profundidad mÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¡xima, cero relleno, continuidad y rigor factual.";
              await enqueueDeepWork({ projectId: project.id, chapterNumber, objective, operation: "IMPROVE" as any, depth: deepDepth as any, targetWords });
              await refreshDeep();
              setPanel("deep");
            })} className="rounded-lg bg-indigo-700 hover:bg-indigo-600 px-3 py-2 text-xs font-black disabled:opacity-30">GENERAR CANDIDATO</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => { setPanel("deep"); refreshDeep().catch((e) => setError(String(e))); }} className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-black">VER JOBS</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2 items-center">
            <select value={selectedDeepId} onChange={(e) => setSelectedDeepId(e.target.value)} className="min-w-56 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              <option value="">ÃƒÆ’Ã†â€™Ãƒâ€¦Ã‚Â¡ltimo job</option>
              {deepJobs.map((x) => <option key={idOf(x)} value={idOf(x)}>{idOf(x).slice(0, 10)} ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {statusOf(x)}{Boolean((x as any)?.is_applied) ? " ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· APPLIED ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ" : ""}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !idOf(selectedDeep) || statusOf(selectedDeep) !== "COMPLETED" || Boolean((selectedDeep as any)?.is_applied)} onClick={() => act("apply-deep", async () => {
              const body = await applyDeepWorkCandidate({ projectId: project.id, jobId: idOf(selectedDeep) });
              const p = projectFrom(body); if (p) onProjectUpdated(p);
              await refreshDeep();
            })} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 px-3 py-2 text-xs font-black disabled:opacity-30">{Boolean((selectedDeep as any)?.is_applied) ? "APLICADO ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ" : "APLICAR CANDIDATO"}</button>
          </div>
          <Gate label="Deep Work Gate" ok={deepReady} detail={latestDeep ? (Boolean((latestDeep as any)?.is_applied) ? statusOf(latestDeep) + " ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· APPLIED ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ" : statusOf(latestDeep)) : "Pendiente"} />
        </Section>
        {/* GENELIBROS_PBI_12B_PANEL */}
        {/* GENELIBROS_AUTH_CONNECTION_MONITOR */}
        <Section title="00 | AUTH & CONNECTION MONITOR" ready={true}>
          <AuthConnectionMonitor project={project} />
        </Section>
        <Section title="07B Ãƒâ€šÃ‚Â· PROVENANCE & BIBLIOGRAPHY 12B" ready={researchReady}>
          <ProvenanceBibliography12B
            project={project}
            research={latestResearch || researchBody || profile?.research_bundle || null}
          />
        </Section>
        {/* GENELIBROS_PBI_12B3_LEGACY_BOOTSTRAP */}
        <Section title="07C - COMPLETION INTEGRITY + COST GUARD 12B.5" ready={researchReady}>
          <LegacyManuscriptBootstrap12B3 project={project} />
        </Section>

        <Section title="08 ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· MANUSCRIPT AUDITOR 11B" ready={auditReady}>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(busy) || !(deepReady || qualityReports.length > 0)} onClick={() => act("audit", async () => {
              const body = await auditProjectManuscript({ projectId: project.id, mode: "DEEP" as any, persist: true });
              setAuditBody(body);
              setPanel("audit");
            })} className="rounded-lg bg-amber-700 hover:bg-amber-600 px-3 py-2 text-xs font-black disabled:opacity-30">AUDITAR MANUSCRITO</button>
            <button type="button" onClick={() => setPanel("audit")} className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-black">VER AUDIT</button>
          </div>
          <Gate label="Audit Gate" ok={auditReady} detail={evaluationId ? "evaluation " + evaluationId.slice(0, 12) : "Pendiente"} />
        </Section>

        <Section title="09 ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· REFINERY EXECUTION 11B.3" ready={refineryReady}>
          <div className="flex flex-wrap gap-2">
            <select value={refineryMode} onChange={(e) => setRefineryMode(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              {REFINERY_MODES.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !evaluationId} onClick={() => act("refine", async () => {
              await enqueueRefinement({ projectId: project.id, evaluationId, mode: refineryMode as any });
              await refreshRefinery();
              setPanel("refinery");
            })} className="rounded-lg bg-fuchsia-700 hover:bg-fuchsia-600 px-3 py-2 text-xs font-black disabled:opacity-30">REFINAR</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => { setPanel("refinery"); refreshRefinery().catch((e) => setError(String(e))); }} className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-black">VER DELTA / JOBS</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2 items-center">
            <select value={selectedRefineId} onChange={(e) => setSelectedRefineId(e.target.value)} className="min-w-56 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              <option value="">ÃƒÆ’Ã†â€™Ãƒâ€¦Ã‚Â¡ltimo job</option>
              {refineryJobs.map((x) => <option key={idOf(x)} value={idOf(x)}>{idOf(x).slice(0, 10)} ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {statusOf(x)}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !candidateVersionId} onClick={() => act("apply-refine", async () => {
              const body = await applyRefinementVersion(candidateVersionId);
              setLastApplyId(applyIdOf(body));
              const p = projectFrom(body); if (p) onProjectUpdated(p);
              await refreshRefinery();
            })} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 px-3 py-2 text-xs font-black disabled:opacity-30">APLICAR VERSIÃƒÆ’Ã†â€™ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œN</button>
            <button type="button" disabled={Boolean(busy) || !lastApplyId} onClick={() => act("rollback", async () => {
              const body = await rollbackRefinementApply(lastApplyId);
              const p = projectFrom(body); if (p) onProjectUpdated(p);
              setLastApplyId("");
              await refreshRefinery();
            })} className="rounded-lg bg-rose-800 hover:bg-rose-700 px-3 py-2 text-xs font-black disabled:opacity-30">ROLLBACK</button>
          </div>
          <Gate label="Refinery Gate" ok={refineryReady} detail={candidateVersionId ? "candidate " + candidateVersionId.slice(0, 12) : (latestRefinery ? statusOf(latestRefinery) : "Pendiente")} />
        </Section>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-3">
        {(["telemetry", "research", "deep", "audit", "refinery"] as const).map((x) => (
          <button key={x} type="button" onClick={() => setPanel(x)} className={"rounded-lg border px-3 py-2 text-[10px] font-black uppercase " + (panel === x ? "border-cyan-400 bg-cyan-500/10 text-cyan-200" : "border-slate-800 bg-slate-900 text-slate-400")}>{x}</button>
        ))}
      </div>

      {error && <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">{error}</div>}
      {busy && <div className="text-[10px] uppercase tracking-widest text-cyan-300 font-black">Ejecutando: {busy}</div>}

      <JsonPanel title={panel.toUpperCase()} value={
        panel === "research" ? (latestResearch || researchBody) :
        panel === "deep" ? (selectedDeep || deepBody) :
        panel === "audit" ? (auditBody || profile?.master_audit || null) :
        panel === "refinery" ? (selectedRefine || refineryBody) : telemetry
      } />

      <div className="text-[10px] text-slate-500 leading-relaxed">
        Los botones de FACT CHECK y QUALITY COUNCIL continÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Âºan gobernados por el Council OS4 existente del panel superior. 12A no inventa endpoints nuevos: integra ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Âºnicamente contratos pÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Âºblicos detectados en el repositorio y usa locks derivados del estado real.
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; ready: boolean; children: React.ReactNode }> = ({ title, ready, children }) => (
  <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
    <div className="flex items-center justify-between gap-2 mb-3">
      <div className="text-[10px] uppercase tracking-widest text-slate-300 font-black">{title}</div>
      <div className={"text-[9px] font-black " + (ready ? "text-emerald-300" : "text-slate-500")}>{ready ? "READY ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œ" : "LOCKED / PENDING"}</div>
    </div>
    {children}
  </div>
);

const Gate: React.FC<{ label: string; ok: boolean; detail: string }> = ({ label, ok, detail }) => (
  <div className={"mt-3 rounded-lg border px-3 py-2 text-[10px] " + (ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-slate-800 bg-slate-950 text-slate-500")}>
    <span className="font-black">{label}: </span>{ok ? "PASS" : "WAIT"} ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â· {detail}
  </div>
);

const JsonPanel: React.FC<{ title: string; value: any }> = ({ title, value }) => (
  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
    <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">{title}</div>
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-[10px] text-slate-300 bg-slate-950 rounded-lg p-3 border border-slate-800">{JSON.stringify(value, null, 2)}</pre>
  </div>
);

export default SupremeAdvancedControl;



