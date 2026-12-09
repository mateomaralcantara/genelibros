$ErrorActionPreference = "Stop"

$Root = "C:\Users\martin\Desktop\VSC\BestS\geneBestSeller"
Set-Location $Root

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host " GENELIBROS — SUPREME MISSION CONTROL 12A FINAL" -ForegroundColor Cyan
Write-Host " FULL FLOW UI · CONTRACT-SAFE INSTALLER" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

if (-not (Test-Path ".git")) {
    throw "No parece ser el repositorio correcto: $Root"
}

$Branch = (git branch --show-current).Trim()
Write-Host "Branch: $Branch" -ForegroundColor Yellow
if ($Branch -eq "main" -or $Branch -eq "master") {
    throw "ABORTADO: crea/usa una rama de desarrollo. 12A no se instala directamente sobre $Branch."
}

$Parent   = ".\components\AutonomousPublishingOS.tsx"
$Advanced = ".\components\SupremeAdvancedControl.tsx"
$Required = @(
    $Parent,
    ".\src\lib\research-intelligence\client.ts",
    ".\src\lib\research-intelligence\types.ts",
    ".\src\lib\deep-work\client.ts",
    ".\src\lib\deep-work\types.ts",
    ".\src\lib\refinery\client.ts",
    ".\src\lib\refinery-execution\client.ts",
    ".\src\lib\refinery-execution\types.ts"
)

foreach ($File in $Required) {
    if (-not (Test-Path $File)) { throw "Falta archivo requerido: $File" }
}

$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$Backup = ".hardening-backups\mission-control-12a-final-$Stamp"
New-Item -ItemType Directory -Force -Path $Backup | Out-Null

$AdvancedExisted = Test-Path $Advanced
Copy-Item $Parent (Join-Path $Backup "AutonomousPublishingOS.tsx") -Force
if ($AdvancedExisted) {
    Copy-Item $Advanced (Join-Path $Backup "SupremeAdvancedControl.tsx") -Force
}

Write-Host "[OK] Backup: $Backup" -ForegroundColor Green

$Generator = ".\scripts\__install-supreme-mission-control-12a.mjs"
New-Item -ItemType Directory -Force -Path ".\scripts" | Out-Null

@'
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const parentPath = path.join(root, 'components/AutonomousPublishingOS.tsx');
const advancedPath = path.join(root, 'components/SupremeAdvancedControl.tsx');
const researchTypesPath = path.join(root, 'src/lib/research-intelligence/types.ts');
const deepTypesPath = path.join(root, 'src/lib/deep-work/types.ts');
const refineryTypesPath = path.join(root, 'src/lib/refinery-execution/types.ts');

for (const p of [parentPath, researchTypesPath, deepTypesPath, refineryTypesPath]) {
  if (!fs.existsSync(p)) throw new Error('Falta archivo requerido: ' + path.relative(root, p));
}

const read = (p) => fs.readFileSync(p, 'utf8');

function extractObjectType(source, name) {
  const patterns = [
    new RegExp('export\\s+interface\\s+' + name + '\\s*\\{([\\s\\S]*?)\\n\\}', 'm'),
    new RegExp('export\\s+type\\s+' + name + '\\s*=\\s*\\{([\\s\\S]*?)\\n\\}\\s*;?', 'm'),
  ];
  for (const rx of patterns) {
    const m = source.match(rx);
    if (m) return m[1];
  }
  throw new Error('No pude extraer ' + name + ' desde types.ts');
}

function parseFields(body) {
  const out = [];
  for (const line of body.split(/\r?\n/)) {
    const clean = line.replace(/\/\/.*$/, '').trim();
    const m = clean.match(/^([A-Za-z_$][\w$]*)(\?)?\s*:\s*(.+?)[;,]?$/);
    if (!m) continue;
    out.push({ name: m[1], optional: Boolean(m[2]), type: m[3].trim() });
  }
  return out;
}

function unionValues(source, name, fallback) {
  const m = source.match(new RegExp('export\\s+type\\s+' + name + '\\s*=\\s*([^;]+);', 'm'));
  if (!m) return fallback;
  const values = [...m[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]);
  return values.length ? values : fallback;
}

