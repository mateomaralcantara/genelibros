import { supabase } from "../supabase";

export type LegacyBootstrapChapter = {
  chapter_number: number;
  title: string;
  words: number;
  content_hash: string;
  factual_hint_count: number;
  research_status: "RESEARCH_READY" | "RESEARCH_ACTIVE" | "BUDGET_STOPPED" | "NEEDS_RESEARCH";
  research_job_id?: string | null;
  research_job_status?: string | null;
};

export type LegacyBootstrapPlan = {
  kind: "LEGACY_BOOTSTRAP_PLAN";
  version: "12B.5";
  zero_cost_plan: true;
  requires_explicit_authorization: true;
  project_id: string;
  book_title: string;
  total_chapters: number;
  total_words: number;
  research_ready: number;
  research_active: number;
  research_budget_stopped: number;
  research_pending: number;
  chapters: LegacyBootstrapChapter[];
  created_at: string;
};

async function authHeaders() {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Legacy Bootstrap: no hay sesiÃƒÂ³n activa.");
  return { "content-type": "application/json", authorization: `Bearer ${token}` };
}

async function parseResponse(response: Response) {
  const raw = await response.text();
  let body: any = null;
  try { body = raw ? JSON.parse(raw) : {}; }
  catch { body = { ok:false, error: raw || `HTTP ${response.status}` }; }
  if (!response.ok || !body?.ok) throw new Error(body?.error || `Legacy Bootstrap HTTP ${response.status}`);
  return body;
}

export async function getLegacyBootstrap(projectId: string) {
  const response = await fetch(`/api/provenance-bootstrap?project_id=${encodeURIComponent(projectId)}`, {
    headers: await authHeaders(),
  });
  return parseResponse(response);
}

export async function createLegacyBootstrapPlan(projectId: string) {
  const response = await fetch("/api/provenance-bootstrap", {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ action:"plan", project_id:projectId }),
  });
  return parseResponse(response);
}

export type ResearchBatchGuardOptions = {
  batch_size: 1 | 3 | 5 | "ALL";
  max_sources: number;
  max_calls: number;
  max_queries: number;
  first_pass_only: boolean;
};

export async function authorizeAndQueueLegacyResearch(
  projectId: string,
  options: ResearchBatchGuardOptions,
) {
  const response = await fetch("/api/provenance-bootstrap", {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({
      action:"authorize_and_queue",
      project_id:projectId,
      authorization:"EXPLICIT_USER_APPROVAL",
      guard: options,
    }),
  });
  return parseResponse(response);
}
export async function resumeBudgetStoppedResearch(
  projectId: string,
  chapterNumber: number,
  options: ResearchBatchGuardOptions,
) {
  const response = await fetch("/api/provenance-bootstrap", {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({
      action:"resume_budget_stopped",
      project_id:projectId,
      chapter_number:chapterNumber,
      authorization:"EXPLICIT_USER_APPROVAL",
      guard: options,
    }),
  });
  return parseResponse(response);
}