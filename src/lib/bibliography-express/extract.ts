import type { Chapter, Claim, ClaimKind } from "./types.ts";
import { norm, splitSentences, tokenize } from "./text.ts";

const HEADING = /^\s{0,3}(?:#{1,3}\s*)?(?:cap[ií]tulo|capitulo)\s+(\d{1,3}|[ivxlc]+)\s*[:.\-–—]?\s*(.*)$/i;

function roman(s: string): number {
  const map: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
  let total = 0;
  const r = s.toLowerCase();
  for (let i = 0; i < r.length; i++) {
    const v = map[r[i]] || 0;
    total += v < (map[r[i + 1]] || 0) ? -v : v;
  }
  return total;
}

/** Divide un manuscrito en capítulos por encabezados "Capítulo N". Sin encabezados: un solo capítulo. */
export function splitChapters(manuscript: string): Chapter[] {
  const lines = manuscript.split(/\r?\n/);
  const chapters: Chapter[] = [];
  let current: { number: number; title: string; lines: string[] } | null = null;
  for (const line of lines) {
    const m = line.match(HEADING);
    if (m && line.trim().length < 160) {
      if (current) chapters.push({ number: current.number, title: current.title, text: current.lines.join("\n").trim() });
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : roman(m[1]);
      current = { number: n, title: (m[2] || "").trim(), lines: [] };
    } else if (current) current.lines.push(line);
  }
  if (current) chapters.push({ number: current.number, title: current.title, text: current.lines.join("\n").trim() });
  if (!chapters.length) return [{ number: 1, title: "", text: manuscript.trim() }];
  return chapters;
}

const NUMERIC = /(?<![\p{L}\d])\d+(?:[.,]\d+)?\s?(?:%|por ciento|millones?|miles|mil|toneladas?|hect[aá]reas?|kg|usd|us\$|dop|rd\$)|(?<![\p{L}\d])(?:19|20)\d{2}(?![\p{L}\d])/iu;
const ATTRIBUTION = /(?<![\p{L}])(?:seg[uú]n|de acuerdo con|estudios?|investigaciones?|investigadores?|informes?|encuesta|censo|la fao|el ministerio|la onu|el banco|demuestra[n]?|evidencia)(?![\p{L}])/iu;
const TREND = /(?<![\p{L}])(?:aument[oó]|disminuy[oó]|creci[oó]|cay[oó]|se duplic[oó]|se redujo|tendencia|incremento|reducci[oó]n|en promedio|la mayor[ií]a)(?![\p{L}])/iu;

function kindOf(sentence: string): ClaimKind | null {
  if (NUMERIC.test(sentence)) return "NUMERIC";
  if (ATTRIBUTION.test(sentence)) return "ATTRIBUTION";
  if (TREND.test(sentence)) return "TREND";
  return null;
}

/** Afirmaciones que, por su forma, requieren respaldo. Heurística determinística: 0 llamadas LLM. */
export function extractClaims(chapter: Chapter, maxClaims = 40): Claim[] {
  const claims: Claim[] = [];
  const seen = new Set<string>();
  for (const sentence of splitSentences(chapter.text)) {
    const kind = kindOf(sentence);
    if (!kind) continue;
    const key = norm(sentence).slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    const keywords = [...new Set(tokenize(sentence))].slice(0, 8);
    if (keywords.length < 2) continue;
    claims.push({ id: `c${chapter.number}-${claims.length + 1}`, chapter: chapter.number, sentence, kind, keywords });
    if (claims.length >= maxClaims) break;
  }
  return claims;
}

/**
 * Agrupa capítulos en bloques cuando la numeración se reinicia (p. ej. un temario de 12 capítulos seguido
 * del libro de 19). Un bloque nuevo empieza cuando el número no es mayor que el anterior.
 */
export function groupBlocks(chapters: Chapter[]): Chapter[][] {
  const blocks: Chapter[][] = [];
  let last = 0;
  for (const c of chapters) {
    if (!blocks.length || c.number <= last) blocks.push([]);
    blocks[blocks.length - 1].push(c);
    last = c.number;
  }
  return blocks;
}

export const wordCount = (chapters: Chapter[]) => chapters.reduce((n, c) => n + (c.text.match(/\S+/g)?.length || 0), 0);
