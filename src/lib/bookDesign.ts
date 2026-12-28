// Portada, imágenes y maquetación de un libro: opciones y valores por defecto.
// Medidas de página y márgenes en pulgadas, como las piden las imprentas.

const inch = (width: number, height: number, name = "") => ({
  label: `${name}${fmt(width)} × ${fmt(height)} pulg. (${fmt(width * 2.54, 1)} × ${fmt(height * 2.54, 1)} cm)`,
  width: width * 72,
  height: height * 72,
});
export function fmt(n: number, digits = 3): string {
  return String(Number(n.toFixed(digits))).replace(".", ",");
}

export const PAGE_SIZES = {
  "5x8": inch(5, 8, "Bolsillo · "),
  "5.25x8": inch(5.25, 8),
  "5.5x8.5": inch(5.5, 8.5, "Novela · "),
  "6x9": inch(6, 9, "Estándar · "),
  "6.14x9.21": inch(6.14, 9.21, "Ensayo · "),
  "6.69x9.61": inch(6.69, 9.61),
  "7x10": inch(7, 10, "Manual · "),
  "8x10": inch(8, 10, "Ilustrado · "),
  a5: { label: "A5 (14,8 × 21 cm)", width: 419.53, height: 595.28 },
  letter: { label: "Carta (8,5 × 11 pulg.)", width: 612, height: 792 },
  a4: { label: "A4 (21 × 29,7 cm)", width: 595.28, height: 841.89 },
} as const;

type FontInfo = { label: string; word: string; css: string; kind: "serif" | "sans" | "display"; pdf?: "times" | "helvetica"; folder?: string };
const serif = (label: string, folder: string): FontInfo => ({ label, word: label, css: `"Libro ${label}", Georgia, serif`, kind: "serif", folder });
const sans = (label: string, folder: string): FontInfo => ({ label, word: label, css: `"Libro ${label}", Helvetica, Arial, sans-serif`, kind: "sans", folder });
export const FONTS = {
  garamond: serif("EB Garamond", "eb-garamond"),
  crimson: serif("Crimson Pro", "crimson-pro"),
  baskerville: serif("Libre Baskerville", "libre-baskerville"),
  lora: serif("Lora", "lora"),
  sourceserif: serif("Source Serif 4", "source-serif-4"),
  cormorant: serif("Cormorant Garamond", "cormorant-garamond"),
  playfair: serif("Playfair Display", "playfair-display"),
  serif: { label: "Times", word: "Times New Roman", css: "'Times New Roman', Times, serif", kind: "serif", pdf: "times" },
  sourcesans: sans("Source Sans 3", "source-sans-3"),
  lato: sans("Lato", "lato"),
  nunito: sans("Nunito", "nunito"),
  montserrat: sans("Montserrat", "montserrat"),
  sans: { label: "Helvetica / Arial", word: "Arial", css: "Helvetica, Arial, sans-serif", kind: "sans", pdf: "helvetica" },
  // Sin cursiva: solo para títulos.
  cinzel: { ...serif("Cinzel", "cinzel"), kind: "display" },
  oswald: { ...sans("Oswald", "oswald"), kind: "display" },
} satisfies Record<string, FontInfo>;
export type FontKey = keyof typeof FONTS;
export const fontInfo = (key: FontKey): FontInfo => FONTS[key];

