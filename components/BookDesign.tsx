// Portada (crear o subir) y maquetación del libro activo.

import React, { lazy, Suspense, useEffect, useState } from "react";
import { getDesign } from "../src/data/designRepo";
import type { BookDesign as Design } from "../src/lib/bookDesign";

const BookDesignDialogs = lazy(() => import("./BookDesignDialogs"));
export type DesignDialog = "create" | "upload" | "layout";

const heading = "mb-2 px-2 text-[10px] font-black uppercase tracking-widest text-slate-400";
const option = "w-full rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50";

const BookDesign: React.FC<{ projectId: string | null; title: string }> = ({ projectId, title }) => {
  const [loaded, setLoaded] = useState<{ id: string; design: Design } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<DesignDialog | null>(null);
  const [attempt, setAttempt] = useState(0);
  const design = loaded && loaded.id === projectId ? loaded.design : null;

  useEffect(() => {
    setOpen(null);
    setFailed(null);
    if (!projectId) return;
    let current = true;
    getDesign(projectId)
      .then((d) => current && setLoaded({ id: projectId, design: d }))
      .catch((e) => current && setFailed(e instanceof Error ? e.message : String(e)));
    return () => {
      current = false;
    };
  }, [projectId, attempt]);

  return (
    <div className="space-y-4">
      <section aria-label="Portada">
        <h3 className={heading}>Portada</h3>
        <div className="flex items-start gap-3">
          {design?.cover && <img src={design.cover} alt="Portada actual" className="w-14 shrink-0 rounded border border-slate-700" />}
          <div className="min-w-0 flex-1 space-y-2">
            <button type="button" disabled={!design} onClick={() => setOpen("create")} className={option}>Crear portada</button>
            <button type="button" disabled={!design} onClick={() => setOpen("upload")} className={option}>Subir portada</button>
          </div>
        </div>
      </section>
      <section aria-label="Maquetación">
        <h3 className={heading}>Maquetación</h3>
        <button type="button" disabled={!design} onClick={() => setOpen("layout")} className={option}>Ajustar maquetación</button>
      </section>
      {!projectId && <p className="px-2 text-xs text-slate-400">Abre o crea un libro para usarlas.</p>}
      {failed && (
        <p role="alert" className="px-2 text-xs text-red-300">
          {failed} <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
        </p>
      )}
      {open && design && projectId && (
        <Suspense fallback={null}>
          <BookDesignDialogs
            kind={open}
            projectId={projectId}
            title={title}
            design={design}
            onClose={() => setOpen(null)}
            onSaved={(patch) => {
              setLoaded({ id: projectId, design: { ...design, ...patch } });
              setOpen(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

export default BookDesign;
