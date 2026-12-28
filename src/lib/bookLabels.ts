// Textos de la maquetación: títulos de capítulo, números de página y encabezados.
// Los comparten el PDF, el Word y la vista previa.

import type { ExportBook } from "../../utils/exportBook";
import { parseBlocks, plain, type Run } from "../../utils/markdownBlocks";
import { fontInfo, type BookLayout } from "./bookDesign";

export function roman(n: number): string {
  let out = "";
  for (const [value, sign] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) {
    while (n >= value) {
      out += sign;
      n -= value;
    }
  }
  return out;
}

const UNITS = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve".split(" ");
const TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
export const inWords = (n: number): string => (n < 30 ? UNITS[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ` y ${UNITS[n % 10]}` : "") : String(n));

export type Heading = { label: string; title: string };

/** Rótulo y título de una sección. Sin número (Introducción) solo hay título. */
export function chapterHeading(section: { heading: string; number?: number; ownTitle?: string }, layout: BookLayout): Heading {
  const caps = (t: string) => (layout.chapterCaps ? t.toLocaleUpperCase("es") : t);
  if (!section.number) return { label: "", title: caps(section.heading) };
  const n = section.number;
  const label = { word: `Capítulo ${n}`, words: `Capítulo ${inWords(n)}`, arabic: String(n), roman: roman(n), none: "" }[layout.chapterLabel];
  const title = section.ownTitle ?? "";
  // Un capítulo sin título propio nunca queda sin nada.
  return { label: caps(label || (title ? "" : `Capítulo ${n}`)), title: caps(title) };
}

/** El encabezado en una sola línea: índice, marcadores y estilo «en una línea». */
export function headingLine({ label, title }: Heading): string {
  if (!label || !title) return label || title;
  return /^([\d]+|[IVXLCDM]+)$/.test(label) ? `${label}. ${title}` : `${label}: ${title}`;
}

export function pageNumberText(label: string, total: string, layout: BookLayout): string {
  if (!label) return "";
  return { plain: label, dashes: `— ${label} —`, dots: `· ${label} ·`, brackets: `[ ${label} ]`, page: `Página ${label}`, total: /^\d+$/.test(label) ? `${label} de ${total}` : label }[layout.numberFormat];
}

/** Texto del encabezado según el lado (izquierda = página par). */
export function runningHeader(left: boolean, book: string, chapter: string, layout: BookLayout): string {
  switch (layout.header) {
    case "none":
      return "";
    case "book":
      return book;
    case "chapter":
      return chapter;
    case "author-book":
      return left && layout.mirror ? layout.author || book : book;
    case "book-chapter":
      return layout.mirror ? (left ? book : chapter) : [book, chapter].filter(Boolean).join(" · ");
  }
}

export const SCENE_TEXT = { stars: "* * *", dots: "•  •  •", line: "", space: "" } as const;

/** Los títulos con remates van en trazo normal; los demás, en negrita. */
export const headingBold = (layout: BookLayout): boolean => layout.headingFont === "serif" || (fontInfo(layout.headingFont).kind !== "serif" && layout.headingFont !== "cinzel");

/** Tamaño del rótulo respecto al título: enorme en «Número grande», pequeño en los demás. */
export function labelScale(label: string, layout: BookLayout): number {
  if (layout.chapterStyle === "number") return label.length <= 5 ? 2.2 : 1.3;
  return label.length <= 5 ? 0.95 : 0.6;
}

/** Separa la letra capital. Los diálogos (—) y lo que no empieza por letra no la llevan. */
export function dropCapOf(runs: Run[]): { letter: string; rest: Run[] } | null {
  const [first, ...others] = runs;
  const m = first?.text.match(/^\s*([¿¡«“"]?\p{L})(\S[\s\S]*|\s[\s\S]*)$/u);
  return m ? { letter: m[1].toLocaleUpperCase("es"), rest: [{ ...first, text: m[2] }, ...others] } : null;
}

export type TocEntry = { depth: 0 | 1; label: string; title: string; text: string; section: number; block?: number };

/** Índice moderno: «Capítulo 1» va encima del título; un número suelto, en la misma línea. */
export const tocLabelAbove = (entry: TocEntry): string => (entry.label.length > 5 ? entry.label : "");

/** Entradas del índice, en el orden en que aparecen en el libro. */
export function tocEntries(book: ExportBook, layout: BookLayout): TocEntry[] {
  if (layout.tocStyle === "none") return [];
  const out: TocEntry[] = [];
  book.sections.forEach((s, section) => {
    if (s.heading) {
      const h = chapterHeading(s, { ...layout, chapterCaps: false });
      out.push({ depth: 0, ...h, title: h.title || h.label, label: h.title ? h.label : "", text: headingLine(h), section });
    }
    if (layout.tocDepth !== "sections") return;
    parseBlocks(s.markdown).forEach((b, block) => {
      const text = b.type === "heading" && b.level <= 2 ? plain(b.runs).trim() : "";
      if (text) out.push({ depth: 1, label: "", title: text, text, section, block });
    });
  });
  return out.length > 1 ? out : [];
}
