// Composición del libro en PDF según la maquetación elegida.

import { jsPDF } from 'jspdf';
import { CHAPTER_SCALE, DEFAULT_LAYOUT, DROP_RATIO, fontInfo, PAGE_SIZES, TOC_TITLES, type BookDesign, type FontKey } from '../src/lib/bookDesign';
import { chapterHeading, dropCapOf, headingBold, headingLine, labelScale, pageNumberText, roman, runningHeader, SCENE_TEXT, tocEntries, tocLabelAbove } from '../src/lib/bookLabels';
import { readJpeg } from './cover';
import type { ExportBook } from './exportBook';
import type { LoadedFonts } from './fontFiles';
import type { Hyphenate } from './hyphenate';
import { parseBlocks, plain } from './markdownBlocks';
import { addFont, breakLines, embeddedText, forMeasure, pdfText, runStyle, type Line, type Piece, type Style } from './pdfText';

export const PLAIN: BookDesign = { cover: null, layout: DEFAULT_LAYOUT };
export type PdfExtras = { fonts?: LoadedFonts; hyphenate?: Hyphenate };

/** Tamaño de una imagen dentro del texto: ancho de la caja y media página como máximo. */
export function fitImage(image: { width: number; height: number }, maxW: number, maxH: number) {
  // 96 px por pulgada: las pequeñas no se agrandan.
  const scale = Math.min(0.75, maxW / image.width, maxH / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

type PageKind = 'cover' | 'plain' | 'toc' | 'body';
type PageInfo = { kind: PageKind; opening?: boolean; blank?: boolean; chapter?: string };
type Metadata = { characterToGlyph: (code: number) => number; capHeight?: number; head?: { unitsPerEm: number } };

export function buildPdf(book: ExportBook, { cover, layout: l }: BookDesign = PLAIN, { fonts = {}, hyphenate }: PdfExtras = {}): jsPDF {
  const { width: pageW, height: pageH } = PAGE_SIZES[l.pageSize];
  const base = l.fontSize;
  const [top, bottomMargin, inside, outside] = [l.marginTop, l.marginBottom, l.marginInside, l.marginOutside].map((n) => n * 72);
  const bottom = pageH - bottomMargin;
  const boxW = pageW - inside - outside;
  // La página de la portada toma la proporción de la imagen: ni recortes ni franjas.
  const image = cover ? readJpeg(cover) : null;
  const coverH = image ? (pageW * image.height) / image.width : pageH;
  const pdf = new jsPDF({ orientation: coverH < pageW ? 'l' : 'p', unit: 'pt', format: [pageW, coverH], compress: true, putOnlyUsedFonts: true });
  pdf.setProperties({ title: book.title, ...(l.author ? { author: l.author } : {}) });
  pdf.setLanguage((book.lang ?? 'es') as 'es');

  /* Letras: la incrustada o, si no está cargada, la estándar más parecida. */
  const prepare = (key: FontKey) => {
    const info = fontInfo(key);
    const files = fonts[key];
    if (info.folder && files?.normal) {
      for (const [style, data] of Object.entries(files)) if (data) addFont(pdf, key, style as Style, data);
      pdf.setFont(key, 'normal');
      const metadata = (pdf.getFont() as unknown as { metadata: Metadata }).metadata;
      return {
        name: key as string,
        styles: new Set(Object.keys(files)),
        text: (t: string) => embeddedText(t, (code) => metadata.characterToGlyph(code) > 0),
        cap: (metadata.capHeight ?? 700) / (metadata.head?.unitsPerEm ?? 1000),
      };
    }
    return { name: info.pdf ?? (info.kind === 'sans' ? 'helvetica' : 'times'), styles: new Set(['normal', 'bold', 'italic', 'bolditalic']), text: pdfText, cap: 0.69 };
  };
  type Font = ReturnType<typeof prepare>;
  const body = prepare(l.bodyFont);
  const head = l.headingFont === l.bodyFont ? body : prepare(l.headingFont);
  const headStyle: Style = headingBold(l) ? 'bold' : 'normal';
  const use = (font: Font, style: Style, size: number) => {
    pdf.setFont(font.name, font.styles.has(style) ? style : style.startsWith('bold') && font.styles.has('bold') ? 'bold' : 'normal');
    pdf.setFontSize(size);
  };
  const widths = new Map<string, number>();
  const measure = (font: Font, size: number) => (text: string, style: Style) => {
    const key = `${font.name}|${style}|${text}`;
    let w = widths.get(key);
    if (w === undefined) {
      use(font, style, 100);
      w = pdf.getTextWidth(forMeasure(text)) / 100;
      widths.set(key, w);
    }
    return w * size;
  };

  /** Texto suelto alineado respecto a x. */
  const put = (text: string, font: Font, style: Style, size: number, x: number, at: number, align: 'left' | 'center' | 'right' = 'left') => {
    const w = align === 'left' ? 0 : measure(font, size)(text, style);
    use(font, style, size);
    pdf.text(text, align === 'center' ? x - w / 2 : x - w, at);
  };

  /* Páginas. La primera después de la portada es derecha (impar). */
  const pages: PageInfo[] = [];
  const first = image ? 1 : 0; // páginas de portada
  let y = top;
  let kind: PageKind = 'plain';
  let chapter = '';
  const side = () => pages.length - first; // 1 = primera página del libro
  const onLeft = (n: number) => l.mirror && n % 2 === 0;
  const leftOf = (n: number) => (onLeft(n) ? outside : inside);
  const x0 = () => leftOf(side());
  const addPage = (info: Partial<PageInfo> = {}) => {
    if (pages.length) pdf.addPage([pageW, pageH], 'p');
    pages.push({ kind, chapter, ...info });
    y = top;
  };
  const addRightPage = (info: Partial<PageInfo> = {}) => {
    if (side() % 2 === 1) addPage({ blank: true });
    addPage(info);
  };
  const room = (h: number) => {
    if (y + h > bottom + 0.5) addPage();
  };

  if (image) {
    pages.push({ kind: 'cover' });
    pdf.addImage(image.bytes, 'JPEG', 0, 0, pageW, coverH);
  }

  type Align = 'left' | 'center' | 'right' | 'justify';
  /** Dibuja una línea ya medida. */
  const drawLine = (line: Line, font: Font, size: number, x: number, width: number, baseline: number, align: Align, last: boolean) => {
    const space = measure(font, size)(' ', 'normal');
    const stretch = align === 'justify' && !last && line.words.length > 1 ? (width - line.width) / (line.words.length - 1) : 0;
    let at = align === 'center' ? x + (width - line.width) / 2 : align === 'right' ? x + width - line.width : x;
    let pending = { text: '', style: 'normal' as Style, x: at };
    const flush = () => {
      if (!pending.text) return;
      use(font, pending.style, size);
      pdf.text(pending.text, pending.x, baseline);
      pending.text = '';
    };
    line.words.forEach((word, i) => {
      for (const piece of word.pieces) {
        if (pending.text && pending.style !== piece.style) flush();
        if (!pending.text) pending = { text: '', style: piece.style, x: at };
        pending.text += piece.text;
        at += measure(font, size)(piece.text, piece.style);
      }
      if (i < line.words.length - 1) {
        // El espacio va con la palabra: así se copia y se lee bien en voz alta.
        pending.text += ' ';
        at += space + stretch;
        if (stretch || pending.style !== 'normal') flush();
      }
    });
    flush();
  };

  type Paragraph = { font?: Font; size?: number; lineHeight?: number; align?: Align; indent?: number; first?: number; marker?: string; after?: number; drop?: string; keep?: boolean; hyphens?: boolean };
  /** Párrafo con control de líneas viudas y huérfanas. */
  const write = (pieces: Piece[], { font = body, size = base, lineHeight = l.lineHeight, align = 'left', indent = 0, first: firstIndent = 0, marker = '', after = 0, drop = '', keep = false, hyphens = false }: Paragraph) => {
    const lineH = size * lineHeight;
    const width = boxW - indent;
    const m = measure(font, size);
    const encoded = pieces.map((p) => ({ ...p, text: font.text(p.text) }));
    let lines: Line[] = [];
    let dropW = 0;
    let dropSize = 0;
    if (drop) {
      // La letra capital ocupa tres líneas: de la altura de la primera a la base de la tercera.
      dropSize = (2 * lineH + body.cap * size) / head.cap;
      dropW = measure(head, dropSize)(head.text(drop), headStyle) + size * 0.35;
      lines = breakLines(encoded, (i) => width - (i < 3 ? dropW : 0), m, hyphens ? hyphenate : undefined);
      if (lines.length < 3) drop = '';
    }
    if (!drop) {
      if (dropW) return false;
      lines = breakLines(encoded, (i) => width - (i === 0 ? firstIndent : 0), m, hyphens ? hyphenate : undefined);
    }
    let i = 0;
    while (i < lines.length) {
      const left = lines.length - i;
      let take = Math.min(left, Math.max(0, Math.floor((bottom - y + 0.5) / lineH)));
      if (take < left) {
        if (keep) take = 0;
        else if (left - take === 1) take -= 1;
        if (take < (i === 0 ? (drop ? 3 : 2) : 1)) take = 0;
      }
      // Una caja muy baja o un párrafo de más de una página nunca deja el bucle parado.
      if (take <= 0 && y <= top + 0.5) take = Math.min(left, Math.max(1, Math.floor((bottom - top) / lineH)));
      if (take <= 0) {
        addPage();
        continue;
      }
      for (let k = 0; k < take; k += 1, i += 1) {
        const shift = drop && i < 3 ? dropW : i === 0 ? firstIndent : 0;
        const baseline = y + lineH / 2 + size * 0.33;
        if (i === 0 && marker) {
          put(font.text(marker), font, 'normal', size, x0() + indent - size * 0.5, baseline, 'right');
        }
        if (i === 0 && drop) {
          put(head.text(drop), head, headStyle, dropSize, x0() + indent, baseline + 2 * lineH);
        }
        drawLine(lines[i], font, size, x0() + indent + shift, width - shift, baseline, align, i === lines.length - 1);
        y += lineH;
      }
      if (i < lines.length) addPage();
    }
    y += after;
    return true;
  };
  const rule = (x: number, w: number, at: number, weight = 0.6) => {
    pdf.setLineWidth(weight);
    pdf.line(x, at, x + w, at);
  };
  /** Baja el tamaño si la palabra más larga no cabe. */
  const fit = (text: string, size: number) => {
    const longest = Math.max(...head.text(text).split(/\s+/).map((w) => measure(head, size)(w, headStyle)), 1);
    return Math.min(size, (size * boxW) / longest);
  };
  const title = (text: string, size: number, align: Align, after = 0) => write([{ text, style: headStyle }], { font: head, size: fit(text, size), lineHeight: 1.2, align, after, keep: true });

  /* Páginas iniciales */
  addPage();
  const titleAlign: Align = l.template || l.chapterAlign !== 'left' ? 'center' : 'left';
  y = pageH / 3;
  title(book.title, (26 * base) / 11, titleAlign, base * 1.5);
  if (l.author) write([{ text: l.author, style: 'normal' }], { size: base * 1.25, align: titleAlign });
  if (l.legal.trim()) {
    addPage();
    const size = base * 0.8;
    const paragraphs = l.legal.trim().split(/\n+/);
    const lineH = size * 1.35;
    const count = paragraphs.reduce((n, p) => n + breakLines([{ text: body.text(p), style: 'normal' }], () => boxW, measure(body, size)).length, 0);
    y = Math.max(top, bottom - count * lineH - (paragraphs.length - 1) * size * 0.5);
    paragraphs.forEach((p) => write([{ text: p, style: 'normal' }], { size, lineHeight: 1.35, after: size * 0.5 }));
  }
  if (l.dedication.trim()) {
    if (l.mirror) addRightPage();
    else addPage();
    y = pageH / 3;
    l.dedication.trim().split(/\n+/).forEach((p) => write([{ text: p, style: 'italic' }], { size: base * 1.1, align: 'center' }));
  }

  /* Índice: se reservan las páginas y se rellena al conocer los números. */
  const entries = tocEntries(book, l);
  const tocSize = l.tocStyle === 'modern' ? base * 1.05 : base;
  const numberW = measure(body, tocSize)('0000', 'normal');
  const rows = entries.map((entry, i) => {
    const sub = entry.depth > 0;
    const size = sub ? tocSize * 0.92 : tocSize;
    const indent = l.tocStyle === 'left' ? numberW + base + (sub ? base : 0) : l.tocStyle === 'centered' ? 0 : sub ? base * 1.4 : 0;
    const strong = l.tocStyle === 'modern' && !sub;
    const font = strong ? head : body;
    const style: Style = strong ? 'bold' : 'normal';
    const small = strong ? tocLabelAbove(entry) : '';
    const before = !sub && entries[i - 1]?.depth ? size * 0.7 : 0; // aire tras los subtítulos del capítulo anterior
    const text = small ? entry.title : entry.text;
    const width = boxW - indent - (l.tocStyle === 'left' ? 0 : l.tocStyle === 'centered' ? base * 2 : numberW + base);
    const lines = breakLines([{ text: font.text(text), style }], () => width, measure(font, size));
    const lineH = size * 1.3;
    const gap = sub ? size * 0.25 : { dots: 0.45, clean: 0.6, lines: 0.7, left: 0.65, modern: 0.9, centered: 0.9, none: 0 }[l.tocStyle] * size;
    const extra = (small ? size * 1.05 : 0) + (l.tocStyle === 'centered' ? size * 1.25 : 0);
    return { entry, sub, size, indent, font, style, small, lines, width, lineH, gap, before, height: before + lines.length * lineH + extra + gap };
  });
  const tocHead = base * 1.65 * 1.2 + base * 2;
  const tocPages: Array<typeof rows> = [];
  if (rows.length) {
    let used = Infinity;
    rows.forEach((row, i) => {
      // Un capítulo no se queda solo al pie, separado de sus subtítulos.
      const need = row.height + (!row.sub && rows[i + 1]?.sub ? rows[i + 1].height : 0);
      if (used + need > bottom - top) {
        used = tocPages.length ? 0 : tocHead;
        tocPages.push([]);
      }
      tocPages[tocPages.length - 1].push(row);
      used += row.height;
    });
  }
  let tocStart = 0;
  kind = 'toc';
  tocPages.forEach((_, i) => {
    if (i === 0 && l.chapterStart === 'right') addRightPage({ opening: true });
    else addPage({ opening: i === 0 });
    if (i === 0) tocStart = pages.length;
  });

  /* Capítulos */
  kind = 'body';
  let bodyStart = 0;
  const found: number[] = []; // página física de cada entrada del índice
  const drawHeading = (section: ExportBook['sections'][number]) => {
    const h = chapterHeading(section, l);
    const align = l.chapterAlign;
    const size = (base * 1.65 * CHAPTER_SCALE[l.chapterSize]) / CHAPTER_SCALE.medium;
    y = top + pageH * DROP_RATIO[l.chapterDrop];
    const line = (w: number) => {
      const x = align === 'left' ? x0() : align === 'right' ? x0() + boxW - w : x0() + (boxW - w) / 2;
      rule(x, w, y);
    };
    if (l.chapterStyle === 'framed') {
      line(boxW);
      y += base * 0.9;
    }
    if (l.chapterStyle === 'inline') title(headingLine(h), size, align);
    else {
      if (h.label) title(h.label, h.title ? size * labelScale(h.label, l) : size, align, h.title ? size * 0.25 : 0);
      if (h.title) title(h.title, size, align);
    }
    if (l.chapterStyle === 'framed') {
      y += base * 0.9;
      line(boxW);
    }
    if (l.chapterStyle === 'ruled') {
      y += base * 0.8;
      line(Math.min(boxW, 90));
    }
    y += base * (l.chapterDrop === 'none' ? 1.3 : 2.4);
  };

  for (const section of book.sections) {
    const h = chapterHeading(section, l);
    chapter = h.title || h.label;
    const right = l.chapterStart === 'right' || (!bodyStart && l.mirror && l.numberFrom !== 'all');
    if (right) addRightPage({ opening: true });
    else addPage({ opening: true });
    if (!bodyStart) bodyStart = pages.length;
    let bookmark: unknown = null;
    if (section.heading) {
      found.push(pages.length);
      bookmark = pdf.outline.add(null, headingLine(h), { pageNumber: pages.length });
      drawHeading(section);
    }
    for (const item of section.images ?? []) {
      const jpeg = readJpeg(item.image);
      const box = fitImage(jpeg, boxW, (bottom - top) / 2);
      room(box.height + (item.caption ? base * 3 : 0));
      pdf.addImage(jpeg.bytes, 'JPEG', x0() + (boxW - box.width) / 2, y, box.width, box.height);
      y += box.height + 6;
      if (item.caption) write([{ text: item.caption, style: 'italic' }], { size: base * 0.85, lineHeight: 1.4, align: 'center' });
      y += 12;
    }
    const spaced = l.paragraphs === 'space';
    const align: Align = l.justify ? 'justify' : 'left';
    let fresh = true; // primer párrafo tras un título o un corte: sin sangría
    let capital = l.dropCap && Boolean(section.heading);
    let listed = false;
    for (const block of parseBlocks(section.markdown)) {
      if (listed && block.type !== 'item') y += base * 0.4;
      listed = block.type === 'item';
      if (block.type === 'rule') {
        const lineH = base * l.lineHeight;
        room(lineH * 5);
        if (l.sceneBreak === 'line') {
          y += lineH;
          rule(x0() + boxW / 2 - 24, 48, y);
          y += lineH;
        } else if (SCENE_TEXT[l.sceneBreak]) {
          y += lineH * 0.6;
          write([{ text: SCENE_TEXT[l.sceneBreak].replace(/ {2}/g, '\u00A0 '), style: 'normal' }], { align: 'center', after: lineH * 0.6 });
        } else y += lineH * (spaced ? 0.8 : 1);
        fresh = true;
        continue;
      }
      if (!plain(block.runs).trim()) continue;
      const pieces = block.runs.map((r) => ({ text: r.text, style: runStyle(r) }));
      if (block.type === 'heading') {
        const size = (base * (block.level <= 2 ? 14 : 12)) / 11;
        if (y > top + 1) y += base * 0.9;
        // Un subtítulo nunca queda solo al pie de la página.
        room(size * 1.25 + base * l.lineHeight * 3);
        const at = pages.length;
        write([{ text: plain(block.runs).trim(), style: 'bold' }], { font: head, size, lineHeight: 1.25, after: base * 0.5, keep: true });
        if (block.level <= 2) {
          if (l.tocDepth === 'sections') found.push(at);
          pdf.outline.add(bookmark, plain(block.runs).trim(), { pageNumber: at });
        }
        fresh = true;
      } else if (block.type === 'item') {
        write(pieces, { align, hyphens: true, indent: base * (1.6 + block.depth * 1.4), marker: block.marker, after: base * (spaced ? 0.35 : 0.15) });
        fresh = true;
      } else if (block.type === 'quote') {
        if (!spaced) y += base * 0.5;
        write(pieces.map((p) => ({ ...p, style: p.style.startsWith('bold') ? 'bolditalic' : ('italic' as Style) })), { align, hyphens: true, indent: base * 2, after: base * 0.7 });
        fresh = true;
      } else {
        const cut = capital ? dropCapOf(block.runs) : null;
        const p: Paragraph = { align, hyphens: true, after: spaced ? base * 0.72 : 0 };
        const done = cut && write(cut.rest.map((r) => ({ text: r.text, style: runStyle(r) })), { ...p, drop: cut.letter });
        if (!done) write(pieces, { ...p, first: spaced || fresh ? 0 : base * 1.4 });
        capital = false;
        fresh = false;
      }
    }
  }
  if (!bodyStart) bodyStart = pages.length + 1;

  /* Números de página */
  const frontStart = first + 1;
  const pageLabel = (n: number): string => {
    if (l.numberFrom === 'all') return String(n - first);
    if (n >= bodyStart) return String(n - bodyStart + 1);
    return l.numberFrom === 'roman' ? roman(n - frontStart + 1).toLowerCase() : '';
  };
  const total = pageLabel(pages.length);

  tocPages.forEach((list, i) => {
    const n = tocStart + i;
    pdf.setPage(n);
    const x = leftOf(n - first);
    y = top;
    if (i === 0) {
      const text = TOC_TITLES[l.tocTitle];
      const size = base * 1.65;
      const line = breakLines([{ text: head.text(text), style: headStyle }], () => boxW, measure(head, size))[0];
      drawLine(line, head, size, x, boxW, y + size, l.tocStyle === 'centered' ? 'center' : l.template ? l.chapterAlign : 'left', true);
      y = top + tocHead;
    }
    for (const row of list) {
      const target = found[entries.indexOf(row.entry)];
      const number = target ? pageLabel(target) : '';
      y += row.before;
      const startY = y;
      const { font, size, lines, lineH, indent } = row;
      const centered = l.tocStyle === 'centered';
      if (row.small) {
        put(body.text(row.small), body, 'normal', size * 0.8, x + indent, y + size * 0.8);
        y += size * 1.05;
      }
      lines.forEach((line, k) => drawLine(line, font, size, centered ? x + base : x + indent, centered ? boxW - base * 2 : row.width, y + k * lineH + size, centered ? 'center' : 'left', true));
      const baseline = y + (lines.length - 1) * lineH + size;
      if (l.tocStyle === 'left') put(number, font, row.style, size, x + numberW, y + size, 'right');
      else if (centered) put(number, body, 'italic', size * 0.95, x + boxW / 2, baseline + size * 1.25, 'center');
      else put(number, font, row.style, size, x + boxW, baseline, 'right');
      if (l.tocStyle === 'dots' && lines.length) {
        const dot = measure(body, size)('.', 'normal');
        const step = dot * 2;
        const from = x + indent + lines[lines.length - 1].width + dot * 2;
        const to = x + boxW - measure(font, size)(number, row.style) - dot * 2;
        use(body, 'normal', size);
        // Alineados entre filas: se cuentan desde el borde derecho.
        for (let at = x + boxW - step * Math.ceil((x + boxW - to) / step) - dot; at > from; at -= step) pdf.text('.', at, baseline);
      }
      y = startY + row.height - row.before;
      if (l.tocStyle === 'lines') rule(x, boxW, y - row.gap * 0.45, 0.3);
      if (target) pdf.link(x, startY, boxW, row.height - row.before - row.gap * 0.5, { pageNumber: target });
    }
  });

  const folio = Math.max(8, Math.min(base * 0.85, 11));
  const center = (text: string, font: Font, style: Style, size: number, x: number, at: number) => {
    let t = font.text(text);
    while (t.length > 4 && measure(font, size)(t, style) > boxW * 0.78) t = `${t.replace(/(…|\x85)$/, '').slice(0, -2).trimEnd()}${font.text('…')}`;
    put(t, font, style, size, x + boxW / 2, at, 'center');
  };
  pages.forEach((page, i) => {
    const n = i + 1;
    if (page.blank || page.kind === 'cover' || page.kind === 'plain') return;
    pdf.setPage(n);
    const left = onLeft(n - first);
    const x = leftOf(n - first);
    const topLine = top * 0.62;
    const hasTop = !page.opening && page.kind === 'body';
    const label = l.numberPosition === 'none' || (page.opening && !l.numberOnOpening) ? '' : pageNumberText(pageLabel(n), total, l);
    if (label) {
      const text = body.text(label);
      // En las páginas que abren capítulo, el número de arriba pasa al pie.
      if (l.numberPosition === 'top-outside' && !page.opening) put(text, body, 'normal', folio, left ? x : x + boxW, topLine, left ? 'left' : 'right');
      else if (l.numberPosition === 'bottom-outside') put(text, body, 'normal', folio, left ? x : x + boxW, pageH - bottomMargin / 2, left ? 'left' : 'right');
      else put(text, body, 'normal', folio, x + boxW / 2, pageH - bottomMargin / 2, 'center');
    }
    const header = hasTop ? runningHeader(left, book.title, page.chapter ?? '', l) : '';
    if (header) {
      center(header, body, 'italic', folio, x, topLine);
      if (l.headerRule) rule(x, boxW, topLine + folio * 0.6, 0.4);
    }
  });
  return pdf;
}
