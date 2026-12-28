// Exportación del libro a PDF, Word y EPUB.
// Este módulo y sus librerías (jspdf, docx) se cargan solo al exportar
// (import() dinámico desde BookViewer).

import { jsPDF } from 'jspdf';
import { AlignmentType, Document, Footer, HeadingLevel, HorizontalPositionRelativeFrom, ImageRun, LineRuleType, Packer, PageNumber, Paragraph, TextRun, VerticalPositionRelativeFrom } from 'docx';
import type { Project } from '../types';
import { DEFAULT_LAYOUT, FONTS, MARGINS, PAGE_SIZES, type BookDesign, type BookImage } from '../src/lib/bookDesign';
import { readJpeg } from './cover';
import { buildExportBook, fileNameFor, triggerDownload, type ExportBook } from './exportBook';
import { parseBlocks, plain, type Run } from './markdownBlocks';

export { buildExportBook, fileNameFor, markdownToText, type ExportBook, type ExportSection } from './exportBook';

/* ------------------------------------------------------------------ PDF -- */

// Las fuentes estándar de PDF usan Windows-1252. jsPDF solo acierta con los
// caracteres hasta U+00FF; con una raya o unas comillas tipográficas corrompía
// el párrafo entero. Se traducen aquí a su posición en Windows-1252.
const CP1252: Record<string, string> = {
  '€': '\x80', '‚': '\x82', 'ƒ': '\x83', '„': '\x84', '…': '\x85', '†': '\x86', '‡': '\x87', 'ˆ': '\x88', '‰': '\x89', 'Š': '\x8A',
  '‹': '\x8B', 'Œ': '\x8C', 'Ž': '\x8E', '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94', '•': '\x95', '–': '\x96', '—': '\x97',
  '˜': '\x98', '™': '\x99', 'š': '\x9A', '›': '\x9B', 'œ': '\x9C', 'ž': '\x9E', 'Ÿ': '\x9F',
};
const APPROX: Record<string, string> = { '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '≠': '!=', '≈': '~', '−': '-', '―': '\x97', '‑': '-', '✓': '-', '✔': '-', '☑': '[x]', '☐': '[ ]' };

export function pdfText(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC').replace(/[\u200B-\u200D\u2060\uFE0F\uFEFF]/g, '').replace(/[\u2000-\u200A\u202F\u205F]/g, ' ')) {
    if (CP1252[ch] ?? APPROX[ch]) out += CP1252[ch] ?? APPROX[ch];
    else if (ch.charCodeAt(0) < 0x80 || (ch >= '\u00A0' && ch <= '\u00FF')) out += ch;
    else {
      const base = ch.normalize('NFKD').replace(/[^\x20-\x7E]/g, ''); // ā → a
      out += base || (/\p{L}/u.test(ch) ? '?' : ''); // emojis: se omiten
    }
  }
  return out;
}

const TOC_LINE = 22;
const PLAIN: BookDesign = { cover: null, layout: DEFAULT_LAYOUT };
type ExportDesign = BookDesign & { images?: BookImage[] };

