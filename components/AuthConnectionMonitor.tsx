import type { ErrorLike } from "../src/lib/error-like.js";
import React, { useEffect, useState } from "react";
import type { Project } from "../types";
import { getAuthMonitorSnapshot, getLocalAuthState, type AuthMonitorSnapshot } from "../src/lib/auth-monitor/client";

type Props = { project: Project };
type LocalState = Awaited<ReturnType<typeof getLocalAuthState>>;

const Pill: React.FC<{label:string; ok:boolean|null; detail?:React.ReactNode}> = ({label,ok,detail}) => {
  const tone = ok===true ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" : ok===false ? "border-rose-500/30 bg-rose-500/10 text-rose-300" : "border-amber-500/30 bg-amber-500/10 text-amber-300";
  return <div className={`rounded-lg border p-2 ${tone}`}>
    <div className="text-[8px] font-black uppercase tracking-widest">{label}</div>
    <div className="mt-1 text-[10px] font-black">{ok===true?"OK":ok===false?"FAIL":"WAIT"}</div>
    {detail ? <div className="mt-1 break-all text-[8px] opacity-80">{detail}</div> : null}
  </div>;
};

const AuthConnectionMonitor: React.FC<Props> = ({ project }) => {
  const [local,setLocal] = useState<LocalState|null>(null);
  const [remote,setRemote] = useState<AuthMonitorSnapshot|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState<string|null>(null);

  const refresh = async () => {
    setBusy(true); setError(null);
    try {
      const localState = await getLocalAuthState();
      setLocal(localState);
      if (!localState.session?.access_token) { setRemote(null); return; }
      setRemote(await getAuthMonitorSnapshot(project.id));
    } catch (e_: unknown) {
      const e = e_ as ErrorLike;
      setRemote(null); setError(String(e?.message || e));
    } finally { setBusy(false); }
  };

  useEffect(()=>{ void refresh(); },[project.id]);

  const localAuthenticated = Boolean(local?.session?.access_token && local?.user?.id);
  const expiry = local?.session?.expires_at ? new Date(local.session.expires_at*1000).toLocaleString() : "-";

  return <div className="space-y-3" data-genelibros-monitor="AUTH_CONNECTION_MONITOR">
    <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-black uppercase tracking-widest text-cyan-300">Auth & Connection Monitor</div>
          <div className="mt-1 text-[9px] text-slate-400">Sesion, usuario, Supabase, backend, ownership, Research 11D y PBI. Nunca muestra tokens ni claves.</div>
        </div>
        <button type="button" disabled={busy} onClick={()=>void refresh()} className="rounded-lg bg-cyan-700 px-3 py-2 text-[10px] font-black text-white disabled:opacity-30">{busy?"VERIFICANDO...":"VERIFICAR TODO"}</button>
      </div>
    </div>

    <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
      <Pill label="SESSION" ok={local?localAuthenticated:null} detail={localAuthenticated?`Expira: ${expiry}`:(local?.session_error || "Sin sesion")} />
      <Pill label="USER" ok={local?Boolean(local.user?.id):null} detail={remote?.user_id_masked || (local?.user?.id ? `${local.user.id.slice(0,4)}...${local.user.id.slice(-4)}` : "-")} />
      <Pill label="SUPABASE AUTH" ok={remote?remote.supabase.auth_ok:(local?localAuthenticated:null)} detail={remote?.email_masked || "-"} />
      <Pill label="BACKEND API" ok={remote?remote.backend.reachable:(error?false:null)} detail={remote?.backend.server_env_ready?"Server env OK":(error || "-")} />
      <Pill label="DATABASE" ok={remote?remote.supabase.database_ok:null} detail={remote?.supabase.database_ok?"REST + service access":"-"} />
      <Pill label="PROJECT OWNER" ok={remote?remote.project.owned_by_user:null} detail={remote?(remote.project.exists?"Proyecto encontrado":"Proyecto no encontrado"):"-"} />
      <Pill label="RESEARCH 11D" ok={remote?remote.research.exists_for_project:null} detail={remote?`${remote.research.jobs} jobs | ${remote.research.completed} complete | ${remote.research.active} active`:"-"} />
      <Pill label="PBI 12B" ok={remote?remote.pbi.audits>0:null} detail={remote?`${remote.pbi.audits} audit(s) | gate ${remote.pbi.latest_gate_passed===true?"PASS":remote.pbi.latest_gate_passed===false?"BLOCKED":"WAIT"}`:"-"} />
    </div>

    {remote ? <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 text-[9px] text-slate-400"><b className="text-slate-300">PROJECT:</b> {project.id} | <b className="text-slate-300">USER:</b> {remote.user_id_masked || "-"} | <b className="text-slate-300">AUTH:</b> {remote.authenticated?"AUTENTICADO":"NO"}</div> : null}
    {error ? <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-[10px] text-rose-200">{error}</div> : null}
  </div>;
};

export default AuthConnectionMonitor;