const researchTypes = read(researchTypesPath);
const deepTypes = read(deepTypesPath);
const refineryTypes = read(refineryTypesPath);
const researchFields = parseFields(extractObjectType(researchTypes, 'EnqueueResearchInput'));
const researchDepths = unionValues(researchTypes, 'ResearchDepth', ['DEEP']);
const deepDepths = unionValues(deepTypes, 'DeepWorkDepth', ['DEEP']);
const refineryModes = unionValues(refineryTypes, 'RefinementMode', ['DEEP']);

function exprFor(field) {
  const k = field.name.toLowerCase().replace(/_/g, '');
  const direct = new Map([
    ['projectid', 'project.id'],
    ['chapter', 'chapterNumber'],
    ['chapternumber', 'chapterNumber'],
    ['chapterindex', 'Math.max(0, chapterNumber - 1)'],
    ['title', 'project.title'],
    ['booktitle', 'project.title'],
    ['projecttitle', 'project.title'],
    ['chaptertitle', 'chapterTitle'],
    ['objective', 'researchObjective'],
    ['goal', 'researchObjective'],
    ['question', 'researchObjective'],
    ['query', 'researchObjective'],
    ['prompt', 'researchObjective'],
    ['depth', 'researchDepth'],
    ['mode', 'researchDepth'],
    ['targetwords', 'targetWords'],
    ['wordtarget', 'targetWords'],
    ['maxsources', '12'],
    ['sourcelimit', '12'],
    ['maxqueries', '8'],
    ['querylimit', '8'],
    ['urls', 'researchUrls'],
    ['researchurls', 'researchUrls'],
    ['sourceurls', 'researchUrls'],
    ['seedurls', 'researchUrls'],
    ['chapters', 'outline'],
    ['outline', 'outline'],
    ['description', 'projectDescription'],
    ['bookdescription', 'projectDescription'],
    ['projectdescription', 'projectDescription'],
    ['synopsis', 'projectDescription'],
    ['context', 'projectContext'],
    ['bookcontext', 'projectContext'],
    ['projectcontext', 'projectContext'],
  ]);
  if (direct.has(k)) return direct.get(k);

  const t = field.type.replace(/\s/g, '').toLowerCase();
  if (field.optional) return null;
  if (t.includes('string[]') || t.includes('array<string>')) return '[]';
  if (t === 'string') return null;
  if (t === 'number') return null;
  if (t === 'boolean') return 'false';
  return null;
}

const unsupported = researchFields.filter((f) => !f.optional && exprFor(f) == null);
if (unsupported.length) {
  console.error('EnqueueResearchInput contiene campos requeridos no mapeados:');
  for (const f of unsupported) console.error('  - ' + f.name + ': ' + f.type);
  console.error('ABORTADO sin modificar UI.');
  process.exit(12);
}

const researchAssignments = researchFields
  .map((f) => {
    const expr = exprFor(f);
    if (expr == null) return null;
    return '  input[' + JSON.stringify(f.name) + '] = ' + expr + ';';
  })
  .filter(Boolean)
  .join('\n');