/* Cada opción es { valor: texto en pantalla }. */
export const PARAGRAPHS = { indent: "Sangría en la primera línea", space: "Espacio entre párrafos" } as const;
export const SCENE_BREAKS = { stars: "Asteriscos  * * *", dots: "Puntos  • • •", line: "Línea fina", space: "Espacio en blanco" } as const;
export const CHAPTER_STARTS = { page: "En la página siguiente", right: "Siempre en página derecha" } as const;
export const CHAPTER_STYLES = { inline: "En una línea", stacked: "Número arriba, título abajo", number: "Número grande", ruled: "Con filete debajo", framed: "Entre dos filetes" } as const;
export const CHAPTER_LABELS = { word: "Capítulo 1", words: "Capítulo uno", arabic: "1", roman: "I", none: "Solo el título" } as const;
export const ALIGNS = { left: "Izquierda", center: "Centro", right: "Derecha" } as const;
export const CHAPTER_SIZES = { small: "Pequeño", medium: "Mediano", large: "Grande" } as const;
export const CHAPTER_SCALE = { small: 1.35, medium: 1.65, large: 2.2 } as const;
export const CHAPTER_DROPS = { none: "Arriba del todo", low: "Un poco más abajo", third: "A un tercio de la página" } as const;
export const DROP_RATIO = { none: 0, low: 0.13, third: 0.27 } as const;
export const NUMBER_POSITIONS = { "bottom-center": "Abajo, centrado", "bottom-outside": "Abajo, en el borde exterior", "top-outside": "Arriba, en el borde exterior", none: "Sin números" } as const;
export const NUMBER_FORMATS = { plain: "12", dashes: "— 12 —", dots: "· 12 ·", brackets: "[ 12 ]", page: "Página 12", total: "12 de 240" } as const;
export const NUMBER_FROM = { roman: "Romanos (i, ii, iii) al inicio y 1 en el primer texto", body: "Sin número al inicio y 1 en el primer texto", all: "Todo seguido desde la página de título" } as const;
export const HEADERS = { none: "Sin encabezado", "book-chapter": "Libro a la izquierda, capítulo a la derecha", "author-book": "Autor a la izquierda, libro a la derecha", book: "Título del libro", chapter: "Título del capítulo" } as const;
export const TOC_STYLES = { dots: "Clásico, con puntos guía", clean: "Limpio, número a la derecha", lines: "Con líneas finas", left: "Número de página a la izquierda", modern: "Moderno, capítulo destacado", centered: "Centrado", none: "Sin índice" } as const;
export const TOC_TITLES = { indice: "Índice", contenido: "Contenido", tabla: "Tabla de contenido", sumario: "Sumario" } as const;
export const TOC_DEPTHS = { chapters: "Solo capítulos", sections: "Capítulos y subtítulos" } as const;

/** Límites de los campos numéricos. */
export const LIMITS = {
  fontSize: { min: 8, max: 20 },
  lineHeight: { min: 1.1, max: 2 },
  marginTop: { min: 0.4, max: 2 },
  marginBottom: { min: 0.4, max: 2 },
  marginInside: { min: 0.375, max: 1.75 },
  marginOutside: { min: 0.25, max: 1.75 },
} as const;
const TEXT_MAX = { author: 100, dedication: 300, legal: 900 } as const;
export { TEXT_MAX };

export type BookLayout = {
  /** Plantilla de partida; null si nunca se eligió. */
  template: string | null;
  pageSize: keyof typeof PAGE_SIZES;
  marginTop: number;
  marginBottom: number;
  marginInside: number;
  marginOutside: number;
  /** Páginas enfrentadas: el margen interior alterna de lado. */
  mirror: boolean;
  bodyFont: FontKey;
  headingFont: FontKey;
  fontSize: number;
  lineHeight: number;
  justify: boolean;
  hyphenate: boolean;
  paragraphs: keyof typeof PARAGRAPHS;
  dropCap: boolean;
  sceneBreak: keyof typeof SCENE_BREAKS;
  chapterStart: keyof typeof CHAPTER_STARTS;
  chapterStyle: keyof typeof CHAPTER_STYLES;
  chapterLabel: keyof typeof CHAPTER_LABELS;
  chapterAlign: keyof typeof ALIGNS;
  chapterSize: keyof typeof CHAPTER_SIZES;
  chapterDrop: keyof typeof CHAPTER_DROPS;
  chapterCaps: boolean;
  numberPosition: keyof typeof NUMBER_POSITIONS;
  numberFormat: keyof typeof NUMBER_FORMATS;
  numberFrom: keyof typeof NUMBER_FROM;
  numberOnOpening: boolean;
  header: keyof typeof HEADERS;
  headerRule: boolean;
  tocStyle: keyof typeof TOC_STYLES;
  tocTitle: keyof typeof TOC_TITLES;
  tocDepth: keyof typeof TOC_DEPTHS;
  author: string;
  dedication: string;
  legal: string;
  /** Incluir la propuesta editorial (material interno) en PDF y Word. */
  proposal: boolean;
};

