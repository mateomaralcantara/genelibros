import { supabase } from "../supabase";
import type {
  ProvenanceGate,
  ProvenanceSnapshot,
} from "./types";

async function authHeaders(json = true) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("PBI 12B: no hay sesión Supabase activa.");
  return {
    ...(json ? { "content-type": "application/json" } : {}),
    authorization: `Bearer ${token}`,
  };
}

async function bodyOf(response: Response) {
  const raw = await response.text();
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return { ok: false, error: raw || `HTTP ${response.status}` };
  }
}

export async function runProvenanceAuditNow(
  projectId: string,
  chapterNumber?: number | null,
): Promise<ProvenanceSnapshot> {
  const response = await fetch("/api/provenance-jobs", {
    method: "POST",
    headers: await authHeaders(true),
    body: JSON.stringify({
      action: "audit_now",
      project_id: projectId,
      chapter_number: chapterNumber ?? null,
    }),
  });
  const body = await bodyOf(response);
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error || `PBI audit HTTP ${response.status}`);
  }
  return body as ProvenanceSnapshot;
}

export async function enqueueProvenanceAudit(
  projectId: string,
  chapterNumber?: number | null,
) {
  const response = await fetch("/api/provenance-jobs", {
    method: "POST",
    headers: await authHeaders(true),
    body: JSON.stringify({
      action: "enqueue",
      project_id: projectId,
      chapter_number: chapterNumber ?? null,
    }),
  });
  const body = await bodyOf(response);
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error || `PBI enqueue HTTP ${response.status}`);
  }
  return body;
}

export async function getProvenanceSnapshot(
  projectId: string,
): Promise<ProvenanceSnapshot> {
  const response = await fetch(
    `/api/provenance-jobs?project_id=${encodeURIComponent(projectId)}`,
    { headers: await authHeaders(false) },
  );
  const body = await bodyOf(response);
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error || `PBI snapshot HTTP ${response.status}`);
  }
  return body as ProvenanceSnapshot;
}

export async function getProvenanceGate(
  projectId: string,
): Promise<ProvenanceGate> {
  const response = await fetch(
    `/api/provenance-gate?project_id=${encodeURIComponent(projectId)}`,
    { headers: await authHeaders(false) },
  );
  const body = await bodyOf(response);
  if (!response.ok || !body?.ok) {
    throw new Error(body?.error || `PBI gate HTTP ${response.status}`);
  }
  return body as ProvenanceGate;
}

export async function assertProvenanceGate(projectId: string) {
  const gate = await getProvenanceGate(projectId);
  if (!gate.allowed) {
    const a = gate.audit;
    const details = a
      ? `critical=${a.critical_unsupported}, invalid_sources=${a.invalid_sources}, coverage=${a.coverage_percent}%`
      : "sin auditoría persistida";
    throw new Error(
      `PUBLISHING BLOQUEADO POR PBI 12B: ${gate.reason}. ${details}. Ejecuta AUDITAR LIBRO en Provenance & Bibliography.`,
    );
  }
  return gate;
}