const source = String.raw`import React, { useEffect, useMemo, useState } from "react";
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

const RESEARCH_DEPTHS = __RESEARCH_DEPTHS__ as string[];
const DEEP_DEPTHS = __DEEP_DEPTHS__ as string[];
const REFINERY_MODES = __REFINERY_MODES__ as string[];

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
    ? "Construir un dossier de investigación verificable, profundo y utilizable para el capítulo " + chapterNumber + ": " + chapterTitle + ". Prioriza fuentes primarias/secundarias de alta autoridad, contradicciones, claims y gaps."
    : "Construir un dossier de investigación verificable y profundo para " + project.title + ".";
  const input: Record<string, unknown> = {};
__RESEARCH_ASSIGNMENTS__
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
  const evaluationId = String(auditBody?.evaluationId || get(auditBody, ["evaluation_id"]) || "");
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
          <div className="text-sm font-black text-white">Motores avanzados 11B–11D · gates · candidatos · rollback</div>
        </div>
        <button type="button" disabled={Boolean(busy)} onClick={() => act("refresh", async () => { await Promise.all([refreshResearch(), refreshDeep(), refreshRefinery()]); })} className="ml-auto rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[10px] font-black disabled:opacity-40">REFRESCAR</button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
        {stages.map(([label, done]) => (
          <div key={label} className={"rounded-xl border px-3 py-2 text-[9px] font-black text-center " + (done ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : "border-slate-800 bg-slate-900 text-slate-500")}>
            {done ? "✓ " : "🔒 "}{label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Section title="02 · RESEARCH INTELLIGENCE 11D" ready={researchReady}>
          <div className="flex flex-wrap gap-2">
            <select value={researchDepth} onChange={(e) => setResearchDepth(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              {RESEARCH_DEPTHS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !blueprintReady} onClick={() => act("research", async () => {
              const input = buildResearchInput({ project, chapterNumber, targetWords, researchUrls, researchDepth, outline });
              await enqueueResearch(input);
              await refreshResearch();
              setPanel("research");
            })} className="rounded-lg bg-cyan-700 hover:bg-cyan-600 px-3 py-2 text-xs font-black disabled:opacity-30">INICIAR RESEARCH 11D</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => { setPanel("research"); refreshResearch().catch((e) => setError(String(e))); }} className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-black">VER DOSSIER / JOBS</button>
          </div>
          <Gate label="Research Gate" ok={researchReady} detail={latestResearch ? statusOf(latestResearch) : (os4ResearchReady ? "OS4 research disponible" : "Pendiente")} />
        </Section>

        <Section title="05 · DEEP WORK 11C" ready={deepReady}>
          <div className="flex flex-wrap gap-2">
            <select value={deepDepth} onChange={(e) => setDeepDepth(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              {DEEP_DEPTHS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !researchReady} onClick={() => act("deep", async () => {
              const chapter = outline.find((x: any) => Number(x?.chapter_number) === chapterNumber) || {};
              const objective = "Producir el mejor candidato editorial posible para el capítulo " + chapterNumber + ": " + String(chapter?.chapter_title || chapter?.title || "") + ". Profundidad máxima, cero relleno, continuidad y rigor factual.";
              await enqueueDeepWork({ projectId: project.id, chapterNumber, objective, operation: "IMPROVE" as any, depth: deepDepth as any, targetWords });
              await refreshDeep();
              setPanel("deep");
            })} className="rounded-lg bg-indigo-700 hover:bg-indigo-600 px-3 py-2 text-xs font-black disabled:opacity-30">GENERAR CANDIDATO</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => { setPanel("deep"); refreshDeep().catch((e) => setError(String(e))); }} className="rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-black">VER JOBS</button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2 items-center">
            <select value={selectedDeepId} onChange={(e) => setSelectedDeepId(e.target.value)} className="min-w-56 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs">
              <option value="">Último job</option>
              {deepJobs.map((x) => <option key={idOf(x)} value={idOf(x)}>{idOf(x).slice(0, 10)} · {statusOf(x)}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !idOf(selectedDeep)} onClick={() => act("apply-deep", async () => {
              const body = await applyDeepWorkCandidate({ projectId: project.id, jobId: idOf(selectedDeep) });
              const p = projectFrom(body); if (p) onProjectUpdated(p);
              await refreshDeep();
            })} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 px-3 py-2 text-xs font-black disabled:opacity-30">APLICAR CANDIDATO</button>
          </div>
          <Gate label="Deep Work Gate" ok={deepReady} detail={latestDeep ? statusOf(latestDeep) : "Pendiente"} />
        </Section>

        <Section title="08 · MANUSCRIPT AUDITOR 11B" ready={auditReady}>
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

        <Section title="09 · REFINERY EXECUTION 11B.3" ready={refineryReady}>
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
              <option value="">Último job</option>
              {refineryJobs.map((x) => <option key={idOf(x)} value={idOf(x)}>{idOf(x).slice(0, 10)} · {statusOf(x)}</option>)}
            </select>
            <button type="button" disabled={Boolean(busy) || !candidateVersionId} onClick={() => act("apply-refine", async () => {
              const body = await applyRefinementVersion(candidateVersionId);
              setLastApplyId(applyIdOf(body));
              const p = projectFrom(body); if (p) onProjectUpdated(p);
              await refreshRefinery();
            })} className="rounded-lg bg-emerald-700 hover:bg-emerald-600 px-3 py-2 text-xs font-black disabled:opacity-30">APLICAR VERSIÓN</button>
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
        Los botones de FACT CHECK y QUALITY COUNCIL continúan gobernados por el Council OS4 existente del panel superior. 12A no inventa endpoints nuevos: integra únicamente contratos públicos detectados en el repositorio y usa locks derivados del estado real.
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; ready: boolean; children: React.ReactNode }> = ({ title, ready, children }) => (
  <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-3">
    <div className="flex items-center justify-between gap-2 mb-3">
      <div className="text-[10px] uppercase tracking-widest text-slate-300 font-black">{title}</div>
      <div className={"text-[9px] font-black " + (ready ? "text-emerald-300" : "text-slate-500")}>{ready ? "READY ✓" : "LOCKED / PENDING"}</div>
    </div>
    {children}
  </div>
);

const Gate: React.FC<{ label: string; ok: boolean; detail: string }> = ({ label, ok, detail }) => (
  <div className={"mt-3 rounded-lg border px-3 py-2 text-[10px] " + (ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-slate-800 bg-slate-950 text-slate-500")}>
    <span className="font-black">{label}: </span>{ok ? "PASS" : "WAIT"} · {detail}
  </div>
);

const JsonPanel: React.FC<{ title: string; value: any }> = ({ title, value }) => (
  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
    <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">{title}</div>
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-[10px] text-slate-300 bg-slate-950 rounded-lg p-3 border border-slate-800">{JSON.stringify(value, null, 2)}</pre>
  </div>
);

export default SupremeAdvancedControl;
`
  .replace('__RESEARCH_DEPTHS__', JSON.stringify(researchDepths))
  .replace('__DEEP_DEPTHS__', JSON.stringify(deepDepths))
  .replace('__REFINERY_MODES__', JSON.stringify(refineryModes))
  .replace('__RESEARCH_ASSIGNMENTS__', researchAssignments);

