import { createClient } from "@supabase/supabase-js";
import { Os4ServerAgent, runOs4ServerAgent, Os4RuntimeResponse, writeOs4Chapter } from "./os4-runtime.js";



export type AnyRow = Record<string, any>;


export type DurableCheckpoint = {
  version: string;
  step: string;
  chapter_number: number;
  repair_iteration: number;
  research_index: number;
};


export const WORKER_VERSION = "os4-10b-durable-1.0.0";

export const DEFAULT_LEASE_SECONDS = 600;

export const QUALITY_MIN = 9.2;

export const FACTUALITY_MIN = 9.4;

export const CONTINUITY_MIN = 9.0;

export const MAX_REPAIRS = 3;


export function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(
      "OS4 worker: faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY/SUPABASE_SECRET_KEY."
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}


export function workerSecret(req: any): string {
  const direct = String(req.headers?.["x-os4-worker-secret"] || "").trim();
  if (direct) return direct;
  const auth = String(req.headers?.authorization || "");
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return String(match?.[1] || "").trim();
}


export function authorize(req: unknown) {
  const expected = String(process.env.OS4_WORKER_SECRET || "").trim();
  if (!expected) {
    throw Object.assign(
      new Error("OS4_WORKER_SECRET no configurado."),
      { statusCode: 500 }
    );
  }
  if (workerSecret(req) !== expected) {
    throw Object.assign(new Error("Unauthorized"), { statusCode: 401 });
  }
}


export function checkpointOf(job: AnyRow): DurableCheckpoint {
  const raw = job?.checkpoint && typeof job.checkpoint === "object"
    ? job.checkpoint
    : {};
  return {
    version: String(raw.version || "10B"),
    step: String(raw.step || "MARKET"),
    chapter_number: Math.max(1, Number(raw.chapter_number || 1) || 1),
    repair_iteration: Math.max(0, Number(raw.repair_iteration || 0) || 0),
    research_index: Math.max(0, Number(raw.research_index || 0) || 0),
  };
}


export function traceId(jobId: string, step: string, agent: string, suffix = "") {
  return [
    "os4d",
    jobId,
    step,
    agent,
    suffix || "0",
  ].join(":");
}


export function cleanText(value: unknown): string {
  return String(value || "").trim();
}


export function score(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10, Math.round(n * 100) / 100));
}


export function wordCount(text: string): number {
  return cleanText(text).split(/\s+/).filter(Boolean).length;
}