/** Mismo aspecto que tenían las descargas antes de poder elegir. */
export const DEFAULT_LAYOUT: BookLayout = {
  template: null,
  pageSize: "a4",
  marginTop: 0.889,
  marginBottom: 0.889,
  marginInside: 0.889,
  marginOutside: 0.889,
  mirror: false,
  bodyFont: "sans",
  headingFont: "sans",
  fontSize: 11,
  lineHeight: 1.4,
  justify: false,
  hyphenate: false,
  paragraphs: "space",
  dropCap: false,
  sceneBreak: "space",
  chapterStart: "page",
  chapterStyle: "inline",
  chapterLabel: "word",
  chapterAlign: "left",
  chapterSize: "medium",
  chapterDrop: "none",
  chapterCaps: false,
  numberPosition: "bottom-center",
  numberFormat: "plain",
  numberFrom: "all",
  numberOnOpening: true,
  header: "none",
  headerRule: false,
  tocStyle: "clean",
  tocTitle: "indice",
  tocDepth: "chapters",
  author: "",
  dedication: "",
  legal: "",
  proposal: true,
};

export type BookDesign = { cover: string | null; layout: BookLayout };

const CHOICES: Partial<Record<keyof BookLayout, object>> = {
  pageSize: PAGE_SIZES, bodyFont: FONTS, headingFont: FONTS, paragraphs: PARAGRAPHS, sceneBreak: SCENE_BREAKS, chapterStart: CHAPTER_STARTS, chapterStyle: CHAPTER_STYLES,
  chapterLabel: CHAPTER_LABELS, chapterAlign: ALIGNS, chapterSize: CHAPTER_SIZES, chapterDrop: CHAPTER_DROPS, numberPosition: NUMBER_POSITIONS, numberFormat: NUMBER_FORMATS,
  numberFrom: NUMBER_FROM, header: HEADERS, tocStyle: TOC_STYLES, tocTitle: TOC_TITLES, tocDepth: TOC_DEPTHS,
};

/** Lo guardado puede venir de otra versión: lo que no se reconozca vuelve al valor por defecto. */
export function normalizeLayout(raw: unknown): BookLayout {
  const r = { ...(raw && typeof raw === "object" ? raw : {}) } as Record<string, unknown>;
  // Primera versión: una sola letra y márgenes por nombre.
  if (typeof r.font === "string" && r.bodyFont === undefined) r.bodyFont = r.headingFont = r.font;
  if (typeof r.margins === "string" && r.marginTop === undefined) {
    const ratio = ({ narrow: 0.08, normal: 0.1075, wide: 0.14 } as Record<string, number>)[r.margins];
    const page = typeof r.pageSize === "string" && Object.hasOwn(PAGE_SIZES, r.pageSize) ? PAGE_SIZES[r.pageSize as BookLayout["pageSize"]] : PAGE_SIZES.a4;
    if (ratio) r.marginTop = r.marginBottom = r.marginInside = r.marginOutside = Number(((page.width / 72) * ratio).toFixed(3));
  }
  const out = { ...DEFAULT_LAYOUT } as Record<string, unknown>;
  for (const [key, fallback] of Object.entries(DEFAULT_LAYOUT)) {
    const value = r[key];
    const choices = CHOICES[key as keyof BookLayout];
    const limit = (LIMITS as Record<string, { min: number; max: number }>)[key];
    const max = (TEXT_MAX as Record<string, number>)[key];
    if (choices) out[key] = typeof value === "string" && Object.hasOwn(choices, value) ? value : fallback;
    else if (limit) out[key] = typeof value === "number" && Number.isFinite(value) ? Math.min(limit.max, Math.max(limit.min, value)) : fallback;
    else if (max) out[key] = typeof value === "string" ? value.slice(0, max) : fallback;
    else if (typeof fallback === "boolean") out[key] = typeof value === "boolean" ? value : fallback;
  }
  out.template = typeof r.template === "string" ? r.template.slice(0, 40) : null;
  if (fontInfo(out.bodyFont as FontKey).kind === "display") out.bodyFont = DEFAULT_LAYOUT.bodyFont;
  return out as BookLayout;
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