fs.writeFileSync(advancedPath, source, 'utf8');

let parent = read(parentPath);
if (!parent.includes('SupremeAdvancedControl')) {
  const firstImportEnd = parent.indexOf('\n', parent.indexOf('import '));
  if (firstImportEnd < 0) throw new Error('No pude localizar imports en AutonomousPublishingOS.tsx');
  parent = parent.slice(0, firstImportEnd + 1) + 'import SupremeAdvancedControl from "./SupremeAdvancedControl";\n' + parent.slice(firstImportEnd + 1);
}

if (!parent.includes('BESTSELLER_SUPREME_MISSION_CONTROL_12A')) {
  const anchor = '            {error && (';
  const idx = parent.indexOf(anchor);
  if (idx < 0) throw new Error('No pude encontrar el anchor {error && ( en AutonomousPublishingOS.tsx');
  const block = [
    '            {/* BESTSELLER_SUPREME_MISSION_CONTROL_12A */}',
    '            <SupremeAdvancedControl',
    '              project={project}',
    '              chapterNumber={chapterNumber}',
    '              targetWords={targetWords}',
    '              researchUrls={parsedUrls}',
    '              profile={profile}',
    '              qualityReports={qualityReports}',
    '              onProjectUpdated={onProjectUpdated}',
    '            />',
    '',
  ].join('\n');
  parent = parent.slice(0, idx) + block + parent.slice(idx);
}

fs.writeFileSync(parentPath, parent, 'utf8');

console.log('Research fields:', researchFields.map((x) => x.name + (x.optional ? '?' : '')).join(', '));
console.log('Research depths:', researchDepths.join(', '));
console.log('Deep Work depths:', deepDepths.join(', '));
console.log('Refinery modes:', refineryModes.join(', '));
console.log('OK:', path.relative(root, advancedPath));
console.log('OK:', path.relative(root, parentPath));

'@ | Set-Content $Generator -Encoding UTF8

