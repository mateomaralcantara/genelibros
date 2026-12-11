import type { ErrorLike } from "../src/lib/error-like.js";
import React, { useEffect, useMemo, useState } from "react";
import type { Project } from "../types";
import {
  authorizeAndQueueLegacyResearch,
  createLegacyBootstrapPlan,
  getLegacyBootstrap,
  resumeBudgetStoppedResearch,
  type LegacyBootstrapPlan,
  type ResearchBatchGuardOptions,
} from "../src/lib/provenance-bibliography/bootstrap-client";

type Props = { project: Project };
type BatchSize = 1 | 3 | 5 | "ALL";

const LegacyManuscriptBootstrap12B3: React.FC<Props> = ({ project }) => {
  const [plan,setPlan]=useState<LegacyBootstrapPlan | null>(null);
  const [authorization,setAuthorization]=useState<any>(null);
  const [busy,setBusy]=useState<"plan"|"queue"|"resume"|"refresh"|null>(null);
  const [error,setError]=useState<string|null>(null);
  const [notice,setNotice]=useState<string|null>(null);

  const [batchSize,setBatchSize]=useState<BatchSize>(1);
  const [maxSources,setMaxSources]=useState(6);
  const [maxCalls,setMaxCalls]=useState(16);
  const [maxQueries,setMaxQueries]=useState(4);
  const [firstPassOnly,setFirstPassOnly]=useState(true);

  useEffect(()=>{
    setPlan(null);
    setAuthorization(null);
    setError(null);
    setNotice(null);
    setBatchSize(1);
    setMaxSources(6);
    setMaxCalls(16);
    setMaxQueries(4);
    setFirstPassOnly(true);
  },[project.id]);

  const load=async()=>{
    setBusy("refresh");
    setError(null);
    try {
      const body=await getLegacyBootstrap(project.id);
      setPlan((body?.current || body?.stored_plan || null) as LegacyBootstrapPlan | null);
      setAuthorization(body?.authorization || null);
    } catch(e_: unknown) {
      const e = e_ as ErrorLike;
      setError(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };

  const createPlan=async()=>{
    setBusy("plan");
    setError(null);
    setNotice(null);
    try {
      const body=await createLegacyBootstrapPlan(project.id);
      setPlan(body?.plan || null);
      setNotice("Plan actualizado sin LLM ni llamadas a proveedores.");
    } catch(e_: unknown) {
      const e = e_ as ErrorLike;
      setError(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };

  const rows=useMemo(
    ()=>Array.isArray(plan?.chapters) ? plan!.chapters : [],
    [plan],
  );

  const stopped=useMemo(
    ()=>rows
      .filter((r:Record<string, unknown>)=>r.research_status==="BUDGET_STOPPED")
      .sort((a:Record<string, unknown>,b:Record<string, unknown>)=>Number(a.chapter_number)-Number(b.chapter_number)),
    [rows],
  );

  const pending=useMemo(
    ()=>rows
      .filter((r:Record<string, unknown>)=>r.research_status==="NEEDS_RESEARCH")
      .sort((a:Record<string, unknown>,b:Record<string, unknown>)=>Number(a.chapter_number)-Number(b.chapter_number)),
    [rows],
  );

  const resumeCandidate:any=stopped[0] || null;
  const selectedCount=batchSize==="ALL"
    ? pending.length
    : Math.min(Number(batchSize),pending.length);

  const selectedChapters=pending
    .slice(0,selectedCount)
    .map((r:Record<string, unknown>)=>r.chapter_number);

  const sourceCeiling=selectedCount*maxSources;
  const callCeiling=selectedCount*maxCalls;
  const queryCeiling=selectedCount*maxQueries;

  const guard:ResearchBatchGuardOptions={
    batch_size:batchSize,
    max_sources:maxSources,
    max_calls:maxCalls,
    max_queries:maxQueries,
    first_pass_only:firstPassOnly,
  };

  const resumeStopped=async()=>{
    if(!resumeCandidate) return;

    const previousCalls=Number(resumeCandidate?.research_calls_used || 0);
    const extra=Math.max(0,maxCalls-previousCalls);

    const approved=window.confirm([
      "PBI 12B.5 - SAFE RESUME",
      "",
      `Capitulo: ${resumeCandidate.chapter_number}`,
      `Job anterior: ${resumeCandidate.research_job_id || "-"}`,
      `Detenido antes de: ${resumeCandidate.research_stopped_before || "desconocido"}`,
      `Calls ya usadas: ${previousCalls}`,
      `Nuevo techo TOTAL: ${maxCalls}`,
      `Capacidad adicional maxima: ${extra}`,
      `Fuentes maximas: ${maxSources}`,
      `Queries maximas: ${maxQueries}`,
      `First pass only: ${firstPassOnly ? "SI" : "NO"}`,
      "",
      "Esta accion SOLO encola la reanudacion.",
      "El consumo comienza cuando ejecutes Research 11D worker.",
      "",
      "AUTORIZAS reanudar este capitulo?",
    ].join("\n"));

    if(!approved) {
      setNotice("Reanudacion NO autorizada.");
      return;
    }

    setBusy("resume");
    setError(null);
    setNotice(null);

    try {
      const body=await resumeBudgetStoppedResearch(
        project.id,
        Number(resumeCandidate.chapter_number),
        guard,
      );
      setPlan(body?.plan || plan);
      setAuthorization(body?.authorization || null);
      setNotice(
        `Capitulo ${resumeCandidate.chapter_number} reencolado desde ${resumeCandidate.research_stopped_before || "checkpoint"} con techo total de ${maxCalls} calls.`
      );
    } catch(e_: unknown) {
      const e = e_ as ErrorLike;
      setError(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };

  const authorize=async()=>{
    if(!plan) return;

    if(stopped.length>0) {
      setNotice("Hay Research detenido por presupuesto. Reanudalo antes de abrir un capitulo nuevo.");
      return;
    }

    if(selectedCount<=0) {
      setNotice("No hay capitulos pendientes que encolar.");
      return;
    }

    const approved=window.confirm([
      "PBI 12B.5 - NEW RESEARCH BATCH",
      "",
      `Capitulos autorizados: ${selectedChapters.join(", ")}`,
      `Jobs maximos: ${selectedCount}`,
      `Fuentes maximas por job: ${maxSources}`,
      `Calls maximas por job: ${maxCalls}`,
      `Queries maximas por job: ${maxQueries}`,
      `First pass only: ${firstPassOnly ? "SI" : "NO"}`,
      "",
      `Techo del batch: ${sourceCeiling} fuentes / ${callCeiling} calls / ${queryCeiling} queries.`,
      "",
      "AUTORIZAS encolar SOLO este batch?",
    ].join("\n"));

    if(!approved) {
      setNotice("Research NO autorizado.");
      return;
    }

    setBusy("queue");
    setError(null);
    setNotice(null);

    try {
      const body=await authorizeAndQueueLegacyResearch(project.id,guard);
      setPlan(body?.plan || plan);
      setAuthorization(body?.authorization || null);
      setNotice(`${Number(body?.authorization?.queued || 0)} Research job(s) encolados.`);
    } catch(e_: unknown) {
      const e = e_ as ErrorLike;
      setError(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="space-y-3"
      data-genelibros-family="PBI_12B5_COMPLETION_INTEGRITY_GUARD"
    >
      <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
        <div className="text-[10px] font-black uppercase tracking-widest text-amber-300">
          PBI 12B.5 - Completion Integrity + Cost Guard
        </div>

        <div className="mt-1 text-[10px] leading-relaxed text-slate-400">
          COMPLETED ya no significa Research Ready por si solo.
          Se exige dossier y claims. Un corte por presupuesto aparece como BUDGET_STOPPED
          y debe reanudarse antes de abrir el siguiente capitulo.
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={()=>void createPlan()}
            className="rounded-lg bg-amber-700 px-3 py-2 text-[10px] font-black text-white disabled:opacity-30"
          >
            {busy==="plan" ? "ANALIZANDO..." : "PREPARAR PLAN 0$"}
          </button>

          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={()=>void load()}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[10px] font-black text-slate-300 disabled:opacity-30"
          >
            {busy==="refresh" ? "REFRESCANDO..." : "REFRESCAR"}
          </button>
        </div>
      </div>

      {plan ? (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-7">
            <Metric label="CAPITULOS" value={plan.total_chapters} />
            <Metric label="PALABRAS" value={plan.total_words.toLocaleString()} />
            <Metric label="RESEARCH OK" value={plan.research_ready} />
            <Metric label="ACTIVOS" value={plan.research_active} />
            <Metric label="BUDGET STOP" value={Number((plan as Record<string, unknown>).research_budget_stopped || 0)} />
            <Metric label="PENDIENTES" value={plan.research_pending} />
            <Metric
              label="ESTADO"
              value={
                plan.research_pending===0 &&
                plan.research_active===0 &&
                Number((plan as Record<string, unknown>).research_budget_stopped || 0)===0
                  ? "READY"
                  : "RESEARCH REQUIRED"
              }
            />
          </div>

          <div className="rounded-xl border border-fuchsia-500/25 bg-fuchsia-500/5 p-3">
            <div className="text-[10px] font-black uppercase tracking-widest text-fuchsia-300">
              12B.5 - Completion Integrity Guard
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5">
              <label className="text-[9px] text-slate-400">
                BATCH
                <select
                  value={String(batchSize)}
                  onChange={(e)=>setBatchSize(
                    e.target.value==="ALL"
                      ? "ALL"
                      : Number(e.target.value) as 1|3|5
                  )}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-slate-200"
                >
                  <option value="1">1 capitulo</option>
                  <option value="3">3 capitulos</option>
                  <option value="5">5 capitulos</option>
                  <option value="ALL">Todo pendiente</option>
                </select>
              </label>

              <NumberField
                label="MAX FUENTES/JOB"
                value={maxSources}
                min={3}
                max={12}
                onChange={setMaxSources}
              />

              <NumberField
                label="MAX CALLS TOTAL"
                value={maxCalls}
                min={1}
                max={30}
                onChange={setMaxCalls}
              />

              <NumberField
                label="MAX QUERIES/JOB"
                value={maxQueries}
                min={1}
                max={20}
                onChange={setMaxQueries}
              />

              <label className="flex items-end gap-2 rounded-lg border border-slate-800 bg-slate-950 p-2 text-[9px] text-slate-400">
                <input
                  type="checkbox"
                  checked={firstPassOnly}
                  onChange={(e)=>setFirstPassOnly(e.target.checked)}
                />
                FIRST PASS ONLY
              </label>
            </div>

            {resumeCandidate ? (
              <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
                <div className="text-[10px] font-black uppercase tracking-widest text-rose-300">
                  BUDGET_STOPPED - REANUDAR ANTES DE CONTINUAR
                </div>

                <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-5">
                  <Metric label="CAPITULO" value={resumeCandidate.chapter_number} />
                  <Metric label="STOPPED BEFORE" value={resumeCandidate.research_stopped_before || "-"} />
                  <Metric label="CALLS USADAS" value={resumeCandidate.research_calls_used || 0} />
                  <Metric label="NUEVO TECHO" value={maxCalls} />
                  <Metric
                    label="CAPACIDAD EXTRA"
                    value={Math.max(0,maxCalls-Number(resumeCandidate.research_calls_used || 0))}
                  />
                </div>

                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={()=>void resumeStopped()}
                  className="mt-3 rounded-lg bg-rose-700 px-3 py-2 text-[10px] font-black text-white disabled:opacity-30"
                >
                  {busy==="resume"
                    ? "REENCOLANDO..."
                    : `REANUDAR CAPITULO ${resumeCandidate.chapter_number}`
                  }
                </button>

                <div className="mt-2 text-[9px] leading-relaxed text-rose-200/70">
                  Este boton no llama al proveedor. Solo crea un job de reanudacion
                  reutilizando el checkpoint anterior. El consumo empieza al ejecutar el worker.
                </div>
              </div>
            ) : (
              <div className="mt-3">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  <Metric label="JOBS AUTORIZADOS" value={selectedCount} />
                  <Metric label="FUENTES TECHO" value={sourceCeiling} />
                  <Metric label="CALLS TECHO" value={callCeiling} />
                  <Metric label="QUERIES TECHO" value={queryCeiling} />
                </div>

                <button
                  type="button"
                  disabled={Boolean(busy)||selectedCount===0}
                  onClick={()=>void authorize()}
                  className="mt-3 rounded-lg bg-fuchsia-700 px-3 py-2 text-[10px] font-black text-white disabled:opacity-30"
                >
                  {busy==="queue"
                    ? "ENCOLANDO..."
                    : `AUTORIZAR BATCH (${selectedCount})`
                  }
                </button>
              </div>
            )}
          </div>

          <div className="max-h-80 overflow-auto rounded-xl border border-slate-800 bg-slate-950">
            {rows.map((row:any)=>(
              <div
                key={`${row.chapter_number}-${row.content_hash}`}
                className="grid grid-cols-[44px_1fr_110px] gap-2 border-b border-slate-900 p-3 text-[9px]"
              >
                <div className="font-black text-cyan-300">
                  {row.chapter_number}
                </div>

                <div>
                  <div className="font-black text-slate-200">
                    {row.title}
                  </div>
                  <div className="mt-1 text-slate-600">
                    {row.words} palabras - {row.factual_hint_count} senales factuales
                  </div>

                  {row.research_status==="BUDGET_STOPPED" ? (
                    <div className="mt-1 text-rose-300">
                      {row.research_calls_used || 0}/{row.research_max_calls || "?"} calls -
                      detenido antes de {row.research_stopped_before || "?"}
                    </div>
                  ) : null}
                </div>

                <div
                  className={
                    row.research_status==="RESEARCH_READY"
                      ? "font-black text-emerald-300"
                      : row.research_status==="RESEARCH_ACTIVE"
                        ? "font-black text-cyan-300"
                        : row.research_status==="BUDGET_STOPPED"
                          ? "font-black text-rose-300"
                          : "font-black text-amber-300"
                  }
                >
                  {row.research_status}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[10px] text-slate-500">
          Aun no existe plan. Preparar plan es 0$ y no usa LLM.
        </div>
      )}

      {authorization ? (
        <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3 text-[9px] text-cyan-300">
          ULTIMA AUTORIZACION: {String(authorization?.kind || "-")} -
          version {String(authorization?.version || "-")}.
        </div>
      ) : null}

      {notice ? (
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 text-[10px] text-emerald-300">
          {notice}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-[10px] text-red-200">
          {error}
        </div>
      ) : null}
    </div>
  );
};

const Metric:React.FC<{label:string;value:React.ReactNode}>=({label,value})=>(
  <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
    <div className="text-[8px] font-black uppercase tracking-widest text-slate-600">
      {label}
    </div>
    <div className="mt-1 text-[11px] font-black text-slate-200">
      {value}
    </div>
  </div>
);

const NumberField:React.FC<{
  label:string;
  value:number;
  min:number;
  max:number;
  onChange:(value:number)=>void;
}>=({label,value,min,max,onChange})=>(
  <label className="text-[9px] text-slate-400">
    {label}
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      onChange={(e)=>onChange(
        Math.max(min,Math.min(max,Number(e.target.value)||min))
      )}
      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-slate-200"
    />
  </label>
);

export default LegacyManuscriptBootstrap12B3;