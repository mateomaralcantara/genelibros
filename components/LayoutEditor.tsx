// Maquetación: plantillas profesionales y todos los ajustes en una ventana.

import React, { useState } from "react";
import {
  ALIGNS, CHAPTER_DROPS, CHAPTER_LABELS, CHAPTER_SIZES, CHAPTER_STARTS, CHAPTER_STYLES, fmt, fontInfo, FONTS, HEADERS, LIMITS, NUMBER_FORMATS, NUMBER_FROM, NUMBER_POSITIONS, PAGE_SIZES, PARAGRAPHS, SCENE_BREAKS, TEXT_MAX, TOC_DEPTHS, TOC_STYLES,
  TOC_TITLES, type BookLayout, type FontKey,
} from "../src/lib/bookDesign";
import { applyTemplate, TEMPLATES } from "../src/lib/layoutTemplates";
import LayoutPreview, { VIEWS, type View } from "./LayoutPreview";

const label = "block text-xs font-bold text-slate-300";
const field = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal text-slate-100";
const TABS = { templates: "Plantillas", page: "Página", text: "Letra y texto", chapters: "Capítulos", numbers: "Numeración", toc: "Índice", data: "Datos del libro" } as const;
type Tab = keyof typeof TABS;
/** Página de muestra que mejor enseña cada pestaña. */
const TAB_VIEW: Partial<Record<Tab, View>> = { page: "page", text: "page", chapters: "chapter", numbers: "page", toc: "toc" };
const SIZES = { all: "Todos los tamaños", "5.5x8.5": "5,5 × 8,5 pulgadas", "6x9": "6 × 9 pulgadas", other: "Otros tamaños" } as const;
type SizeFilter = keyof typeof SIZES;

const pick = <T extends object>(options: T) => Object.fromEntries(Object.entries(options).map(([k, v]) => [k, typeof v === "string" ? v : (v as { label: string }).label])) as Record<string, string>;
type Keys<T> = { [K in keyof BookLayout]: BookLayout[K] extends T ? K : never }[keyof BookLayout];

