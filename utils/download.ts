// Exportación del libro a PDF, Word y EPUB.
// Este módulo y sus librerías (jspdf, docx) se cargan solo al exportar
// (import() dinámico desde BookViewer).

import { Packer } from 'docx';
import type { BookDesign, BookImage } from '../src/lib/bookDesign';
import type { Project } from '../types';
import { buildExportBook, fileNameFor, triggerDownload, type ExportBook } from './exportBook';
import { buildPdf, PLAIN } from './pdfBook';
import { buildDocx } from './wordBook';

export { buildExportBook, fileNameFor, markdownToText, type ExportBook, type ExportSection } from './exportBook';
export { buildPdf } from './pdfBook';
export { pdfText } from './pdfText';
export { buildDocx } from './wordBook';

type ExportDesign = BookDesign & { images?: BookImage[] };

function requireContent(book: ExportBook): ExportBook {
  if (!book.sections.length) throw new Error('El libro aún no tiene contenido para exportar.');
  return book;
}

const fontsOf = async ({ layout }: BookDesign) => (await import('./fontFiles')).loadFonts([layout.bodyFont, layout.headingFont]);

export const generatePdf = async (project: Project, design: ExportDesign = PLAIN): Promise<void> => {
  const book = requireContent(buildExportBook(project, { proposal: design.layout.proposal, images: design.images }));
  const [fonts, hyphenate] = await Promise.all([fontsOf(design), design.layout.hyphenate ? import('./hyphenate').then((m) => m.loadHyphenation(book.lang)) : undefined]);
  buildPdf(book, design, { fonts, hyphenate }).save(fileNameFor(book.title, 'pdf'));
};

export const generateDocx = async (project: Project, design: ExportDesign = PLAIN): Promise<void> => {
  const book = requireContent(buildExportBook(project, { proposal: design.layout.proposal, images: design.images }));
  // Escribe ya los números de página del índice; sin esto Word pediría actualizarlos al abrir.
  const [fonts, { estimatePageNumbersWith }] = await Promise.all([fontsOf(design), import('docx/layout')]);
  triggerDownload(await Packer.toBlob(buildDocx(book, design, { fonts, pageNumbers: estimatePageNumbersWith({ guess: true }) })), fileNameFor(book.title, 'docx'));
};

/** Libro para lectores: sin la propuesta editorial, que es material interno. */
export const generateEpub = async (project: Project, design: ExportDesign = PLAIN): Promise<void> => {
  const full = buildExportBook(project, { proposal: false, images: design.images });
  const book = requireContent(full);
  const { buildEpub } = await import('./epub');
  triggerDownload(new Blob([buildEpub(book, { cover: design.cover }) as BlobPart], { type: 'application/epub+zip' }), fileNameFor(book.title, 'epub'));
};
