import type { ErrorLike } from "../src/lib/error-like.js";
import React, { useMemo, useState } from "react";
import { getProvenanceSnapshot, runProvenanceAuditNow } from "../src/lib/provenance-bibliography/client";
import type { Project } from "../types";

type Props = { project: Project; research: unknown };
type Row = Record<string, any>;

const AGENTS = [
  "CLAIM_EXTRACTOR",
  "SOURCE_MATCHER",
  "PASSAGE_LOCATOR",
  "SOURCE_AUTHORITY_RANKER",
  "CITATION_BUILDER",
  "BIBLIOGRAPHY_FORMATTER",
  "ORPHAN_CLAIM_HUNTER",
  "CITATION_INTEGRITY_AUDITOR",
  "DUPLICATE_CONFLICT_ANALYST",
  "PROVENANCE_LEDGER",
] as const;

const SOURCE_KEYS = new Set(["sources","research_sources","source_list","sourcelist"]);
const EVIDENCE_KEYS = new Set(["evidence","evidences","research_evidence","research_evidences"]);
const CLAIM_KEYS = new Set(["claims","research_claims","verified_claims"]);

function s(row: Row | null | undefined, keys: string[]): string {
  if (!row) return "";
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}
function id(row: Row): string {
  return s(row,["id","source_id","sourceId","evidence_id","evidenceId","claim_id","claimId","url","doi","title"]);
}
function collect(root: unknown, accepted: Set<string>): Row[] {
  const out: Row[] = [], seen = new Set<object>();
  const walk = (value: unknown, depth=0) => {
    if (depth > 10 || !value || typeof value !== "object" || seen.has(value as object)) return;
    seen.add(value as object);
    if (Array.isArray(value)) { value.forEach((x) => walk(x, depth+1)); return; }
    for (const [key, child] of Object.entries(value as Row)) {
      const k = key.toLowerCase().replace(/[-\s]/g,"_");
      if (accepted.has(k) && Array.isArray(child)) {
        out.push(...child.filter((x) => x && typeof x === "object") as Row[]);
      }
      walk(child, depth+1);
    }
  };
  walk(root);
  return out;
}
function uniq(rows: Row[]): Row[] {
  const map = new Map<string,Row>();
  rows.forEach((row,i) => { const k=id(row)||`row-${i}`; if(!map.has(k)) map.set(k,row); });
  return [...map.values()];
}
function ids(row: Row, keys: string[]): string[] {
  const out = new Set<string>();
  for (const key of keys) {
    const v = row[key];
    if (Array.isArray(v)) for (const item of v) {
      if (typeof item === "string" || typeof item === "number") out.add(String(item));
      else if (item && typeof item === "object") { const x=id(item as Row); if(x) out.add(x); }
    }
    else if (typeof v === "string" || typeof v === "number") out.add(String(v));
  }
  return [...out];
}
function sourceTitle(r:Row){ return s(r,["title","name","document_title","documentTitle","page_title"]); }
function sourceUrl(r:Row){ return s(r,["url","source_url","sourceUrl","canonical_url","canonicalUrl"]); }
function sourceAuthor(r:Row){ return s(r,["author","authors","organization","publisher","domain"]); }
function sourceYear(r:Row){ const x=s(r,["year","publication_year","publicationYear","published_at","publishedAt","date"]); return x.match(/\b(19|20)\d{2}\b/)?.[0]||""; }
function sourceClass(r:Row){ return s(r,["source_class","sourceClass","class","authority_class","authorityClass"])||"SIN CLASIFICAR"; }
function excerpt(r:Row){ return s(r,["excerpt","groundingExcerpt","grounding_excerpt","quote","text","content","passage"]); }
function locator(r:Row){ const p=s(r,["page","page_number","pageNumber"]); const sec=s(r,["section","heading","locator","source_locator"]); return p&&sec?`p. ${p} · ${sec}`:p?`p. ${p}`:sec; }
function claimText(r:Row){ return s(r,["claim_text","claim","statement","text","content"]); }
function classify(r:Row) {
  const t=s(r,["claim_type","claimType","type","category"]).toUpperCase();
  if (t.includes("AUTHOR")||t.includes("OPINION")||t.includes("ANALYSIS")) return "AUTHORIAL";
  if (t.includes("COMMON")||t.includes("GENERAL")) return "COMMON_KNOWLEDGE";
  return "VERIFIABLE";
}
function bibliography(r:Row){
  const parts=[sourceAuthor(r), sourceYear(r)?`(${sourceYear(r)})`:"", sourceTitle(r), s(r,["doi"])?`DOI: ${s(r,["doi"])}`:"", !s(r,["doi"])&&s(r,["isbn"])?`ISBN: ${s(r,["isbn"])}`:"", sourceUrl(r)].filter(Boolean);
  return parts.join(". ").replace(/\.\s+\./g,".").trim();
}