export function headingCount(text: string): number {
  return String(text || "").split(/\r?\n/).filter((line) => /^#{2,4}\s+\S/.test(line.trim())).length;
}


export function repetitionPenalty(text: string): number {
  const paragraphs = String(text || "")
    .split(/\n\s*\n/)
    .map((x) => x.replace(/\s+/g, " ").trim().toLowerCase())
    .filter((x) => x.length > 80);
  if (!paragraphs.length) return 0;
  const seen = new Set<string>();
  let duplicates = 0;
  for (const p of paragraphs) {
    const key = p.slice(0, 220);
    if (seen.has(key)) duplicates += 1;
    else seen.add(key);
  }
  return Math.round((duplicates / paragraphs.length) * 1000) / 100;
}


export function publicBaseUrl(): string {
  const explicit = String(process.env.OS4_PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (explicit) return explicit;
  const vercel = String(process.env.VERCEL_URL || "").trim().replace(/^https?:\/\//i, "");
  if (vercel) return `https://${vercel}`;
  return "";
}


export async function heartbeat(
  supabase: ReturnType<typeof serviceClient>,
  jobId: string,
  workerId: string,
  leaseSeconds = DEFAULT_LEASE_SECONDS
) {
  const { data, error } = await supabase.rpc("os4_heartbeat_generation_job", {
    p_job_id: jobId,
    p_worker_id: workerId,
    p_lease_seconds: leaseSeconds,
  });
  if (error) throw error;
  if (data === false) throw new Error("OS4 worker: lease perdido.");
}


export async function release(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  workerId: string,
  checkpoint: Partial<DurableCheckpoint>,
  resultPatch: AnyRow = {}
) {
  const current = checkpointOf(job);
  const next = { ...current, ...checkpoint, version: "10B" };
  const nextResult = {
    ...(job.result && typeof job.result === "object" ? job.result : {}),
    ...resultPatch,
    worker_version: WORKER_VERSION,
    last_step_at: new Date().toISOString(),
  };

  const { data, error } = await supabase.rpc("os4_release_generation_job", {
    p_job_id: job.id,
    p_worker_id: workerId,
    p_checkpoint: next,
    p_result: nextResult,
  });

  if (error) throw error;
  if (!data) throw new Error("OS4 worker: no se pudo liberar job.");
}


export async function finish(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  workerId: string,
  resultPatch: AnyRow
) {
  const result = {
    ...(job.result && typeof job.result === "object" ? job.result : {}),
    ...resultPatch,
    worker_version: WORKER_VERSION,
    completed_by: workerId,
    completed_at: new Date().toISOString(),
  };
  const { data, error } = await supabase.rpc("os4_complete_generation_job", {
    p_job_id: job.id,
    p_worker_id: workerId,
    p_result: result,
  });
  if (error) throw error;
  if (!data) throw new Error("OS4 worker: no se pudo completar job.");
}


export async function fail(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  workerId: string,
  error: unknown
) {
  const message = String((error as Record<string, unknown>)?.message || error).slice(0, 6000);
  const { data, error: rpcError } = await supabase.rpc("os4_fail_generation_job", {
    p_job_id: job.id,
    p_worker_id: workerId,
    p_error: message,
  });
  if (rpcError) throw rpcError;
  return data;
}


export async function ensureProfile(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  project: AnyRow
) {
  const mode = String(job?.payload?.mode || "AUTONOMOUS").toUpperCase();
  const { error } = await supabase
    .from("os4_profiles")
    .upsert(
      {
        project_id: project.id,
        user_id: job.user_id,
        mode: ["AUTONOMOUS", "SUPERVISED", "EDITORIAL"].includes(mode)
          ? mode
          : "AUTONOMOUS",
        status: "RUNNING",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "project_id" }
    );
  if (error) throw error;
}


export async function patchProfile(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string,
  patch: AnyRow
) {
  const { error } = await supabase
    .from("os4_profiles")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("project_id", projectId);
  if (error) throw error;
}


export async function getProfile(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string
): Promise<AnyRow> {
  const { data, error } = await supabase
    .from("os4_profiles")
    .select("*")
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) throw error;
  return data || {};
}


export async function event(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  stage: string,
  status: string,
  message: string,
  scoreValue?: number,
  metadata: AnyRow = {}
) {
  if (!job.project_id || !job.user_id) return;
  const { error } = await supabase.from("os4_events").insert({
    user_id: job.user_id,
    project_id: job.project_id,
    stage,
    status,
    message,
    score: Number.isFinite(scoreValue) ? scoreValue : null,
    metadata: { ...metadata, durable_job_id: job.id, worker_version: WORKER_VERSION },
  });
  if (error) throw error;
}


export async function cachedAgent<T = any>(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  args: {
    agent: Os4ServerAgent;
    action: string;
    payload: AnyRow;
    trace: string;
    inputSummary: string;
  }
): Promise<T> {
  const { data: previous, error: previousError } = await supabase
    .from("os4_agent_runs")
    .select("*")
    .eq("trace_id", args.trace)
    .eq("status", "COMPLETED")
    .order("created_at", { ascending: false })
    .limit(1);

  if (previousError) throw previousError;
  if (previous?.[0]) return previous[0].output as T;

  const response = await runOs4ServerAgent<T>({
    agent: args.agent,
    action: args.action,
    payload: args.payload,
    traceId: args.trace,
    userId: job.user_id,
  });

  await insertAgentRun(supabase, job, response, args.action, args.inputSummary);
  return response.output;
}


export async function insertAgentRun(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  response: Os4RuntimeResponse<any>,
  action: string,
  inputSummary: string
) {
  const out = response.output || {};
  const { error } = await supabase.from("os4_agent_runs").insert({
    user_id: job.user_id,
    project_id: job.project_id,
    trace_id: response.trace_id,
    agent: response.agent,
    action,
    status: "COMPLETED",
    model: response.model,
    input_summary: inputSummary.slice(0, 4000),
    output: response.output || {},
    score: Number(
      out?.global_score ??
      out?.score ??
      out?.market_score ??
      out?.blueprint_score ??
      null
    ),
    latency_ms: response.latency_ms,
    input_tokens: Number(response.usage?.input_tokens || 0),
    output_tokens: Number(response.usage?.output_tokens || 0),
    estimated_cost_usd: Number(response.usage?.estimated_cost_usd || 0),
    metadata: {
      durable: true,
      job_id: job.id,
      worker_version: WORKER_VERSION,
    },
  });
  if (error) throw error;
}


export async function cachedWriter(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  args: {
    trace: string;
    title: string;
    topic: string;
    chapterNumber: number;
    chapterPlan: AnyRow;
    researchContext: string;
    authorDna: unknown;
    knowledgeGraph: unknown;
    previousChapters: AnyRow[];
    targetWords: number;
  }
): Promise<string> {
  const { data: previous, error } = await supabase
    .from("os4_agent_runs")
    .select("*")
    .eq("trace_id", args.trace)
    .eq("status", "COMPLETED")
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  if (previous?.[0]?.output?.text) return String(previous[0].output.text);

  const response = await writeOs4Chapter({
    traceId: args.trace,
    userId: job.user_id,
    title: args.title,
    topic: args.topic,
    chapterNumber: args.chapterNumber,
    chapterPlan: args.chapterPlan,
    researchContext: args.researchContext,
    authorDna: args.authorDna,
    knowledgeGraph: args.knowledgeGraph,
    previousChapters: args.previousChapters,
    targetWords: args.targetWords,
  });

  await insertAgentRun(
    supabase,
    job,
    response,
    "WRITE_CHAPTER",
    `Durable writer chapter ${args.chapterNumber}`
  );
  return String(response.output.text || "");
}


export function outlineFromBlueprint(blueprint: AnyRow) {
  const chapters = Array.isArray(blueprint?.chapters) ? blueprint.chapters : [];
  return chapters.map((chapter: AnyRow, index: number) => ({
    id: `outline_${String(Number(chapter?.chapter_number || index + 1)).padStart(2, "0")}`,
    chapter_number: Number(chapter?.chapter_number || index + 1),
    chapter_title: cleanText(chapter?.chapter_title) || `Capítulo ${index + 1}`,
    objective: cleanText(chapter?.objective),
    key_points: Array.isArray(chapter?.key_points) ? chapter.key_points : [],
    subheads_h2: Array.isArray(chapter?.subheads_h2) ? chapter.subheads_h2 : [],
    tools_frameworks: [],
    exercises: [],
    deliverable: "",
    transition_to_next: cleanText(chapter?.transition_to_next),
    status: "PENDING",
    target_words: Math.max(800, Number(chapter?.target_words || 3000) || 3000),
    os4: {
      chapter_thesis: cleanText(chapter?.chapter_thesis),
      required_facts: Array.isArray(chapter?.required_facts) ? chapter.required_facts : [],
      source_needs: Array.isArray(chapter?.source_needs) ? chapter.source_needs : [],
      contradiction_checks: Array.isArray(chapter?.contradiction_checks)
        ? chapter.contradiction_checks
        : [],
    },
  }));
}


export async function upsertSection(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string,
  chapterNumber: number,
  title: string,
  content: string,
  status: "PENDING" | "COMPLETED"
): Promise<string> {
  const { data: existing, error: selectError } = await supabase
    .from("sections")
    .select("id")
    .eq("project_id", projectId)
    .eq("type", "CHAPTER")
    .eq("chapter_number", chapterNumber)
    .limit(1);
  if (selectError) throw selectError;

  if (existing?.[0]?.id) {
    const id = existing[0].id;
    const { error } = await supabase
      .from("sections")
      .update({
        title,
        content,
        status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw error;
    return id;
  }

  const { data, error } = await supabase
    .from("sections")
    .insert({
      project_id: projectId,
      type: "CHAPTER",
      chapter_number: chapterNumber,
      title,
      content,
      status,
    })
    .select("id")
    .single();
  if (error) throw error;
  return String(data.id);
}


export async function versionSection(
  supabase: ReturnType<typeof serviceClient>,
  sectionId: string,
  content: string
) {
  const { data: latest, error: latestError } = await supabase
    .from("section_versions")
    .select("content")
    .eq("section_id", sectionId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (latestError) throw latestError;
  if (String(latest?.[0]?.content || "") === content) return;

  const { error } = await supabase
    .from("section_versions")
    .insert({ section_id: sectionId, content });
  if (error) throw error;
}


export async function getSection(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string,
  chapterNumber: number
): Promise<AnyRow | null> {
  const { data, error } = await supabase
    .from("sections")
    .select("*")
    .eq("project_id", projectId)
    .eq("type", "CHAPTER")
    .eq("chapter_number", chapterNumber)
    .limit(1);
  if (error) throw error;
  return data?.[0] || null;
}


export async function completedChapters(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string
): Promise<AnyRow[]> {
  const { data, error } = await supabase
    .from("sections")
    .select("*")
    .eq("project_id", projectId)
    .eq("type", "CHAPTER")
    .eq("status", "COMPLETED")
    .order("chapter_number", { ascending: true });
  if (error) throw error;
  return data || [];
}


export async function previousChapterContext(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string,
  chapterNumber: number
): Promise<AnyRow[]> {
  const { data, error } = await supabase
    .from("sections")
    .select("chapter_number,title,content")
    .eq("project_id", projectId)
    .eq("type", "CHAPTER")
    .lt("chapter_number", chapterNumber)
    .order("chapter_number", { ascending: false })
    .limit(3);
  if (error) throw error;
  return (data || []).reverse().map((x: AnyRow) => ({
    chapter_number: x.chapter_number,
    title: x.title,
    tail: String(x.content || "").slice(-3500),
  }));
}


export async function buildAndPersistMaster(
  supabase: ReturnType<typeof serviceClient>,
  project: AnyRow
): Promise<string> {
  const chapters = await completedChapters(supabase, project.id);
  const parts = [`# ${project.title}`];
  for (const chapter of chapters) {
    const n = Number(chapter.chapter_number || 0);
    const title = cleanText(chapter.title) || `Capítulo ${n}`;
    const body = cleanText(chapter.content)
      .replace(/^\s*#{1,3}\s*cap[ií]tulo\b[^\n]*\n+/i, "")
      .trim();
    if (body) parts.push(`## ${title}\n\n${body}`);
  }
  const master = parts.join("\n\n---\n\n").trim() + "\n";

  const { data: latest, error: latestError } = await supabase
    .from("master_documents")
    .select("version,content")
    .eq("project_id", project.id)
    .order("version", { ascending: false })
    .limit(1);
  if (latestError) throw latestError;

  if (String(latest?.[0]?.content || "") !== master) {
    const nextVersion = Number(latest?.[0]?.version || 0) + 1;
    const { error } = await supabase.from("master_documents").insert({
      project_id: project.id,
      title: project.title,
      content: master,
      version: nextVersion,
    });
    if (error) throw error;
  }
  return master;
}


export async function latestMaster(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string
): Promise<string> {
  const { data, error } = await supabase
    .from("master_documents")
    .select("content")
    .eq("project_id", projectId)
    .order("version", { ascending: false })
    .limit(1);
  if (error) throw error;
  return String(data?.[0]?.content || "");
}


export async function persistClaims(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  chapterNumber: number,
  claims: AnyRow[]
) {
  const { error: delError } = await supabase
    .from("os4_claims")
    .delete()
    .eq("project_id", job.project_id)
    .eq("chapter_number", chapterNumber);
  if (delError) throw delError;

  const rows = (Array.isArray(claims) ? claims : [])
    .filter((x) => cleanText(x?.claim))
    .slice(0, 150)
    .map((x) => ({
      user_id: job.user_id,
      project_id: job.project_id,
      chapter_number: chapterNumber,
      claim: cleanText(x.claim),
      status: ["VERIFIED", "PARTIAL", "DISPUTED", "UNVERIFIED", "REJECTED"].includes(
        String(x?.status || "").toUpperCase()
      )
        ? String(x.status).toUpperCase()
        : "UNVERIFIED",
      confidence: Math.max(0, Math.min(1, Number(x?.confidence || 0))),
      evidence: Array.isArray(x?.evidence) ? x.evidence : [],
      source_urls: Array.isArray(x?.source_urls)
        ? x.source_urls
        : Array.isArray(x?.evidence_source_urls)
          ? x.evidence_source_urls
          : [],
      updated_at: new Date().toISOString(),
    }));

  if (!rows.length) return;
  const { error } = await supabase.from("os4_claims").insert(rows);
  if (error) throw error;
}


export async function qualityReportExists(
  supabase: ReturnType<typeof serviceClient>,
  projectId: string,
  chapterNumber: number,
  iteration: number
) {
  const { data, error } = await supabase
    .from("os4_quality_reports")
    .select("*")
    .eq("project_id", projectId)
    .eq("chapter_number", chapterNumber)
    .eq("iteration", iteration)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0] || null;
}


export async function persistQuality(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  chapterNumber: number,
  iteration: number,
  text: string,
  reviews: AnyRow[],
  judge: AnyRow
) {
  const existing = await qualityReportExists(
    supabase,
    job.project_id,
    chapterNumber,
    iteration
  );
  if (existing) return existing;

  const dimensions = judge?.dimensions && typeof judge.dimensions === "object"
    ? judge.dimensions
    : {};
  const blockingIssues = Array.isArray(judge?.blocking_issues)
    ? judge.blocking_issues
    : [];
  const decision = String(judge?.decision || "").toUpperCase();
  const factuality = score(dimensions?.factuality);
  const continuity = score(dimensions?.continuity);
  const globalScore = score(judge?.global_score);
  const anyBlocking = reviews.some((x) => Boolean(x?.blocking)) || blockingIssues.length > 0;

  let status = "REWRITE_REQUIRED";
  if (
    decision === "APPROVE" &&
    globalScore >= QUALITY_MIN &&
    factuality >= FACTUALITY_MIN &&
    continuity >= CONTINUITY_MIN &&
    !anyBlocking
  ) {
    status = "APPROVED";
  } else if (decision === "BLOCK" || anyBlocking) {
    status = "BLOCKED";
  }

  const deterministic = {
    words: wordCount(text),
    paragraph_count: String(text || "").split(/\n\s*\n/).filter(Boolean).length,
    heading_count: headingCount(text),
    repetition_penalty: repetitionPenalty(text),
    generic_phrase_penalty: 0,
  };

  const row = {
    user_id: job.user_id,
    project_id: job.project_id,
    chapter_number: chapterNumber,
    global_score: globalScore,
    status,
    dimensions,
    deterministic,
    council: reviews,
    blocking_issues: blockingIssues,
    rewrite_instructions: Array.isArray(judge?.rewrite_instructions)
      ? judge.rewrite_instructions
      : [],
    iteration,
  };

  const { data, error } = await supabase
    .from("os4_quality_reports")
    .insert(row)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}


export async function runResearchQuery(
  query: string,
  urls: string[],
  maxSources: number
): Promise<AnyRow> {
  const base = publicBaseUrl();
  if (!base) {
    return {
      sources: [],
      facts: [],
      research_context: `INVESTIGACIÓN PENDIENTE: ${query}\nNo existe OS4_PUBLIC_BASE_URL/VERCEL_URL.`,
    };
  }

  const response = await fetch(`${base}/api/research`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-worker-secret": String(process.env.OS4_WORKER_SECRET || "").trim(),
    },
    body: JSON.stringify({ query, urls, maxSources }),
  });

  const raw = await response.text();
  let data: any = {};
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`Research API inválida (${response.status}): ${raw.slice(0, 400)}`);
  }
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || `Research HTTP ${response.status}`);
  }
  return data;
}


