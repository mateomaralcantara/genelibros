// Portada y maquetación de un libro: opciones y valores por defecto.

export const PAGE_SIZES = {
  a4: { label: "A4 (21 × 29,7 cm)", width: 595.28, height: 841.89 },
  letter: { label: "Carta (8,5 × 11 pulg.)", width: 612, height: 792 },
  a5: { label: "A5 (14,8 × 21 cm)", width: 419.53, height: 595.28 },
  "6x9": { label: "Libro 6 × 9 pulg.", width: 432, height: 648 },
  "5.5x8.5": { label: "Libro 5,5 × 8,5 pulg.", width: 396, height: 612 },
} as const;
export const FONTS = {
  sans: { label: "Sin remates (Helvetica / Arial)", pdf: "helvetica", word: "Arial", css: "Helvetica, Arial, sans-serif" },
  serif: { label: "Con remates (Times)", pdf: "times", word: "Times New Roman", css: "'Times New Roman', Times, serif" },
} as const;
export const MARGINS = { narrow: { label: "Estrechos", ratio: 0.08 }, normal: { label: "Normales", ratio: 0.1075 }, wide: { label: "Amplios", ratio: 0.14 } } as const;
export const FONT_SIZES = [10, 11, 12, 13, 14] as const;
export const LINE_HEIGHTS = { 1.2: "Compacto", 1.4: "Normal", 1.6: "Amplio" } as const;

export type BookLayout = {
  pageSize: keyof typeof PAGE_SIZES;
  font: keyof typeof FONTS;
  fontSize: number;
  lineHeight: number;
  margins: keyof typeof MARGINS;
  justify: boolean;
  /** Incluir la propuesta editorial (material interno) en PDF y Word. */
  proposal: boolean;
};

/** Mismo aspecto que tenían las descargas antes de poder elegir. */
export const DEFAULT_LAYOUT: BookLayout = { pageSize: "a4", font: "sans", fontSize: 11, lineHeight: 1.4, margins: "normal", justify: false, proposal: true };

export type BookDesign = { cover: string | null; layout: BookLayout };

/** Lo guardado puede venir de otra versión: lo que no se reconozca vuelve al valor por defecto. */
export function normalizeLayout(raw: unknown): BookLayout {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_LAYOUT;
  const pick = <T extends object>(options: T, value: unknown, fallback: keyof T) => (typeof value === "string" && Object.hasOwn(options, value) ? (value as keyof T) : fallback);
  return {
    pageSize: pick(PAGE_SIZES, r.pageSize, d.pageSize),
    font: pick(FONTS, r.font, d.font),
    margins: pick(MARGINS, r.margins, d.margins),
    fontSize: (FONT_SIZES as readonly number[]).includes(r.fontSize as number) ? (r.fontSize as number) : d.fontSize,
    lineHeight: Object.keys(LINE_HEIGHTS).map(Number).includes(r.lineHeight as number) ? (r.lineHeight as number) : d.lineHeight,
    justify: typeof r.justify === "boolean" ? r.justify : d.justify,
    proposal: typeof r.proposal === "boolean" ? r.proposal : d.proposal,
  };
}

/** Ilustración al empezar una sección. section: "intro" o "chap-3". */
export type BookImage = { id: string; section: string; caption: string; image: string };
export const MAX_IMAGES = 20;

/** Opciones elegidas antes de crear el libro. */
export type DraftDesign = BookDesign & { images: BookImage[] };
export const EMPTY_DRAFT: DraftDesign = { cover: null, layout: DEFAULT_LAYOUT, images: [] };

export const chapterOf = (section: string): number => Number(section.match(/^chap-(\d+)$/)?.[1] ?? 0);

/** Al crear el libro, lo asignado a un capítulo que no existe pasa al último. */
export const fitImagesToChapters = (images: BookImage[], chapters: number): BookImage[] =>
  images.map((i) => (chapterOf(i.section) > chapters ? { ...i, section: chapters ? `chap-${chapters}` : "intro" } : i));