function Restore-MissionControl {
    Write-Host ""
    Write-Host "ROLLBACK AUTOMATICO..." -ForegroundColor Yellow
    Copy-Item (Join-Path $Backup "AutonomousPublishingOS.tsx") $Parent -Force
    if ($AdvancedExisted) {
        Copy-Item (Join-Path $Backup "SupremeAdvancedControl.tsx") $Advanced -Force
    }
    elseif (Test-Path $Advanced) {
        Remove-Item $Advanced -Force
    }
    Write-Host "[OK] Estado anterior restaurado." -ForegroundColor Green
}

try {
    Write-Host ""
    Write-Host "=== 1/5 GENERANDO MISSION CONTROL ===" -ForegroundColor Cyan
    node $Generator
    if ($LASTEXITCODE -ne 0) { throw "El generador 12A abortó con código $LASTEXITCODE." }

    Write-Host ""
    Write-Host "=== 2/5 TYPECHECK ===" -ForegroundColor Cyan
    npm run typecheck
    if ($LASTEXITCODE -ne 0) { throw "Falló npm run typecheck." }

    Write-Host ""
    Write-Host "=== 3/5 BUILD ===" -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Falló npm run build." }

    Write-Host ""
    Write-Host "=== 4/5 TESTS ESTRUCTURALES DISPONIBLES ===" -ForegroundColor Cyan
    $Tests = @(
        "research:11d:test",
        "deep:11c:test",
        "refinery:11b:test",
        "refinery:11b2:test",
        "refinery:11b3:test"
    )

    foreach ($Test in $Tests) {
        node -e "const p=require('./package.json'); process.exit(p.scripts && p.scripts['$Test'] ? 0 : 1)"
        if ($LASTEXITCODE -eq 0) {
            Write-Host "--- npm run $Test ---" -ForegroundColor DarkCyan
            npm run $Test
            if ($LASTEXITCODE -ne 0) { throw "Falló $Test" }
        }
        else {
            Write-Host "[SKIP] $Test no existe." -ForegroundColor Yellow
        }
    }

    Write-Host ""
    Write-Host "=== 5/5 GIT DIFF CHECK ===" -ForegroundColor Cyan
    git diff --check -- "components/AutonomousPublishingOS.tsx" "components/SupremeAdvancedControl.tsx"
    if ($LASTEXITCODE -ne 0) { throw "git diff --check detectó problemas." }

    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host " SUPREME MISSION CONTROL 12A — INSTALADO" -ForegroundColor Green
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host ""
    Write-Host "Añadido:" -ForegroundColor Cyan
    Write-Host "  + Research Intelligence 11D" -ForegroundColor White
    Write-Host "  + Research Gate / dossier / jobs" -ForegroundColor White
    Write-Host "  + Deep Work 11C: generar + aplicar candidato" -ForegroundColor White
    Write-Host "  + Manuscript Auditor 11B" -ForegroundColor White
    Write-Host "  + Refinery Execution 11B.3" -ForegroundColor White
    Write-Host "  + Aplicar versión + rollback" -ForegroundColor White
    Write-Host "  + Locks derivados del estado real" -ForegroundColor White
    Write-Host "  + Telemetría avanzada" -ForegroundColor White
    Write-Host "  + Introspección contractual de EnqueueResearchInput" -ForegroundColor White
    Write-Host ""
    Write-Host "Conservado:" -ForegroundColor Cyan
    Write-Host "  = Preparar Supreme / OS4" -ForegroundColor White
    Write-Host "  = Council capítulo / Fact Check / Quality Council OS4" -ForegroundColor White
    Write-Host "  = Libro completo Supreme" -ForegroundColor White
    Write-Host "  = Durable 24/7" -ForegroundColor White
    Write-Host "  = Master Audit / Publishing / Launch" -ForegroundColor White
    Write-Host ""
    Write-Host "Backup: $Backup" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "SIGUIENTE: npm run dev" -ForegroundColor Yellow
}
catch {
    Restore-MissionControl
    Write-Host ""
    Write-Host "12A NO QUEDÓ APLICADO." -ForegroundColor Red
    Write-Host $_.Exception.Message -ForegroundColor Red
    throw
}
finally {
    Remove-Item $Generator -Force -ErrorAction SilentlyContinue
}