/** Tamaño de una imagen dentro del texto: ancho de la caja y media página como máximo. */
function fitImage(image: { width: number; height: number }, maxW: number, maxH: number) {
  // 96 px por pulgada: las pequeñas no se agrandan.
  const scale = Math.min(0.75, maxW / image.width, maxH / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

/** PDF con texto real: portada, índice con enlaces, marcadores y número de página. */
export function buildPdf(book: ExportBook, { cover, layout }: BookDesign = PLAIN): jsPDF {
  const { width: pageW, height: pageH } = PAGE_SIZES[layout.pageSize];
  const font = FONTS[layout.font].pdf;
  const base = layout.fontSize;
  const margin = Math.round(pageW * MARGINS[layout.margins].ratio);
  const size = (pt: number) => (pt * base) / 11;
  const addPage = () => pdf.addPage([pageW, pageH], 'p');
  // La página de la portada toma la proporción de la imagen: ni recortes ni franjas.
  const image = cover ? readJpeg(cover) : null;
  const coverH = image ? (pageW * image.height) / image.width : pageH;
  const pdf = new jsPDF({ orientation: coverH < pageW ? 'l' : 'p', unit: 'pt', format: [pageW, coverH], compress: true });
  pdf.setProperties({ title: book.title });
  pdf.setLanguage((book.lang ?? 'es') as 'es');
  let y = margin;

  type Style = 'normal' | 'bold' | 'italic';
  const write = (text: string, size: number, style: Style, gapAfter: number, indent = 0, marker = '', justify = false) => {
    pdf.setFont(font, style);
    pdf.setFontSize(size);
    const lineH = size * layout.lineHeight;
    const lines = pdf.splitTextToSize(pdfText(text), pageW - margin * 2 - indent) as string[];
    lines.forEach((line, i) => {
      if (y + lineH > pageH - margin) {
        addPage();
        y = margin;
      }
      if (i === 0 && marker) pdf.text(pdfText(marker), margin + indent - 16, y + size);
      // La segunda línea vacía hace que jsPDF no trate esta como la última del párrafo.
      if (justify && i < lines.length - 1) pdf.text([line.trimEnd(), ''], margin + indent, y + size, { align: 'justify', maxWidth: pageW - margin * 2 - indent });
      else pdf.text(line, margin + indent, y + size);
      y += lineH;
    });
    y += gapAfter;
  };

  if (image) {
    pdf.addImage(image.bytes, 'JPEG', 0, 0, pageW, coverH);
    addPage();
  }
  // Página de título
  const titlePage = pdf.getNumberOfPages();
  y = pageH / 3;
  write(book.title, size(26), 'bold', 0);

  // Índice: se reservan las páginas y se rellena al conocer los números.
  const titled = book.sections.filter((s) => s.heading);
  const perPage = Math.floor((pageH - margin * 2 - 40) / TOC_LINE);
  const tocPages = titled.length > 1 ? Math.ceil(titled.length / perPage) : 0;
  for (let i = 0; i < tocPages; i += 1) addPage();
  const entries: Array<{ title: string; page: number }> = [];

  for (const section of book.sections) {
    addPage();
    y = margin;
    if (section.heading) {
      const pageNumber = pdf.getNumberOfPages();
      entries.push({ title: section.heading, page: pageNumber });
      pdf.outline.add(null, section.heading, { pageNumber });
      write(section.heading, size(18), 'bold', 14);
    }
    for (const item of section.images ?? []) {
      const jpeg = readJpeg(item.image);
      const box = fitImage(jpeg, pageW - margin * 2, (pageH - margin * 2) / 2);
      const captionH = item.caption ? base * 3 : 0;
      if (y + box.height + captionH > pageH - margin) {
        addPage();
        y = margin;
      }
      pdf.addImage(jpeg.bytes, 'JPEG', (pageW - box.width) / 2, y, box.width, box.height);
      y += box.height + 6;
      if (item.caption) {
        const pt = base * 0.85;
        pdf.setFont(font, 'italic');
        pdf.setFontSize(pt);
        for (const line of pdf.splitTextToSize(pdfText(item.caption), pageW - margin * 2) as string[]) {
          if (y + pt * 1.4 > pageH - margin) {
            addPage();
            y = margin;
          }
          pdf.text(line.trimEnd(), pageW / 2, y + pt, { align: 'center' });
          y += pt * 1.4;
        }
      }
      y += 12;
    }
    for (const block of parseBlocks(section.markdown)) {
      if (block.type === 'rule') {
        y += 14;
        continue;
      }
      const text = plain(block.runs).trim();
      if (!text) continue;
      if (block.type === 'heading') {
        const h = size(block.level <= 2 ? 14 : 12);
        y += 6;
        // Un subtítulo nunca queda solo al pie de la página.
        if (y + h * layout.lineHeight + 40 > pageH - margin) {
          addPage();
          y = margin;
        }
        write(text, h, 'bold', 6);
      } else if (block.type === 'item') write(text, base, 'normal', 4, 18 + block.depth * 16, block.marker, layout.justify);
      else if (block.type === 'quote') write(text, base, 'italic', 8, 24, '', layout.justify);
      else write(text, base, block.runs.every((r) => r.bold || !r.text.trim()) ? 'bold' : 'normal', 8, 0, '', layout.justify);
    }
  }

  for (let i = 0; i < tocPages; i += 1) {
    pdf.setPage(titlePage + 1 + i);
    y = margin;
    if (i === 0) write('Índice', size(18), 'bold', 0);
    y = margin + 40;
    pdf.setFont(font, 'normal');
    pdf.setFontSize(11);
    for (const entry of entries.slice(i * perPage, (i + 1) * perPage)) {
      const lines = pdf.splitTextToSize(pdfText(entry.title), pageW - margin * 2 - 50) as string[];
      pdf.textWithLink(lines.length > 1 ? `${lines[0].trimEnd()}\x85` : lines[0], margin, y + 11, { pageNumber: entry.page });
      pdf.text(String(entry.page), pageW - margin, y + 11, { align: 'right' });
      y += TOC_LINE;
    }
  }

  pdf.setFont(font, 'normal');
  pdf.setFontSize(9);
  for (let n = titlePage + 1; n <= pdf.getNumberOfPages(); n += 1) {
    pdf.setPage(n);
    pdf.text(String(n), pageW / 2, pageH - margin / 2, { align: 'center' });
  }
  return pdf;
}

function requireContent(book: ExportBook): ExportBook {
  if (!book.sections.length) throw new Error('El libro aún no tiene contenido para exportar.');
  return book;
}

export const generatePdf = async (project: Project, design: ExportDesign = PLAIN): Promise<void> => {
  const book = requireContent(buildExportBook(project, { proposal: design.layout.proposal, images: design.images }));
  buildPdf(book, design).save(fileNameFor(book.title, 'pdf'));
};

/* ----------------------------------------------------------------- Word -- */

const textRuns = (runs: Run[]) => runs.map((r) => new TextRun({ text: r.text, bold: r.bold, italics: r.italic }));
const SUBHEADING = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

export function buildDocx(book: ExportBook, { cover, layout }: BookDesign = PLAIN): Document {
  const twips = (pt: number) => Math.round(pt * 20);
  const { width, height } = PAGE_SIZES[layout.pageSize];
  const margin = twips(width * MARGINS[layout.margins].ratio);
  const page = { size: { width: twips(width), height: twips(height) }, margin: { top: margin, bottom: margin, left: margin, right: margin } };
  const image = cover ? readJpeg(cover) : null;
  const coverH = image ? (width * image.height) / image.width : 0;
  const px = (pt: number) => Math.round((pt * 96) / 72);
  const alignment = layout.justify ? AlignmentType.JUSTIFIED : undefined;
  const children: Paragraph[] = [
    new Paragraph({
      children: [new TextRun({ text: book.title, bold: true, size: 48 })],
      heading: HeadingLevel.TITLE,
      spacing: { after: 400 },
    }),
  ];

  for (const section of book.sections) {
    if (section.heading) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: section.heading, bold: true, size: 32 })],
          heading: HeadingLevel.HEADING_1,
          pageBreakBefore: true,
          spacing: { after: 200 },
        })
      );
    }
    for (const item of section.images ?? []) {
      const jpeg = readJpeg(item.image);
      const m = width * MARGINS[layout.margins].ratio * 2;
      const box = fitImage(jpeg, width - m, (height - m) / 2);
      const alt = item.caption || 'Ilustración';
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: Boolean(item.caption),
          spacing: { line: 240, lineRule: LineRuleType.AUTO, after: 80 },
          children: [new ImageRun({ type: 'jpg', data: jpeg.bytes, transformation: { width: px(box.width), height: px(box.height) }, altText: { name: alt, title: alt, description: alt } })],
        })
      );
      if (item.caption) children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: item.caption, italics: true })] }));
    }
    for (const block of parseBlocks(section.markdown)) {
      if (block.type === 'rule') children.push(new Paragraph({ children: [new TextRun('* * *')], alignment: AlignmentType.CENTER, spacing: { before: 160, after: 160 } }));
      else if (block.type === 'heading') children.push(new Paragraph({ children: textRuns(block.runs), heading: SUBHEADING[block.level - 1], keepNext: true, spacing: { before: 240, after: 120 } }));
      else if (block.type === 'item') {
        const indent = { left: 360 * (block.depth + 1), hanging: 280 };
        children.push(
          block.marker === '•'
            ? new Paragraph({ children: textRuns(block.runs), alignment, bullet: { level: block.depth }, spacing: { after: 80 } })
            : new Paragraph({ children: [new TextRun(`${block.marker} `), ...textRuns(block.runs)], alignment, indent, spacing: { after: 80 } })
        );
      } else children.push(new Paragraph({ children: textRuns(block.runs), alignment, indent: block.type === 'quote' ? { left: 560 } : undefined, spacing: { after: 160 } }));
    }
  }

  return new Document({
    title: book.title,
    styles: { default: { ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`heading${n}`, { run: { color: '000000' } }])), document: { run: { font: FONTS[layout.font].word, size: layout.fontSize * 2 }, paragraph: { spacing: { line: Math.round(layout.lineHeight * 200), lineRule: LineRuleType.AUTO } } } } },
    sections: [
      // Portada a sangre, con la proporción de la imagen.
      ...(image
        ? [
            {
              properties: { page: { size: { width: twips(width), height: twips(coverH) }, margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 } } },
              children: [
                new Paragraph({
                  children: [
                    new ImageRun({
                      type: 'jpg',
                      data: image.bytes,
                      transformation: { width: px(width), height: px(coverH) },
                      altText: { name: 'Portada', title: 'Portada', description: `Portada de ${book.title}` },
                      floating: {
                        horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
                        verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
                      },
                    }),
                  ],
                }),
              ],
            },
          ]
        : []),
      {
        properties: { titlePage: true, page },
        footers: {
          default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] }),
          first: new Footer({ children: [new Paragraph('')] }),
        },
        children,
      },
    ],
  });
}

export const generateDocx = async (project: Project, design: ExportDesign = PLAIN): Promise<void> => {
  const book = requireContent(buildExportBook(project, { proposal: design.layout.proposal, images: design.images }));
  triggerDownload(await Packer.toBlob(buildDocx(book, design)), fileNameFor(book.title, 'docx'));
};

/* ----------------------------------------------------------------- EPUB -- */

/** Libro para lectores: sin la propuesta editorial, que es material interno. */
export const generateEpub = async (project: Project, design: ExportDesign = PLAIN): Promise<void> => {
  const full = buildExportBook(project, { proposal: false, images: design.images });
  const book = requireContent(full);
  const { buildEpub } = await import('./epub');
  triggerDownload(new Blob([buildEpub(book, { cover: design.cover }) as BlobPart], { type: 'application/epub+zip' }), fileNameFor(book.title, 'epub'));
};