const ProvenanceBibliography12B: React.FC<Props> = ({ project, research }) => {
  const [selectedId,setSelectedId]=useState("");
  const [showBib,setShowBib]=useState(false);
  // PBI_PHASE2_SERVER_AUDIT
  const [serverSnapshot,setServerSnapshot]=useState<any>(null);
  const [serverBusy,setServerBusy]=useState(false);
  const [serverError,setServerError]=useState<string|null>(null);

  const refreshServer = async () => {
    setServerError(null);
    try {
      setServerSnapshot(await getProvenanceSnapshot(project.id));
    } catch (error_: unknown) {
      const error = error_ as ErrorLike;
      setServerError(String(error?.message || error));
    }
  };

  const auditServer = async () => {
    setServerBusy(true);
    setServerError(null);
    try {
      setServerSnapshot(await runProvenanceAuditNow(project.id, null));
    } catch (error_: unknown) {
      const error = error_ as ErrorLike;
      setServerError(String(error?.message || error));
    } finally {
      setServerBusy(false);
    }
  };


  const m=useMemo(()=>{
    const roots=[research,(project as { state?: unknown })?.state,project];
    const sources=uniq(roots.flatMap((x)=>collect(x,SOURCE_KEYS)));
    const evidence=uniq(roots.flatMap((x)=>collect(x,EVIDENCE_KEYS)));
    const claims=uniq(roots.flatMap((x)=>collect(x,CLAIM_KEYS)));

    const sourceMap=new Map<string,Row>();
    sources.forEach((r)=>[id(r),s(r,["source_id","sourceId"]),sourceUrl(r)].filter(Boolean).forEach((k)=>sourceMap.set(k,r)));
    const evidenceMap=new Map<string,Row>();
    evidence.forEach((r)=>[id(r),s(r,["evidence_id","evidenceId"])].filter(Boolean).forEach((k)=>evidenceMap.set(k,r)));

    const claimRows=claims.map((claim,index)=>{
      const eids=ids(claim,["evidence_ids","evidenceIds","evidence_id","evidenceId","supporting_evidence_ids","supportingEvidenceIds"]);
      const direct=ids(claim,["source_ids","sourceIds","source_id","sourceId"]);
      const ev=eids.map((x)=>evidenceMap.get(x)).filter(Boolean) as Row[];
      const sids=new Set(direct);
      ev.forEach((x)=>{ const sid=s(x,["source_id","sourceId","source","source_uuid"]); if(sid)sids.add(sid); });
      const src=[...sids].map((x)=>sourceMap.get(x)).filter(Boolean) as Row[];
      const kind=classify(claim);
      return { id:id(claim)||`claim-${index+1}`, text:claimText(claim)||`Claim ${index+1}`, kind, verified:kind!=="VERIFIABLE"||(ev.length>0&&src.length>0), evidence:ev, sources:src };
    });

    const verifiable=claimRows.filter((x)=>x.kind==="VERIFIABLE");
    const verified=verifiable.filter((x)=>x.verified);
    const unsupported=verifiable.filter((x)=>!x.verified);
    const authorial=claimRows.filter((x)=>x.kind==="AUTHORIAL");
    const common=claimRows.filter((x)=>x.kind==="COMMON_KNOWLEDGE");
    const usedIds=new Set<string>();
    claimRows.forEach((x)=>x.sources.forEach((r)=>{const k=id(r)||sourceUrl(r)||sourceTitle(r);if(k)usedIds.add(k)}));
    const usedSources=sources.filter((r)=>usedIds.has(id(r)||sourceUrl(r)||sourceTitle(r)));
    const invalid=usedSources.filter((r)=>!sourceTitle(r)||!(sourceUrl(r)||s(r,["doi","isbn"])));
    const bib=usedSources.map(bibliography).filter(Boolean).sort((a,b)=>a.localeCompare(b));
    const coverage=verifiable.length?Math.round((verified.length/verifiable.length)*1000)/10:0;
    return {claimRows,verifiable,verified,unsupported,authorial,common,usedSources,invalid,bib,coverage,gate:verifiable.length>0&&unsupported.length===0&&invalid.length===0};
  },[project,research]);

  const selected=m.claimRows.find((x)=>x.id===selectedId)||m.claimRows[0]||null;

  const copyBib=async()=>{ if(!m.bib.length)return; try{await navigator.clipboard.writeText(m.bib.join("\n\n"));}catch{} };

  return <div className="space-y-4" data-genelibros-family="PROVENANCE_BIBLIOGRAPHY_12B">
    {/* PBI_PHASE2_SERVER_AUDIT */}
    <div className="rounded-xl border border-fuchsia-500/20 bg-fuchsia-500/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-black uppercase tracking-widest text-fuchsia-300">Phase 2 · Persistencia + Gate</div>
          <div className="mt-1 text-[10px] text-slate-400">Auditoría determinista del libro completo contra Research 11D. Persiste Claim Ledger, vínculos, APA7 y gate.</div>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={serverBusy} onClick={()=>void auditServer()} className="rounded-lg bg-fuchsia-700 px-3 py-2 text-[10px] font-black text-white disabled:opacity-30">{serverBusy?"AUDITANDO...":"AUDITAR LIBRO"}</button>
          <button type="button" disabled={serverBusy} onClick={()=>void refreshServer()} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[10px] font-black text-slate-300">REFRESCAR</button>
        </div>
      </div>
      {serverSnapshot?.audit ? <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5">
        <div className="rounded-lg bg-slate-950 p-2"><div className="text-[9px] text-slate-500">VERIFIED</div><b>{serverSnapshot.audit.verified_claims}</b></div>
        <div className="rounded-lg bg-slate-950 p-2"><div className="text-[9px] text-slate-500">UNSUPPORTED</div><b>{serverSnapshot.audit.unsupported_claims}</b></div>
        <div className="rounded-lg bg-slate-950 p-2"><div className="text-[9px] text-slate-500">CRITICAL</div><b>{serverSnapshot.audit.critical_unsupported}</b></div>
        <div className="rounded-lg bg-slate-950 p-2"><div className="text-[9px] text-slate-500">COVERAGE</div><b>{serverSnapshot.audit.coverage_percent}%</b></div>
        <div className={"rounded-lg p-2 "+(serverSnapshot.audit.gate_passed?"bg-emerald-500/10 text-emerald-300":"bg-amber-500/10 text-amber-300")}><div className="text-[9px]">PUBLISHING GATE</div><b>{serverSnapshot.audit.gate_passed?"PASS":"BLOCKED"}</b></div>
      </div> : null}
      {serverError ? <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[10px] text-rose-200">{serverError}</div> : null}
    </div>
    <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-black uppercase tracking-[0.24em] text-cyan-300">Familia 7 · PBI 12B</div>
          <div className="mt-1 text-lg font-black text-slate-100">Provenance & Bibliography Intelligence</div>
          <div className="mt-1 text-xs text-slate-400">Traza claims hasta Evidence + Source de Research 11D. No inventa referencias.</div>
        </div>
        <div className={"rounded-lg border px-3 py-2 text-[10px] font-black "+(m.gate?"border-emerald-500/30 bg-emerald-500/10 text-emerald-200":"border-amber-500/30 bg-amber-500/10 text-amber-200")}>
          {m.gate?"BIBLIOGRAPHY VERIFIED ✓":"PROVENANCE GATE · WAIT"}
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
        {[["Claims",m.claimRows.length],["Verificables",m.verifiable.length],["Verificados",m.verified.length],["Sin respaldo",m.unsupported.length],["Autorales",m.authorial.length],["Común",m.common.length],["Fuentes",m.usedSources.length],["Cobertura",`${m.coverage}%`]].map(([label,value])=>
          <div key={String(label)} className="rounded-lg border border-slate-800 bg-slate-950/70 p-2">
            <div className="text-[9px] uppercase text-slate-500">{label}</div><div className="mt-1 text-sm font-black text-slate-100">{value}</div>
          </div>)}
      </div>
    </div>

    <div className="flex flex-wrap gap-1.5">
      {AGENTS.map((a)=><span key={a} className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[9px] font-bold text-slate-400">{a}</span>)}
    </div>

    {m.claimRows.length===0 ?
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-400">No hay claims disponibles. Ejecuta Research 11D; PBI 12B reutilizará únicamente sus fuentes/evidencias.</div> :
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="mb-3 text-[10px] font-black uppercase text-slate-400">Claim Ledger</div>
          <div className="max-h-80 space-y-2 overflow-auto">
            {m.claimRows.map((row,index)=><button key={row.id} type="button" onClick={()=>setSelectedId(row.id)} className={"w-full rounded-lg border p-3 text-left "+(selected?.id===row.id?"border-cyan-500/40 bg-cyan-500/10":"border-slate-800 bg-slate-900/60")}>
              <div className="flex justify-between gap-2"><span className="text-[10px] font-black text-slate-300">CLAIM-{String(index+1).padStart(4,"0")}</span><span className={"text-[9px] font-black "+(row.verified?"text-emerald-300":"text-amber-300")}>{row.verified?"VERIFIED":row.kind==="VERIFIABLE"?"UNSOURCED":row.kind}</span></div>
              <div className="mt-1 line-clamp-3 text-xs text-slate-300">{row.text}</div>
            </button>)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="text-[10px] font-black uppercase text-slate-400">Ver procedencia</div>
          {selected?.evidence.length ? selected.evidence.map((ev,index)=>{
            const sid=s(ev,["source_id","sourceId","source","source_uuid"]);
            const src=selected.sources.find((x)=>[id(x),s(x,["source_id","sourceId"]),sourceUrl(x)].filter(Boolean).includes(sid))||selected.sources[index]||null;
            return <div key={id(ev)||index} className="mt-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs">
              <div className="flex justify-between gap-2"><b className="text-slate-200">{src?sourceTitle(src)||"Fuente registrada":"Evidencia registrada"}</b><span className="text-[9px] font-black text-cyan-300">{src?sourceClass(src):"EVIDENCE"}</span></div>
              {src&&sourceAuthor(src)?<div className="mt-1 text-slate-400">{sourceAuthor(src)}</div>:null}
              {locator(ev)?<div className="mt-1 text-slate-500">{locator(ev)}</div>:null}
              {excerpt(ev)?<div className="mt-2 rounded-md bg-slate-950 p-2 text-slate-300">{excerpt(ev)}</div>:null}
              {src&&sourceUrl(src)?<a className="mt-2 block break-all text-[10px] text-cyan-300 hover:underline" href={sourceUrl(src)} target="_blank" rel="noreferrer">{sourceUrl(src)}</a>:null}
            </div>
          }) : <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200">PBI 12B no inventará una fuente: este claim no tiene evidence_id/source_id trazable.</div>}
        </div>
      </div>
    }

    <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><div className="text-[10px] font-black uppercase text-slate-400">Bibliografía trazable</div><div className="mt-1 text-[10px] text-slate-500">Solo fuentes vinculadas a claims/evidencias.</div></div>
        <div className="flex gap-2">
          <button type="button" onClick={()=>setShowBib((v)=>!v)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[10px] font-black text-slate-300">{showBib?"OCULTAR APA":"VER APA"}</button>
          <button type="button" disabled={!m.bib.length} onClick={()=>void copyBib()} className="rounded-lg bg-cyan-700 px-3 py-2 text-[10px] font-black text-white disabled:opacity-30">COPIAR BIBLIOGRAFÍA</button>
        </div>
      </div>
      {showBib?<div className="mt-3 max-h-80 space-y-2 overflow-auto">{m.bib.length?m.bib.map((entry,index)=><div key={`${entry}-${index}`} className="rounded-md border border-slate-800 bg-slate-900/60 p-2 text-[11px] text-slate-300">{entry}</div>):<div className="text-xs text-slate-500">No hay fuentes trazables suficientes.</div>}</div>:null}
    </div>

    <div className={"rounded-xl border p-3 text-[10px] "+(m.gate?"border-emerald-500/30 bg-emerald-500/10 text-emerald-200":"border-slate-800 bg-slate-950 text-slate-500")}>
      <b>PROVENANCE GATE: </b>{m.gate?"PASS · claims verificables con evidencia y fuentes trazables.":`WAIT · ${m.unsupported.length} claims sin respaldo y ${m.invalid.length} fuentes incompletas.`}
    </div>
  </div>;
};

export default ProvenanceBibliography12B;