const LayoutEditor: React.FC<{ large?: boolean; title: string; initial: BookLayout; busy: boolean; onSave: (layout: BookLayout) => Promise<void> }> = ({ large = false, title, initial, busy, onSave }) => {
  const [l, setL] = useState(initial);
  const [tab, setTab] = useState<Tab>("templates");
  const [view, setView] = useState<View>("chapter");
  const [size, setSize] = useState<SizeFilter>("all");
  const set = (patch: Partial<BookLayout>) => setL((prev) => ({ ...prev, ...patch }));
  const template = TEMPLATES.find((t) => t.id === l.template);
  const changed = template && JSON.stringify(applyTemplate(l, template)) !== JSON.stringify(l);
  const shown = TEMPLATES.filter((t) => size === "all" || (size === "other" ? !(t.layout.pageSize in SIZES) : t.layout.pageSize === size));
  const page = PAGE_SIZES[l.pageSize];
  // Agrandada, la página entera cabe en el alto de la ventana.
  const previewWidth = large && window.innerWidth >= 1024 ? Math.max(270, Math.min(420, Math.round((window.innerHeight * 0.68 * page.width) / page.height))) : 270;
  const box = [page.width / 72 - l.marginInside - l.marginOutside, page.height / 72 - l.marginTop - l.marginBottom];

  const open = (next: Tab) => {
    setTab(next);
    const v = TAB_VIEW[next];
    if (v) setView(v);
  };
  const onTabKey = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const keys = Object.keys(TABS) as Tab[];
    const next = keys[(keys.indexOf(tab) + step + keys.length) % keys.length];
    open(next);
    document.getElementById(`maq-tab-${next}`)?.focus();
  };

  const select = (key: Keys<string>, name: string, options: object) => (
    <label className={label}>
      {name}
      <select className={field} value={l[key] as string} onChange={(e) => set({ [key]: e.target.value } as Partial<BookLayout>)}>
        {Object.entries(pick(options)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  );
  const number = (key: keyof typeof LIMITS, name: string, unit: string) => {
    const { min, max } = LIMITS[key];
    return (
      <label className={label}>
        {name}{unit && ` (${unit})`}
        <input
          key={`${key}:${l.template}`}
          type="number"
          className={field}
          min={min}
          max={max}
          step="any"
          defaultValue={l[key]}
          onChange={(e) => {
            const n = e.target.valueAsNumber;
            if (n >= min && n <= max) set({ [key]: n });
          }}
          onBlur={(e) => {
            const n = e.target.valueAsNumber;
            const ok = Number.isNaN(n) ? l[key] : Math.min(max, Math.max(min, n));
            e.target.value = String(ok);
            set({ [key]: ok });
          }}
        />
      </label>
    );
  };
  const check = (key: Keys<boolean>, name: string) => (
    <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={l[key]} onChange={(e) => set({ [key]: e.target.checked })} /> {name}</label>
  );
  const font = (key: "bodyFont" | "headingFont", name: string) => {
    const options = (kind: string) => (Object.keys(FONTS) as FontKey[]).filter((k) => fontInfo(k).kind === kind).map((k) => <option key={k} value={k}>{FONTS[k].label}</option>);
    return (
      <label className={label}>
        {name}
        <select className={field} value={l[key]} onChange={(e) => set({ [key]: e.target.value as FontKey })}>
          <optgroup label="Con remates">{options("serif")}</optgroup>
          <optgroup label="Sin remates">{options("sans")}</optgroup>
          {key === "headingFont" && <optgroup label="Solo para títulos">{options("display")}</optgroup>}
        </select>
      </label>
    );
  };

  const panels: Record<Tab, () => React.ReactNode> = {
    templates: () => (
      <>
        <label className={`${label} max-w-xs`}>
          Ver plantillas de
          <select className={field} value={size} onChange={(e) => setSize(e.target.value as SizeFilter)}>
            {Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <ul className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${large ? "xl:grid-cols-4 2xl:grid-cols-5" : ""}`}>
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                aria-pressed={l.template === t.id}
                onClick={() => setL((prev) => applyTemplate(prev, t))}
                className={`flex h-full w-full flex-col items-center gap-2 rounded-xl border-2 bg-slate-800 p-3 text-center hover:bg-slate-700 ${l.template === t.id ? "border-indigo-400" : "border-transparent"}`}
              >
                <span aria-hidden="true" className="pointer-events-none"><LayoutPreview layout={t.layout} view="chapter" width={104} title="" /></span>
                <span className="text-sm font-black text-white">{t.name}</span>
                <span className="text-xs text-slate-300">{t.use}</span>
                <span className="text-xs text-slate-300">{PAGE_SIZES[t.layout.pageSize].label.split(" (")[0].split("· ").pop()} · {FONTS[t.layout.bodyFont].label} {fmt(t.layout.fontSize)} pt</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    ),
    page: () => (
      <>
        {select("pageSize", "Tamaño de página", PAGE_SIZES)}
        <div className="grid grid-cols-2 gap-3">
          {number("marginTop", "Margen superior", "pulg.")}
          {number("marginBottom", "Margen inferior", "pulg.")}
          {number("marginInside", l.mirror ? "Margen interior (lomo)" : "Margen izquierdo", "pulg.")}
          {number("marginOutside", l.mirror ? "Margen exterior" : "Margen derecho", "pulg.")}
        </div>
        {check("mirror", "Páginas enfrentadas, para imprimir por las dos caras")}
        <p className="text-sm text-slate-300">Caja de texto: {fmt(box[0], 2)} × {fmt(box[1], 2)} pulg. ({fmt(box[0] * 2.54, 1)} × {fmt(box[1] * 2.54, 1)} cm)</p>
        <p className="text-xs text-slate-400">El margen interior crece con el lomo: hasta 150 páginas basta 0,375 pulg.; con 500 páginas o más conviene 0,75 o más. Confírmalo con tu imprenta.</p>
      </>
    ),
    text: () => (
      <>
        <div className="grid gap-3 sm:grid-cols-2">
          {font("bodyFont", "Letra del texto")}
          {font("headingFont", "Letra de los títulos")}
          {number("fontSize", "Tamaño de letra", "puntos")}
          {number("lineHeight", "Interlineado", "")}
        </div>
        {select("paragraphs", "Separación de párrafos", PARAGRAPHS)}
        {select("sceneBreak", "Cambio de escena", SCENE_BREAKS)}
        {check("justify", "Justificar el texto")}
        {check("hyphenate", "Dividir palabras con guion al final de la línea")}
        {check("dropCap", "Letra capital al empezar cada capítulo")}
      </>
    ),
    chapters: () => (
      <>
        {select("chapterStart", "Empezar cada capítulo", CHAPTER_STARTS)}
        {select("chapterStyle", "Estilo del título", CHAPTER_STYLES)}
        {select("chapterLabel", "Cómo se numera", CHAPTER_LABELS)}
        <div className="grid grid-cols-2 gap-3">
          {select("chapterAlign", "Alineación", ALIGNS)}
          {select("chapterSize", "Tamaño del título", CHAPTER_SIZES)}
        </div>
        {select("chapterDrop", "Altura del título", CHAPTER_DROPS)}
        {check("chapterCaps", "Títulos en mayúsculas")}
      </>
    ),
    numbers: () => (
      <>
        {select("numberPosition", "Posición del número de página", NUMBER_POSITIONS)}
        {select("numberFormat", "Estilo del número", NUMBER_FORMATS)}
        {select("numberFrom", "Desde dónde se cuenta", NUMBER_FROM)}
        {check("numberOnOpening", "Mostrar el número también donde empieza un capítulo")}
        {select("header", "Encabezado de página", HEADERS)}
        {check("headerRule", "Línea bajo el encabezado")}
        {l.header === "author-book" && !l.author.trim() && <p className="text-sm text-amber-200">Escribe el autor en «Datos del libro»; mientras tanto se usa el título.</p>}
      </>
    ),
    toc: () => (
      <>
        {select("tocStyle", "Estilo del índice", TOC_STYLES)}
        {select("tocTitle", "Título del índice", TOC_TITLES)}
        {select("tocDepth", "Qué incluye", TOC_DEPTHS)}
        <p className="text-xs text-slate-400">Los números de página se calculan solos y cada línea lleva a su capítulo.</p>
      </>
    ),
    data: () => (
      <>
        <label className={label}>Autor<input maxLength={TEXT_MAX.author} className={field} value={l.author} onChange={(e) => set({ author: e.target.value })} /></label>
        <label className={label}>Dedicatoria (opcional)<textarea rows={2} maxLength={TEXT_MAX.dedication} className={field} value={l.dedication} onChange={(e) => set({ dedication: e.target.value })} /></label>
        <label className={label}>Página legal: derechos, ISBN, edición (opcional)<textarea rows={5} maxLength={TEXT_MAX.legal} className={field} value={l.legal} onChange={(e) => set({ legal: e.target.value })} /></label>
        {check("proposal", "Incluir la propuesta editorial (material interno)")}
      </>
    ),
  };

  return (
    <form
      noValidate
      className={`mt-4 grid gap-5 ${large ? "lg:grid-cols-[1fr_440px]" : "lg:grid-cols-[1fr_290px]"}`}
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(l);
      }}
    >
      <div className="min-w-0">
        <div role="tablist" aria-label="Ajustes de maquetación" className="flex flex-wrap gap-1 border-b border-slate-700 pb-2">
          {(Object.keys(TABS) as Tab[]).map((k) => (
            <button key={k} id={`maq-tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls="maq-panel" tabIndex={tab === k ? 0 : -1} data-autofocus={k === "templates" ? true : undefined} onKeyDown={onTabKey} onClick={() => open(k)} className={`rounded-lg px-3 py-2 text-xs font-bold ${tab === k ? "bg-indigo-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>
              {TABS[k]}
            </button>
          ))}
        </div>
        <div id="maq-panel" role="tabpanel" aria-labelledby={`maq-tab-${tab}`} tabIndex={0} className={`mt-3 space-y-3 overflow-y-auto pr-1 ${large ? "lg:h-[78vh]" : "lg:h-[62vh]"}`}>{panels[tab]()}</div>
      </div>
      <div className="space-y-3">
        <div className="flex justify-center gap-1" role="group" aria-label="Página de la vista previa">
          {(Object.keys(VIEWS) as View[]).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded px-2 py-1 text-xs font-bold ${view === v ? "bg-slate-200 text-slate-900" : "bg-slate-800 text-slate-200 hover:bg-slate-700"}`}>{VIEWS[v]}</button>
          ))}
        </div>
        <div role="img" aria-label={`Vista previa: ${VIEWS[view]}`} className="flex justify-center"><LayoutPreview layout={l} view={view} width={previewWidth} title={title || "Título del libro"} /></div>
        <p className="text-center text-xs text-slate-300">{template ? `Plantilla: ${template.name}${changed ? " (modificada)" : ""}` : "Sin plantilla"}<br />{page.label}</p>
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-white hover:bg-indigo-500 disabled:opacity-50">{busy ? "Guardando…" : "Guardar maquetación"}</button>
        <p className="text-xs text-slate-400">Se aplica al PDF y al Word. En EPUB, la letra y los márgenes los elige cada lector.</p>
      </div>
    </form>
  );
};

export default LayoutEditor;
