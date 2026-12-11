import type { ErrorLike } from "../../lib/error-like.js";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { DeepWorkDepth, DeepWorkResult, DeepWorkStep } from "../../lib/deep-work/types.js";
import {
  criticCouncilStep,
  deepContextStep,
  deepDraftStep,
  deepModePolicy,
  deepPlanStep,
  deepQualityStep,
  repairStep,
  synthesisStep,
} from "../../server/deep-work-runtime.js";

export const maxDuration = 300;
type AnyRow = Record<string, any>;
type Checkpoint = { version: string; step: DeepWorkStep; draft_index?: number };
const WORKER_VERSION = "deep-work-11c-1.0.0";
const LEASE_SECONDS = 600;

function clean(value: unknown) { return String(value ?? "").trim(); }
function hash(content: string) { return crypto.createHash("sha256").update(String(content || ""), "utf8").digest("hex"); }
function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
  if (!url || !key) throw new Error("11C worker: faltan credenciales server-side de Supabase.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
function requestSecret(req: Record<string, unknown>) {
  return clean(req.headers?.["x-deep-worker-secret"] || req.headers?.["x-refinery-worker-secret"] || req.headers?.["x-os4-worker-secret"]);
}
function expectedSecret() {
  return clean(process.env.DEEP_WORKER_SECRET || process.env.REFINERY_WORKER_SECRET || process.env.OS4_WORKER_SECRET);
}
function addUsage(base: AnyRow, next: AnyRow) {
  const a = base || {};
  const b = next || {};
  return {
    inputTokens: Number(a.inputTokens || 0) + Number(b.inputTokens || 0),
    outputTokens: Number(a.outputTokens || 0) + Number(b.outputTokens || 0),
    totalTokens: Number(a.totalTokens || 0) + Number(b.totalTokens || 0),
    calls: Number(a.calls || 0) + Number(b.calls || 1),
  };
}
function resultOf(job: AnyRow): DeepWorkResult & AnyRow {
  return {
    ...(job.result && typeof job.result === "object" ? job.result : {}),
    version: WORKER_VERSION,
    drafts: Array.isArray(job.result?.drafts) ? job.result.drafts : [],
    artifactIds: Array.isArray(job.result?.artifactIds) ? job.result.artifactIds : [],
    repairAttempts: Number(job.result?.repairAttempts || 0),
    usage: job.result?.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0, calls: 0 },
  } as DeepWorkResult & AnyRow;
}
async function heartbeat(s: ReturnType<typeof serviceClient>, id: string, worker: string) {
  const { data, error } = await s.rpc("deep_heartbeat_work_job", { p_job_id: id, p_worker_id: worker, p_lease_seconds: LEASE_SECONDS });
  if (error) throw error;
  if (!data) throw new Error("11C worker: lease perdido.");
}
async function release(s: ReturnType<typeof serviceClient>, job: AnyRow, worker: string, cp: Checkpoint, result: AnyRow, progress: number) {
  const { data, error } = await s.rpc("deep_release_work_job", { p_job_id: job.id, p_worker_id: worker, p_checkpoint: cp, p_result: result, p_progress: Math.max(0, Math.min(100, progress)) });
  if (error) throw error;
  if (!data) throw new Error("11C worker: no pudo liberar job.");
}
async function finish(s: ReturnType<typeof serviceClient>, job: AnyRow, worker: string, result: AnyRow) {
  const { data, error } = await s.rpc("deep_complete_work_job", { p_job_id: job.id, p_worker_id: worker, p_result: result });
  if (error) throw error;
  if (!data) throw new Error("11C worker: no pudo completar job.");
}
async function fail(s: ReturnType<typeof serviceClient>, job: AnyRow, worker: string, error: unknown) {
  const message = String((error as Record<string, unknown>)?.message || error).slice(0, 6000);
  const { data, error: rpcError } = await s.rpc("deep_fail_work_job", { p_job_id: job.id, p_worker_id: worker, p_error: message });
  if (rpcError) throw rpcError;
  return data;
}
async function artifact(s: ReturnType<typeof serviceClient>, job: AnyRow, type: string, label: string | null, content: string | null, payload: AnyRow, model: string | null) {
  const { data, error } = await s.rpc("deep_create_artifact", {
    p_user_id: job.user_id,
    p_project_id: job.project_id,
    p_job_id: job.id,
    p_section_id: job.section_id || null,
    p_chapter_number: job.chapter_number,
    p_artifact_type: type,
    p_label: label,
    p_content: content,
    p_payload: payload || {},
    p_content_hash: content ? hash(content) : null,
    p_model: model,
  });
  if (error) throw error;
  return String(data || "");
}
async function loadProject(s: ReturnType<typeof serviceClient>, projectId: string) {
  const { data, error } = await s.from("projects").select("*").eq("id", projectId).single();
  if (error || !data) throw error || new Error("Proyecto no encontrado.");
  return data;
}
async function loadTarget(s: ReturnType<typeof serviceClient>, job: AnyRow) {
  if (!job.section_id) return { id: null, title: `Capítulo ${job.chapter_number}`, content: "" };
  const { data, error } = await s.from("sections").select("id,title,content,chapter_number,type").eq("id", job.section_id).eq("project_id", job.project_id).single();
  if (error || !data) throw error || new Error("Capítulo target no encontrado.");
  return data;
}
async function loadNeighbor(s: ReturnType<typeof serviceClient>, projectId: string, chapterNumber: number) {
  const { data, error } = await s.from("sections").select("title,content,chapter_number").eq("project_id", projectId).eq("type", "CHAPTER").eq("chapter_number", chapterNumber).maybeSingle();
  if (error) throw error;
  return data || null;
}
async function loadResearchContext(
  s: ReturnType<typeof serviceClient>,
  projectId: string,
  chapterNumber: number,
  dossierId?: string | null,
) {
  // DEEP_RESEARCH_EDITORIAL_OVERRIDE_V1_APPLIED
  let researchQuery = s
    .from("research_dossiers")
    .select("id,topic,coverage_score,evidence_score,factual_confidence_score,ready_for_writing,result,completed_at")
    .eq("project_id", projectId)
    .eq("chapter_number", chapterNumber);

  researchQuery = dossierId
    ? researchQuery.eq("id", dossierId)
    : researchQuery.eq("ready_for_writing", true);

  const { data, error } = await researchQuery
    .order("completed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const payload =
    data.result && typeof data.result === "object"
      ? (data.result as AnyRow)
      : {};

  const claims = (
    Array.isArray(payload.claims)
      ? payload.claims
      : []
  )
    .filter(
      (claim: AnyRow) =>
        clean(claim.status) === "VERIFIED" &&
        Boolean(claim.citationReady)
    )
    .sort(
      (a: AnyRow, b: AnyRow) =>
        Number(b.confidenceScore || 0) -
        Number(a.confidenceScore || 0)
    )
    .slice(0, 12)
    .map((claim: AnyRow) => ({
      id: clean(claim.id),
      claim: clean(claim.claim),
      confidenceScore: Number(
        claim.confidenceScore || 0
      ),
      sourceIds: Array.isArray(claim.sourceIds)
        ? claim.sourceIds.map(clean).filter(Boolean)
        : [],
      evidenceIds: Array.isArray(claim.evidenceIds)
        ? claim.evidenceIds.map(clean).filter(Boolean)
        : [],
    }));

  const requiredSourceIds =
    new Set<string>();

  for (const claim of claims) {
    for (const sourceId of claim.sourceIds) {
      requiredSourceIds.add(sourceId);
    }
  }

  const sources = (
    Array.isArray(payload.sources)
      ? payload.sources
      : []
  )
    .filter(
      (source: AnyRow) =>
        requiredSourceIds.has(
          clean(source.id)
        )
    )
    .map((source: AnyRow) => ({
      id: clean(source.id),
      title: clean(source.title),
      publisher: clean(source.publisher),
      url: clean(source.url),
      sourceClass: clean(source.sourceClass),
      credibilityScore: Number(
        source.credibilityScore || 0
      ),
    }));

  const openGaps = (
    Array.isArray(payload.gaps)
      ? payload.gaps
      : []
  )
    .filter(
      (gap: AnyRow) =>
        ["CRITICAL", "HIGH", "MEDIUM"].includes(
          clean(gap.severity)
        )
    )
    .slice(0, 12)
    .map((gap: AnyRow) => ({
      severity: clean(gap.severity),
      gap: clean(gap.gap),
    }));

  return {
    dossierId: clean(data.id),
    readyForWriting: Boolean(data.ready_for_writing),
    editorialOverride: Boolean(dossierId && data.ready_for_writing !== true),

    topic:
      clean(data.topic),

    coverageScore:
      Number(data.coverage_score || 0),

    evidenceScore:
      Number(data.evidence_score || 0),

    factualConfidenceScore:
      Number(
        data.factual_confidence_score || 0
      ),

    claims,
    sources,
    openGaps,

    writingInstructions: [],

    prohibitedClaims:
      Array.isArray(payload.prohibitedClaims)
        ? payload.prohibitedClaims
            .map(clean)
            .filter(Boolean)
            .slice(0, 12)
        : [],
  };
}


function countCandidateWords(text: string) {
  const value = clean(text);
  if (!value) return 0;

  return value
    .split(/\s+/)
    .filter(Boolean)
    .length;
}

function detectResearchProvenanceViolations(
  research: AnyRow | null | undefined,
  candidate: string
) {
  const claims =
    research && Array.isArray(research.claims)
      ? research.claims
      : [];

  const candidateLower = clean(candidate).toLowerCase();

  const provenanceMarkers = [
    "reacción de la administración",
    "reaccion de la administracion",
  ];

  const violations: string[] = [];

  for (const row of claims) {
    const claim = clean(row && row.claim);
    const claimLower = claim.toLowerCase();

    if (
      !provenanceMarkers.some((marker) =>
        claimLower.includes(marker)
      )
    ) {
      continue;
    }

    const numericTokens = Array.from(
      new Set(
        (
          claim.match(
            /(?:US\$|RD\$)?\s?\d[\d.,]*(?:\s?(?:%|MWp?|MW|GWh))?/gi
          ) || []
        )
          .map((value) => clean(value))
          .filter((value) => value.length >= 3)
      )
    );

    if (numericTokens.length < 2) {
      continue;
    }

    const hits = numericTokens.filter((token) =>
      candidateLower.includes(token.toLowerCase())
    ).length;

    const provenancePresent =
      provenanceMarkers.some((marker) =>
        candidateLower.includes(marker)
      );

    if (
      hits >= Math.min(3, numericTokens.length) &&
      !provenancePresent
    ) {
      violations.push(
        `PROVENANCE ${clean(row && row.id) || "research-claim"}: ` +
        `el candidato reutiliza ${hits} datos cuantitativos de un claim ` +
        `atribuido pero eliminó la atribución "reacción de la administración".`
      );
    }
  }

  return violations;
}
function researchDirective(
  research: AnyRow | null | undefined
) {
  if (!research) return "";

  const claims =
    Array.isArray(research.claims)
      ? research.claims
      : [];

  const gaps =
    Array.isArray(research.openGaps)
      ? research.openGaps
      : [];

  return [
    "RESEARCH DOSSIER: " + clean(research.dossierId),

    research.editorialOverride
      ? "OVERRIDE EDITORIAL EXPLÍCITO: este dossier no fue marcado ready_for_writing por gaps abiertos. Úsalo únicamente bajo las reglas estrictas siguientes; NO infieras ni completes los gaps."
      : "RESEARCH CERTIFICADO ready_for_writing.",

    "REGLA FACTUAL ESTRICTA: para datos, cifras, fechas, instituciones, costos, porcentajes y relaciones causales, utiliza únicamente claims VERIFIED + citationReady de este ledger. El capítulo original es material editorial y de continuidad, NO autoridad factual. Si un hecho del capítulo original no aparece en el ledger certificado, no lo preserves ni lo presentes como hecho.",

    "CLAIMS VERIFIED + CITATION READY:",

    ...claims.map(
      (claim: AnyRow, index: number) =>
        `${index + 1}. ${clean(claim.claim)} ` +
        `[sources: ${
          Array.isArray(claim.sourceIds)
            ? claim.sourceIds.join(",")
            : ""
        }]`
    ),

    gaps.length
      ? "GAPS ABIERTOS — NO convertirlos en afirmaciones completas:"
      : "",

    ...gaps.map(
      (gap: AnyRow) =>
        `${clean(gap.severity)}: ${clean(gap.gap)}`
    ),

    "No inventes la parte faltante de una serie temporal. Si el dossier posee únicamente años puntuales, redacta únicamente esos años.",

  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 12000);
}


function assertSourceUnchanged(result: AnyRow, target: AnyRow, operation: string) {
  if (operation === "GENERATE" || !target?.id) return;
  if (result.sourceHash && hash(String(target.content || "")) !== result.sourceHash) {
    throw new Error("SOURCE_CHANGED: el capítulo cambió durante Deep Work; no se continuará sobre una base obsoleta.");
  }
}

async function processJob(s: ReturnType<typeof serviceClient>, job: AnyRow, worker: string) {
  const cp = (job.checkpoint || { version: "11C", step: "INIT", draft_index: 0 }) as Checkpoint;
  const step = cp.step || "INIT";
  const result = resultOf(job);
  const depth = String(job.depth || "DEEP").toUpperCase() as DeepWorkDepth;
  const policy = deepModePolicy(depth);
  const creditGuardEnabledForJob = !["0", "false", "off"].includes(
    clean(process.env.DEEP_CREDIT_GUARD || "1").toLowerCase()
  );
  const maxLlmCalls = Math.max(1, Number(
    job.policy?.maxLlmCalls ||
    process.env.DEEP_MAX_LLM_CALLS ||
    (depth === "SUPREME" ? 9 : depth === "DEEP" ? 7 : 4)
  ));
  const llmSteps = new Set(["PLAN", "CONTEXT", "DRAFT", "CRITIC", "SYNTHESIS", "REPAIR", "QUALITY"]);
  const project = await loadProject(s, job.project_id);
  const target = await loadTarget(s, job);

  if (step !== "INIT") assertSourceUnchanged(result, target, job.operation);
  await heartbeat(s, job.id, worker);

  if (
    creditGuardEnabledForJob &&
    llmSteps.has(step) &&
    Number(result.usage?.calls || 0) >= maxLlmCalls
  ) {
    if (!result.finalCandidate?.content && Array.isArray(result.drafts) && result.drafts.length) {
      result.finalCandidate = result.drafts[0];
    }
    const priorQuality: AnyRow = result.quality && typeof result.quality === "object"
      ? (result.quality as AnyRow)
      : {};
    result.quality = {
      overallScore: Number(priorQuality.overallScore || 0),
      verdict: "REJECTED",
      scores: priorQuality.scores || {
        structure: 0, depth: 0, clarity: 0, continuity: 0, style: 0,
        originality: 0, factualDiscipline: 0, usefulness: 0, publishability: 0
      },
      strengths: Array.isArray(priorQuality.strengths) ? priorQuality.strengths : [],
      weaknesses: [
        ...(Array.isArray(priorQuality.weaknesses) ? priorQuality.weaknesses : []),
        "CREDIT_BUDGET_EXHAUSTED: " + Number(result.usage?.calls || 0) + "/" + maxLlmCalls + " llamadas; se detuvo antes de " + step + "."
      ],
      requiredRepairs: Array.isArray(priorQuality.requiredRepairs) ? priorQuality.requiredRepairs : [],
      unsupportedNewClaims: Array.isArray(priorQuality.unsupportedNewClaims) ? priorQuality.unsupportedNewClaims : [],
    };
    result.budgetGuard = {
      hit: true,
      callsUsed: Number(result.usage?.calls || 0),
      maxCalls: maxLlmCalls,
      stoppedBefore: step,
      stoppedAt: new Date().toISOString(),
    };
    await release(s, job, worker, { version: "11C", step: "PERSIST" }, result, 96);
    return {
      step, next: "PERSIST", progress: 96,
      quality: result.quality.overallScore, verdict: result.quality.verdict,
      budgetGuard: result.budgetGuard,
    };
  }

  if (step === "INIT") {
    result.projectId = job.project_id;
    result.projectTitle = clean(project.title);
    result.targetType = "CHAPTER";
    result.operation = job.operation;
    result.chapterNumber = job.chapter_number;
    result.sectionId = job.section_id || undefined;
    result.sourceHash = hash(String(target.content || ""));
    result.depth = depth;
    result.objective = job.objective;
    result.researchContext = await loadResearchContext(
      s,
      job.project_id,
      job.chapter_number,
      clean(result.researchDossierId || job.policy?.researchDossierId || "") || null
    );
    result.targetWords = job.target_words;
    // DEEP_PREFERRED_TITLE_APPLIED
    result.title = clean(result.preferredTitle) || clean(target.title) || `Capítulo ${job.chapter_number}`;
    result.drafts = [];
    result.artifactIds = [];
    result.repairAttempts = 0;
    await release(s, job, worker, { version: "11C", step: "PLAN", draft_index: 0 }, result, 2);
    return { step, next: "PLAN", progress: 2 };
  }

  if (step === "PLAN") {
    const out = await deepPlanStep({
      depth,
      operation: job.operation,
      objective: [
        job.objective,
        researchDirective(result.researchContext),
      ]
        .filter(Boolean)
        .join("\n\n"),
      targetWords: job.target_words,
      title: result.title,
      sourceContent: String(target.content || ""),
    });
    result.plan = out.plan;
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), plan: out.model };
    const id = await artifact(s, job, "PLAN", "DEEP_PLANNER", null, out.plan as unknown, out.model);
    if (id) result.artifactIds.push(id);
    const next: DeepWorkStep = policy.useContext ? "CONTEXT" : "DRAFT";
    await release(s, job, worker, { version: "11C", step: next, draft_index: 0 }, result, 8);
    return { step, next, progress: 8 };
  }

  if (step === "CONTEXT") {
    const prior = await loadNeighbor(s, job.project_id, job.chapter_number - 1);
    const nextChapter = await loadNeighbor(s, job.project_id, job.chapter_number + 1);
    const out = await deepContextStep({
      depth,
      title: result.title,
      sourceContent: String(target.content || ""),
      priorContext: prior ? `${prior.title}\n${prior.content}` : "",
      nextContext: nextChapter ? `${nextChapter.title}\n${nextChapter.content}` : "",
      projectContext: {
        title: project.title,
        genre: project.genre,
        audience: project.target_audience,
        description: project.description,
        research: result.researchContext || null,
      },
      plan: result.plan,
    });
    result.context = out.context;
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), context: out.model };
    const id = await artifact(s, job, "CONTEXT", "LONG_CONTEXT_ANALYST", null, out.context as unknown, out.model);
    if (id) result.artifactIds.push(id);
    await release(s, job, worker, { version: "11C", step: "DRAFT", draft_index: 0 }, result, 14);
    return { step, next: "DRAFT", progress: 14 };
  }

  if (step === "DRAFT") {
    const index = Math.max(0, Number(cp.draft_index || 0));
    const labels = ["A", "B", "C"] as const;
    const label = labels[Math.min(index, 2)];
    const out = await deepDraftStep({ depth, label, operation: job.operation, title: result.title, sourceContent: String(target.content || ""), targetWords: job.target_words, plan: result.plan, context: result.context });
    result.drafts = [...result.drafts.filter((d: AnyRow) => d.label !== label), out.draft];
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), [`draft_${label}`]: out.model };
    const id = await artifact(s, job, "DRAFT", label, out.draft.content, { rationale: out.draft.rationale, strengths: out.draft.strengths, risks: out.draft.risks }, out.model);
    if (id) result.artifactIds.push(id);
    if (index + 1 < policy.draftCount) {
      const progress = 20 + (index + 1) * 10;
      await release(s, job, worker, { version: "11C", step: "DRAFT", draft_index: index + 1 }, result, progress);
      return { step, next: "DRAFT", progress };
    }
    if (!policy.useCouncil) {
      result.finalCandidate = out.draft;
      await release(s, job, worker, { version: "11C", step: "QUALITY", draft_index: index }, result, 62);
      return { step, next: "QUALITY", progress: 62 };
    }
    await release(s, job, worker, { version: "11C", step: "CRITIC", draft_index: index }, result, 50);
    return { step, next: "CRITIC", progress: 50 };
  }

  if (step === "CRITIC") {
    const out = await criticCouncilStep({ depth, title: result.title, sourceContent: String(target.content || ""), plan: result.plan, context: result.context, drafts: result.drafts });
    result.council = out.council;
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), critic: out.model };
    const id = await artifact(s, job, "CRITIC", "CRITIC_COUNCIL", null, out.council as unknown, out.model);
    if (id) result.artifactIds.push(id);
    await release(s, job, worker, { version: "11C", step: "SYNTHESIS" }, result, 60);
    return { step, next: "SYNTHESIS", progress: 60 };
  }

  if (step === "SYNTHESIS") {
    const out = await synthesisStep({ depth, title: result.title, sourceContent: String(target.content || ""), targetWords: job.target_words, plan: result.plan, context: result.context, drafts: result.drafts, council: result.council });
    result.finalCandidate = out.draft;
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), synthesis: out.model };
    const id = await artifact(s, job, "SYNTHESIS", "SYNTHESIS_EDITOR", out.draft.content, { rationale: out.draft.rationale, strengths: out.draft.strengths, risks: out.draft.risks }, out.model);
    if (id) result.artifactIds.push(id);
    await release(s, job, worker, { version: "11C", step: "QUALITY" }, result, 72);
    return { step, next: "QUALITY", progress: 72 };
  }

  if (step === "REPAIR") {
    const out = await repairStep({
      depth,
      title: result.title,
      sourceContent: String(target.content || ""),
      candidate: result.finalCandidate,
      quality: result.quality,
      targetWords: job.target_words,
      context: result.context,
      researchContext: result.researchContext,
    });
    result.finalCandidate = out.draft;
    result.repairAttempts = Number(result.repairAttempts || 0) + 1;
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), [`repair_${result.repairAttempts}`]: out.model };
    const id = await artifact(s, job, "REPAIR", "REPAIR_AGENT", out.draft.content, { rationale: out.draft.rationale, attempt: result.repairAttempts }, out.model);
    if (id) result.artifactIds.push(id);
    await release(s, job, worker, { version: "11C", step: "QUALITY" }, result, 82);
    return { step, next: "QUALITY", progress: 82 };
  }

  if (step === "QUALITY") {
    if (!result.finalCandidate?.content) throw new Error("11C worker: falta finalCandidate.");
    const out = await deepQualityStep({ depth, title: result.title, sourceContent: String(target.content || ""), candidate: result.finalCandidate, context: result.context });
    let quality = out.quality;

    const targetWords = Math.max(
      300,
      Number(job.target_words || 0)
    );

    const candidateWordCount = countCandidateWords(
      result.finalCandidate.content
    );

    const minWords = Math.floor(targetWords * 0.92);
    const maxWords = Math.ceil(targetWords * 1.08);

    if (
      candidateWordCount < minWords ||
      candidateWordCount > maxWords
    ) {
      const repair =
        `WORD_COUNT: candidato=${candidateWordCount}; ` +
        `objetivo=${targetWords}; rango obligatorio=${minWords}-${maxWords}. ` +
        `Ajusta longitud sin añadir relleno ni eliminar evidencia necesaria.`;

      quality = {
        ...quality,

        overallScore: Math.min(
          Number(quality.overallScore ?? 10),
          8.4
        ),

        verdict: "REPAIR",

        scores: {
          ...quality.scores,

          publishability: Math.min(
            Number(quality.scores.publishability ?? 10),
            7
          ),
        },

        weaknesses: [
          ...(quality.weaknesses || []),
          repair,
        ],

        requiredRepairs: [
          ...(quality.requiredRepairs || []),
          repair,
        ],
      };
    }

    const provenanceRepairs =
      detectResearchProvenanceViolations(
        result.researchContext,
        result.finalCandidate.content
      );

    if (provenanceRepairs.length) {
      quality = {
        ...quality,

        overallScore: Math.min(
          Number(quality.overallScore ?? 10),
          8.4
        ),

        verdict: "REPAIR",

        scores: {
          ...quality.scores,

          factualDiscipline: Math.min(
            Number(quality.scores.factualDiscipline ?? 10),
            6
          ),

          publishability: Math.min(
            Number(quality.scores.publishability ?? 10),
            7
          ),
        },

        weaknesses: [
          ...(quality.weaknesses || []),
          ...provenanceRepairs,
        ],

        requiredRepairs: [
          ...(quality.requiredRepairs || []),
          ...provenanceRepairs,
        ],
      };
    }
    if (quality.unsupportedNewClaims.length) quality = { ...quality, verdict: "REPAIR" };
    if (quality.overallScore < policy.threshold && quality.verdict === "APPROVED") quality = { ...quality, verdict: "REPAIR" };

    const creditGuardEnabled = !["0", "false", "off"].includes(
      clean(process.env.DEEP_CREDIT_GUARD || "1").toLowerCase()
    );
    const actionableRepair =
      (Array.isArray(quality.requiredRepairs) && quality.requiredRepairs.length > 0) ||
      (Array.isArray(quality.unsupportedNewClaims) && quality.unsupportedNewClaims.length > 0);

    if (creditGuardEnabled && quality.verdict === "REPAIR" && !actionableRepair) {
      quality = {
        ...quality,
        verdict: "REJECTED",
        weaknesses: [
          ...(quality.weaknesses || []),
          "CREDIT_GUARD: el juez no produjo requiredRepairs ni claims concretos; se detiene antes de gastar otra llamada de reparación ciega."
        ],
      };
    }

    const canRepair =
      quality.verdict === "REPAIR" &&
      (!creditGuardEnabled || actionableRepair) &&
      Number(result.repairAttempts || 0) < policy.maxRepairAttempts;
    if (!canRepair && quality.verdict === "REPAIR") quality = { ...quality, verdict: "REJECTED" };
    result.quality = quality;
    result.usage = addUsage(result.usage, out.usage);
    result.models = { ...(result.models || {}), quality: out.model };
    const id = await artifact(s, job, "QUALITY", "DEEP_QUALITY_JUDGE", null, quality as unknown, out.model);
    if (id) result.artifactIds.push(id);
    const next: DeepWorkStep = canRepair ? "REPAIR" : "PERSIST";
    await release(s, job, worker, { version: "11C", step: next }, result, canRepair ? 78 : 96);
    return { step, next, progress: canRepair ? 78 : 96, quality: quality.overallScore, verdict: quality.verdict };
  }

  if (step === "PERSIST") {
    result.completedAt = new Date().toISOString();
    result.applyAllowed = Boolean(result.quality?.verdict === "APPROVED" && result.sectionId && result.operation !== "GENERATE");
    await finish(s, job, worker, result);
    return { step, next: "COMPLETED", progress: 100, quality: result.quality?.overallScore, verdict: result.quality?.verdict };
  }

  throw new Error(`11C worker: checkpoint desconocido ${step}`);
}

