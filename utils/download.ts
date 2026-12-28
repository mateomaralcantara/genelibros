// Exportación del libro a PDF, Word y EPUB.
// Este módulo y sus librerías (jspdf, docx) se cargan solo al exportar
// (import() dinámico desde BookViewer).

import { jsPDF } from 'jspdf';
import { AlignmentType, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, TextRun } from 'docx';
import type { Project } from '../types';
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

/** PDF A4 con texto real: portada, índice con enlaces, marcadores y número de página. */
export function buildPdf(book: ExportBook): jsPDF {
  const pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'a4', compress: true });
  pdf.setProperties({ title: book.title });
  pdf.setLanguage((book.lang ?? 'es') as 'es');
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 64;
  let y = margin;

  type Style = 'normal' | 'bold' | 'italic';
  const write = (text: string, size: number, style: Style, gapAfter: number, indent = 0, marker = '') => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    const lineH = size * 1.4;
    const lines = pdf.splitTextToSize(pdfText(text), pageW - margin * 2 - indent) as string[];
    lines.forEach((line, i) => {
      if (y + lineH > pageH - margin) {
        pdf.addPage();
        y = margin;
      }
      if (i === 0 && marker) pdf.text(pdfText(marker), margin + indent - 16, y + size);
      pdf.text(line, margin + indent, y + size);
      y += lineH;
    });
    y += gapAfter;
  };

  // Portada
  y = pageH / 3;
  write(book.title, 26, 'bold', 0);

  // Índice: se reservan las páginas y se rellena al conocer los números.
  const titled = book.sections.filter((s) => s.heading);
  const perPage = Math.floor((pageH - margin * 2 - 40) / TOC_LINE);
  const tocPages = titled.length > 1 ? Math.ceil(titled.length / perPage) : 0;
  for (let i = 0; i < tocPages; i += 1) pdf.addPage();
  const entries: Array<{ title: string; page: number }> = [];

  for (const section of book.sections) {
    pdf.addPage();
    y = margin;
    if (section.heading) {
      const pageNumber = pdf.getNumberOfPages();
      entries.push({ title: section.heading, page: pageNumber });
      pdf.outline.add(null, section.heading, { pageNumber });
      write(section.heading, 18, 'bold', 14);
    }
    for (const block of parseBlocks(section.markdown)) {
      if (block.type === 'rule') {
        y += 14;
        continue;
      }
      const text = plain(block.runs).trim();
      if (!text) continue;
      if (block.type === 'heading') {
        const size = block.level <= 2 ? 14 : 12;
        y += 6;
        // Un subtítulo nunca queda solo al pie de la página.
        if (y + size * 1.4 + 40 > pageH - margin) {
          pdf.addPage();
          y = margin;
        }
        write(text, size, 'bold', 6);
      } else if (block.type === 'item') write(text, 11, 'normal', 4, 18 + block.depth * 16, block.marker);
      else if (block.type === 'quote') write(text, 11, 'italic', 8, 24);
      else write(text, 11, block.runs.every((r) => r.bold || !r.text.trim()) ? 'bold' : 'normal', 8);
    }
  }

  for (let i = 0; i < tocPages; i += 1) {
    pdf.setPage(2 + i);
    y = margin;
    if (i === 0) write('Índice', 18, 'bold', 0);
    y = margin + 40;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(11);
    for (const entry of entries.slice(i * perPage, (i + 1) * perPage)) {
      const lines = pdf.splitTextToSize(pdfText(entry.title), pageW - margin * 2 - 50) as string[];
      pdf.textWithLink(lines.length > 1 ? `${lines[0].trimEnd()}\x85` : lines[0], margin, y + 11, { pageNumber: entry.page });
      pdf.text(String(entry.page), pageW - margin, y + 11, { align: 'right' });
      y += TOC_LINE;
    }
  }

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  for (let n = 2; n <= pdf.getNumberOfPages(); n += 1) {
    pdf.setPage(n);
    pdf.text(String(n), pageW / 2, pageH - margin / 2, { align: 'center' });
  }
  return pdf;
}

function requireContent(book: ExportBook): ExportBook {
  if (!book.sections.length) throw new Error('El libro aún no tiene contenido para exportar.');
  return book;
}

export const generatePdf = async (project: Project): Promise<void> => {
  const book = requireContent(buildExportBook(project));
  buildPdf(book).save(fileNameFor(book.title, 'pdf'));
};

/* ----------------------------------------------------------------- Word -- */

const textRuns = (runs: Run[]) => runs.map((r) => new TextRun({ text: r.text, bold: r.bold, italics: r.italic }));
const SUBHEADING = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

export function buildDocx(book: ExportBook): Document {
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
    for (const block of parseBlocks(section.markdown)) {
      if (block.type === 'rule') children.push(new Paragraph({ children: [new TextRun('* * *')], alignment: AlignmentType.CENTER, spacing: { before: 160, after: 160 } }));
      else if (block.type === 'heading') children.push(new Paragraph({ children: textRuns(block.runs), heading: SUBHEADING[block.level - 1], keepNext: true, spacing: { before: 240, after: 120 } }));
      else if (block.type === 'item') {
        const indent = { left: 360 * (block.depth + 1), hanging: 280 };
        children.push(
          block.marker === '•'
            ? new Paragraph({ children: textRuns(block.runs), bullet: { level: block.depth }, spacing: { after: 80 } })
            : new Paragraph({ children: [new TextRun(`${block.marker} `), ...textRuns(block.runs)], indent, spacing: { after: 80 } })
        );
      } else children.push(new Paragraph({ children: textRuns(block.runs), indent: block.type === 'quote' ? { left: 560 } : undefined, spacing: { after: 160 } }));
    }
  }

  return new Document({
    title: book.title,
    sections: [
      {
        properties: { titlePage: true },
        footers: {
          default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] }),
          first: new Footer({ children: [new Paragraph('')] }),
        },
        children,
      },
    ],
  });
}

export const generateDocx = async (project: Project): Promise<void> => {
  const book = requireContent(buildExportBook(project));
  triggerDownload(await Packer.toBlob(buildDocx(book)), fileNameFor(book.title, 'docx'));
};

/* ----------------------------------------------------------------- EPUB -- */

/** Libro para lectores: sin la propuesta editorial, que es material interno. */
export const generateEpub = async (project: Project): Promise<void> => {
  const full = buildExportBook(project, { proposal: false });
  const book = requireContent(full);
  const { buildEpub } = await import('./epub');
  triggerDownload(new Blob([buildEpub(book) as BlobPart], { type: 'application/epub+zip' }), fileNameFor(book.title, 'epub'));
};
