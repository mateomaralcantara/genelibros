import { supabase } from "../supabase";

export type AuthMonitorSnapshot = {
  ok: boolean;
  authenticated: boolean;
  user_id_masked: string | null;
  email_masked: string | null;
  backend: { reachable: boolean; server_env_ready: boolean };
  supabase: { auth_ok: boolean; database_ok: boolean; project_access_ok: boolean };
  project: { id: string; exists: boolean; owned_by_user: boolean };
  research: { jobs: number; completed: number; active: number; exists_for_project: boolean };
  pbi: { audits: number; latest_gate_passed: boolean | null };
};

async function sessionToken() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new Error(`Auth Monitor: ${error.message}`);
  const session = data.session;
  if (!session?.access_token) throw new Error("Auth Monitor: no hay sesion Supabase activa.");
  return session.access_token;
}

export async function getLocalAuthState() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) return { session: null, user: null, session_error: sessionError.message, user_error: null };
  const { data: userData, error: userError } = await supabase.auth.getUser();
  return { session: sessionData.session, user: userData.user || null, session_error: null, user_error: userError?.message || null };
}

export async function getAuthMonitorSnapshot(projectId: string): Promise<AuthMonitorSnapshot> {
  const token = await sessionToken();
  const response = await fetch(`/api/auth-health?project_id=${encodeURIComponent(projectId)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const raw = await response.text();
  let body: any = null;
  try { body = raw ? JSON.parse(raw) : {}; }
  catch { body = { ok: false, error: raw || `HTTP ${response.status}` }; }
  if (!response.ok || !body?.ok) throw new Error(body?.error || `Auth Monitor HTTP ${response.status}`);
  return body as AuthMonitorSnapshot;
}