export function mergeResearchBundle(bundle: AnyRow, part: AnyRow, plan: AnyRow) {
  const sources = [
    ...(Array.isArray(bundle?.sources) ? bundle.sources : []),
    ...(Array.isArray(part?.sources) ? part.sources : []),
  ];
  const uniqueSources = Array.from(
    new Map(
      sources.map((s: AnyRow) => [
        String(s?.url || s?.title || JSON.stringify(s)),
        s,
      ])
    ).values()
  );

  const facts = [
    ...(Array.isArray(bundle?.facts) ? bundle.facts : []),
    ...(Array.isArray(part?.facts) ? part.facts : []),
  ].slice(0, 250);

  const contexts = [
    cleanText(bundle?.compiled_context),
    cleanText(part?.research_context),
  ].filter(Boolean);

  const queryCount = Math.max(
    1,
    Array.isArray(plan?.queries) ? plan.queries.length : 1
  );
  const coverage = Math.min(10, (uniqueSources.length / Math.max(1, queryCount * 2)) * 10);

  return {
    plan,
    sources: uniqueSources,
    facts,
    compiled_context: contexts.join("\n\n---\n\n").slice(0, 65000),
    coverage_score: Math.round(coverage * 100) / 100,
  };
}


export async function processHealthcheck(
  supabase: ReturnType<typeof serviceClient>,
  job: AnyRow,
  workerId: string
) {
  await finish(supabase, job, workerId, {
    healthcheck: true,
    probe_token: job?.payload?.probe_token || null,
    scheduler_verified: true,
    lease_claimed: true,
    processed_at: new Date().toISOString(),
  });
}
