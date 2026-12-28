// Contenido del libro a exportar y utilidades comunes a PDF, Word y EPUB.

import type { Project } from '../types';
import type { BookImage } from '../src/lib/bookDesign';

export type ExportSection = {
  /** Título de la sección ("Propuesta editorial", "Capítulo 3: ..."). Vacío = texto sin título. */
  heading: string;
  /** Número y título propio, si es un capítulo. */
  number?: number;
  ownTitle?: string;
  /** Texto en Markdown. */
  markdown: string;
  /** Imágenes al empezar la sección. */
  images?: BookImage[];
};

export type ExportBook = {
  title: string;
  /** Código de idioma del texto (es, en, pt, fr). */
  lang?: string;
  sections: ExportSection[];
};

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Markdown → texto plano conservando párrafos y viñetas. */
export const markdownToText = (markdown: string): string =>
  String(markdown ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const COMMON_WORDS: Record<string, string[]> = {
  es: ['el', 'los', 'las', 'del', 'con', 'una', 'por', 'y'],
  en: ['the', 'and', 'of', 'to', 'is', 'that', 'with', 'for'],
  pt: ['o', 'os', 'da', 'do', 'com', 'uma', 'não', 'em'],
  fr: ['le', 'les', 'des', 'et', 'une', 'est', 'dans', 'pour'],
};

/** Idioma más probable por sus palabras frecuentes; español si no está claro. */
export function detectLanguage(text: string): string {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  let best = { lang: 'es', n: words.filter((w) => COMMON_WORDS.es.includes(w)).length };
  for (const lang of ['en', 'pt', 'fr']) {
    const n = words.filter((w) => COMMON_WORDS[lang].includes(w)).length;
    if (n > best.n) best = { lang, n };
  }
  return best.lang;
}

/** Quita el título inicial del texto si repite el de la sección. */
function withoutRepeatedTitle(markdown: string, titles: string[]): string {
  const first = markdown.match(/^#{1,6}\s+(.+?)\s*#*(?:\n|$)/);
  const norm = (t: string) => t.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  if (!first || !titles.some((t) => norm(t) && norm(t) === norm(first[1]))) return markdown;
  return markdown.slice(first[0].length).trim();
}

/**
 * Reúne el libro a exportar: propuesta, introducción y capítulos en orden.
 * Si el estado no tiene secciones con texto, usa el documento maestro.
 * Tolera libros incompletos (antes fallaba si faltaba la propuesta).
 */
export function buildExportBook(project: Project, opts: { proposal?: boolean; images?: BookImage[] } = {}): ExportBook {
  const st: any = (project as { state?: unknown })?.state ?? {};
  const title = str(st.book_title).trim() || str((project as { title?: unknown })?.title).trim() || 'Libro';
  const sections: ExportSection[] = [];
  const imagesOf = (section: string) => {
    const images = opts.images?.filter((i) => i.section === section) ?? [];
    return images.length ? { images } : {};
  };

  const proposal = str(st.proposal?.text).trim();
  if (proposal && opts.proposal !== false) sections.push({ heading: 'Propuesta editorial', markdown: withoutRepeatedTitle(proposal, ['Propuesta editorial']) });

  const intro = str(st.introduction?.text).trim();
  if (intro) sections.push({ heading: 'Introducción', markdown: withoutRepeatedTitle(intro, ['Introducción']), ...imagesOf('intro') });

  const chapters = (Array.isArray(st.chapters) ? st.chapters : [])
    .filter((c: Record<string, unknown>) => str(c?.text).trim())
    .sort((a: Record<string, unknown>, b: Record<string, unknown>) => (Number(a?.chapter_number) || 0) - (Number(b?.chapter_number) || 0));

  for (const ch of chapters) {
    const n = Number(ch?.chapter_number) || 0;
    const chTitle = str(ch?.title).trim();
    const heading = n ? `Capítulo ${n}${chTitle && chTitle !== `Capítulo ${n}` ? `: ${chTitle}` : ''}` : chTitle;
    sections.push({ heading, markdown: withoutRepeatedTitle(str(ch.text).trim(), [heading, chTitle]), ...(n ? { number: n, ownTitle: chTitle === `Capítulo ${n}` ? '' : chTitle } : {}), ...imagesOf(`chap-${n}`) });
  }

  if (!sections.length) {
    const master = str((project as { master_document?: { text?: unknown } })?.master_document?.text).trim();
    if (master) sections.push({ heading: '', markdown: master });
  }

  return { title, sections, lang: detectLanguage(sections.map((s) => s.markdown).join(" ").slice(0, 20_000)) };
}

export const fileNameFor = (title: string, ext: 'pdf' | 'docx' | 'epub'): string => {
  const base = String(title || 'libro')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `${base || 'libro'}.${ext}`;
};

export function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
