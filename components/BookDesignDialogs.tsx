// Ventanas de portada y maquetación. Se cargan solo al abrirlas.

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FONTS, FONT_SIZES, LINE_HEIGHTS, MARGINS, MAX_IMAGES, PAGE_SIZES, type BookDesign, type BookImage, type BookLayout } from "../src/lib/bookDesign";
import { useDialog } from "../src/hooks/useDialog";
import { canvasToCover, COVER_LIMITS, drawCover, IMAGE_LIMITS, imageFileToJpeg, PALETTES, TEMPLATES, type CoverOptions } from "../utils/cover";
import type { DesignDialog, SectionOption } from "./BookDesign";

type Props = {
  kind: DesignDialog;
  title: string;
  design: BookDesign;
  onClose: () => void;
  onSave: (patch: Partial<BookDesign>) => Promise<void>;
  sections: SectionOption[];
  loadImages: () => Promise<BookImage[]>;
  onSaveImages: (before: BookImage[], after: BookImage[]) => Promise<void>;
};

const label = "block text-xs font-bold text-slate-300";
const field = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal text-slate-100";
const primary = "rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-white hover:bg-indigo-500 disabled:opacity-50";
const secondary = "rounded-xl bg-slate-800 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-slate-100 hover:bg-slate-700 disabled:opacity-50";
const TITLES = { create: "Crear portada", upload: "Subir portada", images: "Imágenes del libro", layout: "Maquetación" };