export default async function handler(req: Record<string, unknown>, res: any) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (String(req.method || "").toUpperCase() !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  try {
    const expected = expectedSecret();
    if (!expected) return res.status(500).json({ ok: false, error: "Falta DEEP_WORKER_SECRET/REFINERY_WORKER_SECRET/OS4_WORKER_SECRET." });
    if (!requestSecret(req) || requestSecret(req) !== expected) return res.status(401).json({ ok: false, error: "Worker secret inválido." });
    const s = serviceClient();
    const worker = `deep-local-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
    const { data: job, error } = await s.rpc("deep_claim_work_job", { p_worker_id: worker, p_lease_seconds: LEASE_SECONDS });
    if (error) throw error;
    if (!job?.id) return res.status(200).json({ ok: true, idle: true, message: "No hay Deep Work jobs activos." });
    try {
      const info = await processJob(s, job, worker);
      return res.status(200).json({ ok: true, idle: false, job_id: job.id, status: "QUEUED", ...info });
    } catch (error) {
      const failed = await fail(s, job, worker, error);
      return res.status(500).json({ ok: false, job_id: job.id, status: failed?.status || "RETRYING", error: String((error as Record<string, unknown>)?.message || error) });
    }
  } catch (error_: unknown) {
    const error = error_ as ErrorLike;
    return res.status(500).json({ ok: false, error: String(error?.message || error) });
  }
}
