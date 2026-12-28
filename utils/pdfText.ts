// Texto para PDF: caracteres admitidos por cada letra y división en líneas.

import type { jsPDF } from 'jspdf';
import type { Hyphenate } from './hyphenate';
import type { Run } from './markdownBlocks';

// Las fuentes estándar de PDF usan Windows-1252. jsPDF solo acierta con los
// caracteres hasta U+00FF; con una raya o unas comillas tipográficas corrompía
// el párrafo entero. Se traducen aquí a su posición en Windows-1252.
const CP1252: Record<string, string> = {
  '€': '\x80', '‚': '\x82', 'ƒ': '\x83', '„': '\x84', '…': '\x85', '†': '\x86', '‡': '\x87', 'ˆ': '\x88', '‰': '\x89', 'Š': '\x8A',
  '‹': '\x8B', 'Œ': '\x8C', 'Ž': '\x8E', '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94', '•': '\x95', '–': '\x96', '—': '\x97',
  '˜': '\x98', '™': '\x99', 'š': '\x9A', '›': '\x9B', 'œ': '\x9C', 'ž': '\x9E', 'Ÿ': '\x9F',
};
const APPROX: Record<string, string> = { '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '−': '-', '―': '—', '‑': '-', '✓': '-', '✔': '-', '☑': '[x]', '☐': '[ ]' };

const FROM_CP1252 = Object.fromEntries(Object.entries(CP1252).map(([ch, code]) => [code, ch]));
/** jsPDF solo conoce el ancho de estos caracteres por su código Unicode. */
export const forMeasure = (text: string) => text.replace(/[\x80-\x9F]/g, (c) => FROM_CP1252[c] ?? c);

const clean = (text: string) => text.normalize('NFC').replace(/[\u00AD\u200B-\u200D\u2060\uFE0F\uFEFF]/g, '').replace(/[\u2000-\u200A\u202F\u205F]/g, ' ');

export function pdfText(text: string): string {
  let out = '';
  for (const raw of clean(text)) {
    for (const ch of APPROX[raw] ?? raw) {
      if (CP1252[ch]) out += CP1252[ch];
      else if (ch.charCodeAt(0) < 0x80 || (ch >= '\u00A0' && ch <= '\u00FF')) out += ch;
      else {
        const base = ch.normalize('NFKD').replace(/[^\x20-\x7E]/g, ''); // ā → a
        out += base || (/\p{L}/u.test(ch) ? '?' : ''); // emojis: se omiten
      }
    }
  }
  return out;
}

/** Lo mismo para una letra incrustada: vale todo lo que la letra sepa dibujar. */
export function embeddedText(text: string, has: (code: number) => boolean): string {
  let out = '';
  for (const ch of clean(text)) {
    const code = ch.codePointAt(0)!;
    if (code <= 0xffff && has(code)) out += ch;
    else if (APPROX[ch]) out += APPROX[ch];
    else {
      const base = ch.normalize('NFKD').replace(/[^\x20-\x7E]/g, '');
      out += base || (/\p{L}/u.test(ch) ? '?' : '');
    }
  }
  return out;
}

export type Style = 'normal' | 'bold' | 'italic' | 'bolditalic';
export type Piece = { text: string; style: Style };
export type Word = { pieces: Piece[]; width: number };
export type Line = { words: Word[]; width: number; hyphenated: boolean };

export const runStyle = (r: Pick<Run, 'bold' | 'italic'>): Style => (r.bold ? (r.italic ? 'bolditalic' : 'bold') : r.italic ? 'italic' : 'normal');

/** Parte los fragmentos con formato en palabras; una palabra puede mezclar estilos. */
export function toWords(pieces: Piece[]): Piece[][] {
  const words: Piece[][] = [];
  let open = false;
  for (const { text, style } of pieces) {
    for (const part of text.split(/([ \t\r\n]+)/)) {
      if (!part) continue;
      if (/^[ \t\r\n]+$/.test(part)) open = false;
      else {
        if (!open) words.push([]);
        words[words.length - 1].push({ text: part, style });
        open = true;
      }
    }
  }
  return words;
}

/** Líneas de un párrafo. widthAt da el ancho disponible en cada una. */
export function breakLines(pieces: Piece[], widthAt: (line: number) => number, measure: (text: string, style: Style) => number, hyphenate?: Hyphenate): Line[] {
  const make = (p: Piece[]): Word => ({ pieces: p, width: p.reduce((w, x) => w + measure(x.text, x.style), 0) });
  const space = measure(' ', 'normal');
  const lines: Line[] = [];
  let line: Line = { words: [], width: 0, hyphenated: false };
  const close = (hyphenated = false) => {
    lines.push({ ...line, hyphenated });
    line = { words: [], width: 0, hyphenated: false };
  };
  const queue = toWords(pieces).map(make).reverse();
  while (queue.length) {
    const word = queue.pop()!;
    const max = widthAt(lines.length);
    const start = line.words.length ? line.width + space : 0;
    if (start + word.width <= max + 0.01) {
      line.words.push(word);
      line.width = start + word.width;
      continue;
    }
    // Solo se divide si la línea quedaría con huecos, y nunca tres seguidas.
    const [only] = word.pieces;
    const runs = lines.length > 1 && lines[lines.length - 1].hyphenated && lines[lines.length - 2].hyphenated;
    const letters = word.pieces.length === 1 && !runs && hyphenate && max - line.width > max * 0.05 ? only.text.match(/^([^\p{L}]*)(\p{Ll}{6,})([^\p{L}]*)$/u) : null;
    if (letters && hyphenate) {
      const parts = hyphenate(letters[2]);
      let cut = 0;
      let head = '';
      for (let i = 1; i < parts.length; i += 1) {
        const before = parts.slice(0, i).join('');
        if (before.length < 2 || letters[2].length - before.length < 3) continue;
        if (start + measure(`${letters[1]}${before}-`, only.style) > max) break;
        cut = i;
        head = before;
      }
      if (cut) {
        const first = make([{ text: `${letters[1]}${head}-`, style: only.style }]);
        line.words.push(first);
        line.width = start + first.width;
        close(true);
        queue.push(make([{ text: parts.slice(cut).join('') + letters[3], style: only.style }]));
        continue;
      }
    }
    if (line.words.length) {
      close();
      queue.push(word);
      continue;
    }
    // Una palabra más ancha que la línea (una dirección web): se corta donde quepa.
    const chars = word.pieces.flatMap((p) => [...p.text].map((text) => ({ text, style: p.style })));
    let n = 0;
    for (let w = 0; n < chars.length; n += 1) {
      w += measure(chars[n].text, chars[n].style);
      if (w > max && n > 0) break;
    }
    const join = (list: Piece[]) => list.reduce<Piece[]>((all, p) => {
      const last = all[all.length - 1];
      if (last?.style === p.style) last.text += p.text;
      else all.push({ ...p });
      return all;
    }, []);
    if (n >= chars.length) {
      line.words.push(word);
      line.width = word.width;
      continue;
    }
    const first = make(join(chars.slice(0, n)));
    line.words.push(first);
    line.width = first.width;
    close();
    queue.push(make(join(chars.slice(n))));
  }
  if (line.words.length) close();
  return lines;
}

/** Añade una letra TrueType al documento. */
export function addFont(pdf: jsPDF, name: string, style: Style, data: Uint8Array): void {
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  const file = `${name}-${style}.ttf`;
  pdf.addFileToVFS(file, binary);
  pdf.addFont(file, name, style);
}