const BookDesignDialogs: React.FC<Props> = ({ kind, title, design, sections, loadImages, onClose, onSave, onSaveImages }) => {
  const ref = useDialog<HTMLDivElement>(onClose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  const body = { title, design, busy, setError, save: (make: () => Partial<BookDesign>) => run(async () => onSave(make())) };

  // Fuera del menú lateral: en el móvil su contenedor limitaría la ventana.
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="true" aria-label={TITLES[kind]} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">
      <div className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-xl font-black text-white">{TITLES[kind]}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="text-2xl leading-none text-slate-400 hover:text-white">×</button>
        </div>
        {kind === "create" && <CreateCover {...body} />}
        {kind === "upload" && <UploadCover {...body} />}
        {kind === "layout" && <Layout {...body} />}
        {kind === "images" && <Images sections={sections} load={loadImages} busy={busy} setError={setError} save={(before, after) => run(() => onSaveImages(before, after))} />}
        {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      </div>
    </div>,
    document.body
  );
};

type BodyProps = {
  title: string;
  design: BookDesign;
  busy: boolean;
  save: (make: () => Partial<BookDesign>) => Promise<void>;
  setError: (message: string | null) => void;
};

const RemoveCover: React.FC<Pick<BodyProps, "design" | "busy" | "save">> = ({ design, busy, save }) =>
  design.cover ? (
    <button type="button" disabled={busy} className={secondary} onClick={() => window.confirm("¿Quitar la portada de este libro?") && void save(() => ({ cover: null }))}>
      Quitar portada
    </button>
  ) : null;

const CreateCover: React.FC<BodyProps> = ({ title, design, busy, save }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [o, setO] = useState<CoverOptions>({ title, subtitle: "", author: "", template: "classic", palette: "night" });
  const set = (patch: Partial<CoverOptions>) => setO((prev) => ({ ...prev, ...patch }));
  useEffect(() => {
    if (canvas.current) drawCover(canvas.current, o);
  }, [o]);

  return (
    <form
      className="mt-4 grid gap-5 sm:grid-cols-[1fr_240px]"
      onSubmit={(e) => {
        e.preventDefault();
        void save(() => ({ cover: canvasToCover(canvas.current!) }));
      }}
    >
      <div className="space-y-3">
        <label className={label}>Título<input data-autofocus required maxLength={160} className={field} value={o.title} onChange={(e) => set({ title: e.target.value })} /></label>
        <label className={label}>Subtítulo (opcional)<input maxLength={200} className={field} value={o.subtitle} onChange={(e) => set({ subtitle: e.target.value })} /></label>
        <label className={label}>Autor<input maxLength={100} className={field} value={o.author} onChange={(e) => set({ author: e.target.value })} /></label>
        <label className={label}>
          Estilo
          <select className={field} value={o.template} onChange={(e) => set({ template: e.target.value as CoverOptions["template"] })}>
            {Object.entries(TEMPLATES).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
          </select>
        </label>
        <fieldset>
          <legend className={label}>Colores</legend>
          <div className="mt-1 flex flex-wrap gap-2">
            {Object.entries(PALETTES).map(([k, p]) => (
              <button
                key={k}
                type="button"
                aria-label={p.label}
                title={p.label}
                aria-pressed={o.palette === k}
                onClick={() => set({ palette: k as CoverOptions["palette"] })}
                className={`h-10 w-10 rounded-lg border-2 ${o.palette === k ? "border-white" : "border-slate-600"}`}
                style={{ background: `linear-gradient(135deg, ${p.bg} 60%, ${p.accent} 60%)` }}
              />
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2 pt-2">
          <button type="submit" disabled={busy} className={primary}>{busy ? "Guardando…" : "Guardar portada"}</button>
          <RemoveCover design={design} busy={busy} save={save} />
        </div>
      </div>
      <canvas ref={canvas} role="img" aria-label="Vista previa de la portada" className="mx-auto w-full max-w-[240px] self-start rounded shadow-xl" />
    </form>
  );
};

const UploadCover: React.FC<BodyProps> = ({ design, busy, save, setError }) => {
  const [picked, setPicked] = useState<{ image: string; width: number; height: number } | null>(null);
  const latest = useRef(0);
  const shown = picked?.image ?? design.cover;
  const warning =
    picked && picked.width > picked.height
      ? "La imagen es horizontal; las portadas suelen ser verticales."
      : picked && picked.width < 1000
        ? `La imagen mide ${picked.width} × ${picked.height} px y puede verse borrosa. Mejor 1600 × 2400 px.`
        : null;
  return (
    <div className="mt-4 grid gap-5 sm:grid-cols-[1fr_240px]">
      <div className="space-y-3">
        <label className={label}>
          Imagen JPG, PNG o WebP
          <input
            data-autofocus
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className={`${field} file:mr-3 file:rounded file:border-0 file:bg-slate-700 file:px-3 file:py-1 file:text-slate-100`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              const turn = ++latest.current;
              setError(null);
              setPicked(null);
              if (!file) return;
              imageFileToJpeg(file, COVER_LIMITS)
                .then((r) => turn === latest.current && setPicked(r))
                .catch((err) => turn === latest.current && setError(err instanceof Error ? err.message : String(err)));
            }}
          />
        </label>
        <p className="text-xs text-slate-400">Tamaño recomendado: 1600 × 2400 px. La imagen se usa entera, sin recortes.</p>
        {warning && <p role="status" className="text-sm text-amber-200">{warning}</p>}
        <div className="flex flex-wrap gap-2 pt-2">
          <button type="button" disabled={busy || !picked} className={primary} onClick={() => void save(() => ({ cover: picked!.image }))}>{busy ? "Guardando…" : "Guardar portada"}</button>
          <RemoveCover design={design} busy={busy} save={save} />
        </div>
      </div>
      {shown ? (
        <img src={shown} alt="Vista previa de la portada" className="mx-auto w-full max-w-[240px] self-start rounded shadow-xl" />
      ) : (
        <div className="mx-auto flex aspect-[2/3] w-full max-w-[240px] items-center justify-center rounded border border-dashed border-slate-600 text-xs text-slate-400">Sin portada</div>
      )}
    </div>
  );
};

const Images: React.FC<{
  sections: SectionOption[];
  load: () => Promise<BookImage[]>;
  busy: boolean;
  setError: (message: string | null) => void;
  save: (before: BookImage[], after: BookImage[]) => Promise<void>;
}> = ({ sections, load, busy, setError, save }) => {
  const [before, setBefore] = useState<BookImage[] | null>(null);
  const [items, setItems] = useState<BookImage[]>([]);
  const [reading, setReading] = useState(false);
  const loadRef = useRef(load);
  useEffect(() => {
    let current = true;
    loadRef.current()
      .then((list) => {
        if (!current) return;
        setBefore(list);
        setItems(list);
      })
      .catch((e) => current && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      current = false;
    };
  }, [setError]);

  const add = async (files: File[]) => {
    setError(null);
    setReading(true);
    const problems: string[] = [];
    const room = MAX_IMAGES - items.length;
    if (files.length > room) problems.push(`Caben ${MAX_IMAGES} imágenes por libro.`);
    const added: BookImage[] = [];
    for (const file of files.slice(0, room)) {
      try {
        const { image } = await imageFileToJpeg(file, IMAGE_LIMITS);
        added.push({ id: crypto.randomUUID(), section: sections[0].value, caption: "", image });
      } catch (e) {
        problems.push(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setItems((prev) => [...prev, ...added]);
    if (problems.length) setError(problems.join(" "));
    setReading(false);
  };
  const change = (id: string, patch: Partial<BookImage>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  if (!before) return <p className="mt-4 text-sm text-slate-400">Cargando…</p>;
  return (
    <div className="mt-4 space-y-4">
      <label className={label}>
        Añadir imágenes JPG, PNG o WebP
        <input
          data-autofocus
          type="file"
          multiple
          disabled={reading || items.length >= MAX_IMAGES}
          accept="image/jpeg,image/png,image/webp"
          className={`${field} file:mr-3 file:rounded file:border-0 file:bg-slate-700 file:px-3 file:py-1 file:text-slate-100`}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void add(files);
          }}
        />
      </label>
      <p className="text-xs text-slate-400">Cada imagen sale al empezar la introducción o el capítulo que elijas, en el lector y en el PDF, Word y EPUB. Usa imágenes tuyas o con permiso.</p>
      {reading && <p role="status" className="text-sm text-slate-300">Preparando imágenes…</p>}
      <ul className="space-y-3">
        {items.map((item, i) => (
          <li key={item.id} className="flex flex-wrap items-start gap-3 rounded-xl border border-slate-700 p-3 sm:flex-nowrap">
            <img src={item.image} alt={item.caption || `Imagen ${i + 1}`} className="h-24 w-24 shrink-0 rounded bg-slate-950 object-contain" />
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
              <label className={label}>
                Dónde va
                <select className={field} value={item.section} onChange={(e) => change(item.id, { section: e.target.value })}>
                  {!sections.some((s) => s.value === item.section) && <option value={item.section}>Capítulo que ya no existe</option>}
                  {sections.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              <label className={label}>Pie de foto (opcional)<input maxLength={300} className={field} value={item.caption} onChange={(e) => change(item.id, { caption: e.target.value })} /></label>
            </div>
            <button type="button" aria-label={`Quitar imagen ${i + 1}`} className={secondary} onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}>Quitar</button>
          </li>
        ))}
      </ul>
      <button type="button" disabled={busy || reading} className={primary} onClick={() => void save(before, items)}>{busy ? "Guardando…" : "Guardar imágenes"}</button>
    </div>
  );
};

const SAMPLE = "Había en aquella casa un silencio antiguo, de los que se heredan con los muebles. Nadie lo nombraba, pero todos caminaban a su alrededor con cuidado, como si pudiera romperse.";

const Layout: React.FC<BodyProps> = ({ design, busy, save }) => {
  const [l, setL] = useState<BookLayout>(design.layout);
  const set = (patch: Partial<BookLayout>) => setL((prev) => ({ ...prev, ...patch }));
  const page = PAGE_SIZES[l.pageSize];
  const zoom = 240 / page.width;
  const select = <K extends "pageSize" | "font" | "margins">(key: K, name: string, options: Record<string, { label: string }>) => (
    <label className={label}>
      {name}
      <select className={field} value={l[key]} onChange={(e) => set({ [key]: e.target.value } as Partial<BookLayout>)}>
        {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
      </select>
    </label>
  );
  return (
    <form
      className="mt-4 grid gap-5 sm:grid-cols-[1fr_240px]"
      onSubmit={(e) => {
        e.preventDefault();
        void save(() => ({ layout: l }));
      }}
    >
      <div className="space-y-3">
        {select("pageSize", "Tamaño de página", PAGE_SIZES)}
        {select("font", "Letra", FONTS)}
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>
            Tamaño de letra
            <select className={field} value={l.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })}>
              {FONT_SIZES.map((n) => <option key={n} value={n}>{n} pt</option>)}
            </select>
          </label>
          <label className={label}>
            Interlineado
            <select className={field} value={l.lineHeight} onChange={(e) => set({ lineHeight: Number(e.target.value) })}>
              {Object.entries(LINE_HEIGHTS).map(([n, name]) => <option key={n} value={n}>{name}</option>)}
            </select>
          </label>
        </div>
        {select("margins", "Márgenes", MARGINS)}
        <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={l.justify} onChange={(e) => set({ justify: e.target.checked })} /> Justificar el texto</label>
        <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={l.proposal} onChange={(e) => set({ proposal: e.target.checked })} /> Incluir la propuesta editorial</label>
        <p className="text-xs text-slate-400">Se aplica al PDF y al Word. En EPUB, la letra y los márgenes los elige cada lector.</p>
        <button type="submit" disabled={busy} className={primary}>{busy ? "Guardando…" : "Guardar maquetación"}</button>
      </div>
      <div
        role="img"
        aria-label="Vista previa de una página"
        className="mx-auto w-[240px] self-start overflow-hidden bg-white text-black shadow-xl"
        style={{
          height: page.height * zoom,
          padding: page.width * MARGINS[l.margins].ratio * zoom,
          fontFamily: FONTS[l.font].css,
          fontSize: l.fontSize * zoom,
          lineHeight: l.lineHeight,
          textAlign: l.justify ? "justify" : "left",
        }}
      >
        <div style={{ fontSize: "1.64em", fontWeight: 700, marginBottom: "0.8em" }}>Capítulo 1</div>
        {Array.from({ length: 16 }, (_, i) => <p key={i} style={{ marginBottom: "0.7em" }}>{SAMPLE}</p>)}
      </div>
    </form>
  );
};

export default BookDesignDialogs;
