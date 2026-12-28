// Portada, imágenes y maquetación, en menús desplegables. Trabaja sobre el
// libro abierto o, si no hay ninguno, sobre el borrador del libro nuevo.

import React, { lazy, Suspense, useEffect, useState } from "react";
import { getDesign, getImages, saveDesign, saveImages } from "../src/data/designRepo";
import { DEFAULT_LAYOUT, PAGE_SIZES, type BookDesign as Design, type DraftDesign } from "../src/lib/bookDesign";
import { TEMPLATES } from "../src/lib/layoutTemplates";
import SideMenu from "./SideMenu";

const BookDesignDialogs = lazy(() => import("./BookDesignDialogs"));
export type DesignDialog = "create" | "upload" | "images" | "layout";
export type SectionOption = { value: string; label: string };

const option = "w-full rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50";

type Props = {
  projectId: string | null;
  title: string;
  sections: SectionOption[];
  draft: DraftDesign;
  onDraft: (patch: Partial<DraftDesign>) => void;
  /** Avisa de que cambiaron las imágenes guardadas del libro. */
  onImagesSaved?: () => void;
  /** Prefijo para recordar los menús abiertos por separado en cada sitio. */
  menuId: string;
  className?: string;
};

const BookDesign: React.FC<Props> = ({ projectId, title, sections, draft, onDraft, onImagesSaved, menuId, className = "space-y-2" }) => {
  const [loaded, setLoaded] = useState<{ id: string; design: Design } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<DesignDialog | null>(null);
  const [attempt, setAttempt] = useState(0);
  const design = !projectId ? draft : loaded?.id === projectId ? loaded.design : null;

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

  const saveCoverOrLayout = async (patch: Partial<Design>) => {
    if (!projectId) onDraft(patch);
    else {
      await saveDesign(projectId, patch);
      setLoaded((prev) => (prev?.id === projectId ? { id: projectId, design: { ...prev.design, ...patch } } : prev));
    }
    setOpen(null);
  };

  const button = (kind: DesignDialog, text: string) => (
    <button type="button" disabled={!design} onClick={() => setOpen(kind)} className={option}>{text}</button>
  );

  return (
    <div className={className}>
      <SideMenu id={`${menuId}:cover`} title="Portada" note={design?.cover ? "Lista" : undefined}>
        <div className="flex items-start gap-3">
          {design?.cover && <img src={design.cover} alt="Portada actual" className="w-14 shrink-0 rounded border border-slate-700" />}
          <div className="min-w-0 flex-1 space-y-2">
            {button("create", "Crear portada")}
            {button("upload", "Subir portada")}
          </div>
        </div>
      </SideMenu>
      <SideMenu id={`${menuId}:images`} title="Imágenes" note={!projectId && draft.images.length ? String(draft.images.length) : undefined}>
        {button("images", "Elegir imágenes")}
      </SideMenu>
      <SideMenu id={`${menuId}:layout`} title="Maquetación" note={design && design.layout !== DEFAULT_LAYOUT ? TEMPLATES.find((t) => t.id === design.layout.template)?.name ?? PAGE_SIZES[design.layout.pageSize].label.split(" (")[0] : undefined}>
        {button("layout", "Plantillas y ajustes")}
      </SideMenu>
      {failed && (
        <p role="alert" className="px-2 text-xs text-red-300">
          {failed} <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
        </p>
      )}
      {open && design && (
        <Suspense fallback={null}>
          <BookDesignDialogs
            kind={open}
            title={title}
            design={design}
            sections={sections}
            loadImages={() => (projectId ? getImages(projectId) : Promise.resolve(draft.images))}
            onClose={() => setOpen(null)}
            onSave={saveCoverOrLayout}
            onSaveImages={async (before, after) => {
              if (projectId) {
                await saveImages(projectId, before, after);
                onImagesSaved?.();
              } else onDraft({ images: after });
              setOpen(null);
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

export default BookDesign;
