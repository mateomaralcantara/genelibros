// Composición del libro en Word según la maquetación elegida.

import {
  AlignmentType, Bookmark, BorderStyle, Document, DropCapType, Footer, FrameAnchorType, FrameWrap, Header, HeadingLevel, HorizontalPositionRelativeFrom, ImageRun, InternalHyperlink, LeaderType, LevelFormat,
  LineRuleType, MultiplePagesType, NumberFormat, PageNumber, PageReference, Paragraph, SectionType, Tab, TabStopType, TextRun, VerticalAlignSection, VerticalPositionRelativeFrom,
  type IPropertiesOptions, type ISectionOptions, type ParagraphChild,
} from 'docx';
import { CHAPTER_SCALE, DROP_RATIO, fontInfo, PAGE_SIZES, TOC_TITLES, type BookDesign, type FontKey } from '../src/lib/bookDesign';
import { chapterHeading, dropCapOf, headingBold, headingLine, labelScale, runningHeader, SCENE_TEXT, tocEntries, tocLabelAbove } from '../src/lib/bookLabels';
import { readJpeg } from './cover';
import type { ExportBook } from './exportBook';
import type { LoadedFonts } from './fontFiles';
import { parseBlocks, plain, type Run } from './markdownBlocks';
import { fitImage, PLAIN } from './pdfBook';

const SUBHEADING = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
const LANG: Record<string, string> = { es: 'es-ES', en: 'en-US', pt: 'pt-BR', fr: 'fr-FR' };
const END = 'fin_del_libro';

export type WordExtras = { fonts?: LoadedFonts; pageNumbers?: IPropertiesOptions['pageNumbers'] };

export function buildDocx(book: ExportBook, { cover, layout: l }: BookDesign = PLAIN, { fonts = {}, pageNumbers }: WordExtras = {}): Document {
  const twips = (pt: number) => Math.round(pt * 20);
  const half = (pt: number) => Math.round(pt * 2); // medios puntos, la unidad de letra de Word
  const px = (pt: number) => Math.round((pt * 96) / 72);
  const { width, height } = PAGE_SIZES[l.pageSize];
  const base = l.fontSize;
  const boxW = width - (l.marginInside + l.marginOutside) * 72;
  const boxH = height - (l.marginTop + l.marginBottom) * 72;
  const body = fontInfo(l.bodyFont).word;
  const head = fontInfo(l.headingFont).word;
  const bold = headingBold(l);
  const spaced = l.paragraphs === 'space';
  const alignment = l.justify ? AlignmentType.JUSTIFIED : undefined;
  const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT };
  // Altura exacta: la misma que en el PDF, sea cual sea la letra.
  const exact = (pt: number) => ({ line: twips(pt), lineRule: LineRuleType.EXACT });
  const lineH = base * l.lineHeight;
  const page = {
    size: { width: twips(width), height: twips(height) },
    // Word guarda el margen interior como «izquierdo» cuando los márgenes son enfrentados.
    margin: { top: twips(l.marginTop * 72), bottom: twips(l.marginBottom * 72), left: twips(l.marginInside * 72), right: twips(l.marginOutside * 72), header: twips(l.marginTop * 72 * 0.45), footer: twips(l.marginBottom * 72 * 0.4) },
  };
  const right = l.chapterStart === 'right' ? SectionType.ODD_PAGE : SectionType.NEXT_PAGE;
  /** Hueco de altura fija: el «espacio antes» se pierde al principio de una página en algunos programas. */
  const gap = (pt: number) => (pt > 0 ? [new Paragraph({ spacing: exact(pt), keepNext: true, children: [] })] : []);
  const runs = (list: Run[], extra: { italics?: boolean } = {}) => list.map((r) => new TextRun({ text: r.text, bold: r.bold, italics: r.italic, ...extra }));

  /* Encabezados y números de página */
  const folio = Math.max(8, Math.min(base * 0.85, 11));
  const total = () => new PageReference(END);
  const numberRuns = (counted: boolean): ParagraphChild[] => {
    const size = half(folio);
    const n = new TextRun({ children: [PageNumber.CURRENT], size });
    const text = (t: string) => new TextRun({ text: t, size });
    switch (l.numberFormat) {
      case 'dashes': return [text('— '), n, text(' —')];
      case 'dots': return [text('· '), n, text(' ·')];
      case 'brackets': return [text('[ '), n, text(' ]')];
      case 'page': return [text('Página '), n];
      case 'total': return counted ? [n, text(' de '), total()] : [n];
      default: return [n];
    }
  };
  const footerWith = (left: boolean, counted: boolean, centered: boolean) =>
    new Footer({ children: [new Paragraph({ style: 'Folio', alignment: centered ? AlignmentType.CENTER : left && l.mirror ? AlignmentType.LEFT : AlignmentType.RIGHT, children: numberRuns(counted) })] });
  const none = () => new Footer({ children: [new Paragraph('')] });
  const headerWith = (left: boolean, chapter: string, numbered: boolean) => {
    const text = runningHeader(left, book.title, chapter, l);
    const outerLeft = left && l.mirror;
    const label = new TextRun({ text: text.length > 60 ? `${text.slice(0, 58).trimEnd()}…` : text, italics: true, size: half(folio) });
    const tab = new TextRun({ children: [new Tab()] });
    return new Header({
      children: [
        new Paragraph({
          style: 'Folio',
          tabStops: [{ type: TabStopType.CENTER, position: twips(boxW / 2) }, { type: TabStopType.RIGHT, position: twips(boxW) }],
          border: l.headerRule && text ? { bottom: { style: BorderStyle.SINGLE, size: 4, space: 3, color: '000000' } } : undefined,
          children: outerLeft ? [...(numbered ? numberRuns(true) : []), tab, label] : [tab, label, ...(numbered ? [tab, ...numberRuns(true)] : [])],
        }),
      ],
    });
  };
  const showFront = l.numberPosition !== 'none' && l.numberFrom !== 'body';
  const showBody = l.numberPosition !== 'none';
  const centered = l.numberPosition !== 'bottom-outside';
  const marks = (chapter: string | null): Pick<ISectionOptions, 'headers' | 'footers'> => {
    const isBody = chapter !== null;
    const shown = isBody ? showBody : showFront;
    const onTop = isBody && l.numberPosition === 'top-outside';
    const opening = shown && l.numberOnOpening;
    return {
      headers: isBody && (l.header !== 'none' || (onTop && shown))
        ? { default: headerWith(false, chapter, onTop && shown), even: headerWith(true, chapter, onTop && shown), first: new Header({ children: [new Paragraph('')] }) }
        : { default: new Header({ children: [new Paragraph('')] }), even: new Header({ children: [new Paragraph('')] }), first: new Header({ children: [new Paragraph('')] }) },
      footers: {
        default: shown && !onTop ? footerWith(false, isBody, centered) : none(),
        even: shown && !onTop ? footerWith(true, isBody, centered) : none(),
        first: opening ? footerWith(false, isBody, centered) : none(),
      },
    };
  };

  /* Páginas iniciales */
  const sections: ISectionOptions[] = [];
  const image = cover ? readJpeg(cover) : null;
  if (image) {
    // Portada a sangre, con la proporción de la imagen.
    const coverH = (width * image.height) / image.width;
    sections.push({
      // Página 0: la de título sigue siendo la 1, a la derecha.
      properties: { page: { size: { width: twips(width), height: twips(coverH) }, margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0 }, pageNumbers: { start: 0 } } },
      children: [
        new Paragraph({
          children: [
            new ImageRun({
              type: 'jpg',
              data: image.bytes,
              transformation: { width: px(width), height: px(coverH) },
              altText: { name: 'Portada', title: 'Portada', description: `Portada de ${book.title}` },
              floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 } },
            }),
          ],
        }),
      ],
    });
  }
  const frontFormat = l.numberFrom === 'all' ? NumberFormat.DECIMAL : NumberFormat.LOWER_ROMAN;
  const plainMarks = { headers: { default: new Header({ children: [new Paragraph('')] }) }, footers: { default: none() } };
  const titleAlign = l.template || l.chapterAlign !== 'left' ? AlignmentType.CENTER : AlignmentType.LEFT;
  sections.push({
    properties: { type: SectionType.NEXT_PAGE, page: { ...page, pageNumbers: { start: 1, formatType: frontFormat } } },
    ...plainMarks,
    children: [
      ...gap(height / 3 - l.marginTop * 72),
      new Paragraph({ heading: HeadingLevel.TITLE, alignment: titleAlign, spacing: { after: twips(base * 1.5), line: 288, lineRule: LineRuleType.AUTO }, children: [new TextRun({ text: book.title, bold, font: head, size: half((26 * base) / 11) })] }),
      ...(l.author ? [new Paragraph({ alignment: titleAlign, children: [new TextRun({ text: l.author, size: half(base * 1.25) })] })] : []),
    ],
  });
  if (l.legal.trim()) {
    sections.push({
      properties: { type: SectionType.NEXT_PAGE, verticalAlign: VerticalAlignSection.BOTTOM, page: { ...page, pageNumbers: { formatType: frontFormat } } },
      ...plainMarks,
      children: l.legal.trim().split(/\n+/).map((t) => new Paragraph({ spacing: { ...exact(base * 0.8 * 1.35), after: twips(base * 0.4) }, children: [new TextRun({ text: t, size: half(base * 0.8) })] })),
    });
  }
  if (l.dedication.trim()) {
    sections.push({
      properties: { type: l.mirror ? SectionType.ODD_PAGE : SectionType.NEXT_PAGE, page: { ...page, pageNumbers: { formatType: frontFormat } } },
      ...plainMarks,
      children: [...gap(height / 3 - l.marginTop * 72), ...l.dedication.trim().split(/\n+/).map((t) => new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: t, italics: true, size: half(base * 1.1) })] }))],
    });
  }

  /* Índice: cada fila enlaza con su título y Word puede actualizar el número. */
  const entries = tocEntries(book, l);
  const anchorOf = (section: number, block?: number) => `sec_${section}${block === undefined ? '' : `_${block}`}`;
  if (entries.length) {
    const center = l.tocStyle === 'centered';
    const rightTab = { type: TabStopType.RIGHT, position: twips(boxW), leader: l.tocStyle === 'dots' ? LeaderType.DOT : undefined };
    const rows = entries.map((e, i) => {
      const sub = e.depth > 0;
      const strong = l.tocStyle === 'modern' && !sub;
      const size = half((l.tocStyle === 'modern' ? base * 1.05 : base) * (sub ? 0.92 : 1));
      const anchor = anchorOf(e.section, e.block);
      const number = new PageReference(anchor);
      const tab = new TextRun({ children: [new Tab()], size });
      const above = strong ? tocLabelAbove(e) : '';
      const text = new TextRun({ text: above ? e.title : e.text, size, bold: strong, font: strong ? head : body });
      const small = above ? [new TextRun({ text: above, size: half(base * 0.84) }), new TextRun({ break: 1, text: '', size })] : [];
      const numberCol = twips(base * 3);
      const children: ParagraphChild[] = l.tocStyle === 'left' ? [number, tab, text] : center ? [text, new TextRun({ break: 1, text: '' }), number] : [...small, text, tab, number];
      return new Paragraph({
        style: sub ? 'Indice2' : 'Indice1',
        alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT,
        keepNext: !sub && l.tocDepth === 'sections',
        keepLines: true,
        tabStops: l.tocStyle === 'left' ? [{ type: TabStopType.LEFT, position: numberCol + (sub ? twips(base) : 0) }] : center ? [] : [rightTab],
        indent: l.tocStyle === 'left' ? { left: numberCol + (sub ? twips(base) : 0), hanging: numberCol + (sub ? twips(base) : 0) } : center ? undefined : { left: sub ? twips(base * 1.4) : 0, right: l.tocStyle === 'lines' ? 0 : twips(base * 2.5) },
        spacing: { line: 276, lineRule: LineRuleType.AUTO, before: !sub && entries[i - 1]?.depth ? twips(base * 0.7) : 0, after: twips(base * (sub ? 0.2 : { dots: 0.35, clean: 0.5, lines: 0.5, left: 0.55, modern: 0.75, centered: 0.75, none: 0 }[l.tocStyle])) },
        border: l.tocStyle === 'lines' ? { bottom: { style: BorderStyle.SINGLE, size: 2, space: 3, color: '000000' }, between: { style: BorderStyle.SINGLE, size: 2, space: 3, color: '000000' } } : undefined,
        children: [new InternalHyperlink({ anchor, children })],
      });
    });
    sections.push({
      properties: { type: right, titlePage: true, page: { ...page, pageNumbers: { formatType: frontFormat } } },
      ...marks(null),
      children: [
        new Paragraph({ alignment: center ? AlignmentType.CENTER : l.template ? ALIGN[l.chapterAlign] : undefined, spacing: { after: twips(base * 1.6) }, children: [new TextRun({ text: TOC_TITLES[l.tocTitle], bold, font: head, size: half(base * 1.65) })] }),
        ...rows,
      ],
    });
  }

  /* Capítulos: una sección cada uno, con su propio encabezado. */
  book.sections.forEach((section, index) => {
    const children: Paragraph[] = [];
    const h = chapterHeading(section, l);
    if (section.heading) {
      const size = (base * 1.65 * CHAPTER_SCALE[l.chapterSize]) / CHAPTER_SCALE.medium;
      const run = (text: string, pt: number, breakBefore = false) => new TextRun({ text, bold, font: head, size: half(pt), ...(breakBefore ? { break: 1 } : {}) });
      const inline = l.chapterStyle === 'inline' || !h.label || !h.title;
      const line = { style: BorderStyle.SINGLE, size: 6, space: 8, color: '000000' };
      const short = twips(Math.max(0, boxW - 90));
      const after = twips(base * (l.chapterDrop === 'none' ? 1.3 : 2.4));
      children.push(
        ...gap(height * DROP_RATIO[l.chapterDrop]),
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: ALIGN[l.chapterAlign],
          keepNext: true,
          border: l.chapterStyle === 'framed' ? { top: line, bottom: line } : undefined,
          spacing: { after: l.chapterStyle === 'ruled' ? 0 : after, line: 252, lineRule: LineRuleType.AUTO },
          children: [new Bookmark({ id: anchorOf(index), children: inline ? [run(headingLine(h), size)] : [run(h.label, size * labelScale(h.label, l)), run(h.title, size, true)] })],
        })
      );
      if (l.chapterStyle === 'ruled') {
        const indent = l.chapterAlign === 'left' ? { right: short } : l.chapterAlign === 'right' ? { left: short } : { left: Math.round(short / 2), right: Math.round(short / 2) };
        children.push(new Paragraph({ indent, keepNext: true, spacing: { ...exact(base * 0.9), after }, border: { bottom: { ...line, space: 1 } }, children: [] }));
      }
    }
    for (const item of section.images ?? []) {
      const jpeg = readJpeg(item.image);
      const box = fitImage(jpeg, boxW, boxH / 2);
      const alt = item.caption || 'Ilustración';
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: Boolean(item.caption),
          spacing: { line: 240, lineRule: LineRuleType.AUTO, after: 80 },
          children: [new ImageRun({ type: 'jpg', data: jpeg.bytes, transformation: { width: px(box.width), height: px(box.height) }, altText: { name: alt, title: alt, description: alt } })],
        })
      );
      if (item.caption) children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [new TextRun({ text: item.caption, italics: true, size: half(base * 0.85) })] }));
    }
    let fresh = true;
    let capital = l.dropCap && Boolean(section.heading);
    parseBlocks(section.markdown).forEach((block, at) => {
      if (block.type === 'rule') {
        const line = l.sceneBreak === 'line';
        const side = twips(boxW / 2 - 24);
        children.push(
          line
            ? new Paragraph({ indent: { left: side, right: side }, spacing: { ...exact(lineH), after: twips(lineH) }, border: { bottom: { style: BorderStyle.SINGLE, size: 5, space: 1, color: '000000' } }, children: [] })
            : new Paragraph({ alignment: AlignmentType.CENTER, spacing: SCENE_TEXT[l.sceneBreak] ? { before: twips(lineH * 0.6), after: twips(lineH * 0.6) } : undefined, children: [new TextRun(SCENE_TEXT[l.sceneBreak])] })
        );
        fresh = true;
      } else if (block.type === 'heading') {
        const size = half((base * (block.level <= 2 ? 14 : 12)) / 11);
        const content = [new TextRun({ text: plain(block.runs).trim(), bold: true, font: head, size })];
        children.push(new Paragraph({ children: l.tocDepth === 'sections' && block.level <= 2 ? [new Bookmark({ id: anchorOf(index, at), children: content })] : content, heading: SUBHEADING[block.level - 1], keepNext: true, spacing: { before: twips(base * 0.9), after: twips(base * 0.5), line: 264, lineRule: LineRuleType.AUTO } }));
        fresh = true;
      } else if (block.type === 'item') {
        const after = twips(base * (spaced ? 0.35 : 0.15));
        const left = twips(base * (1.6 + block.depth * 1.4));
        const indent = { left, hanging: twips(base * 1.3) };
        children.push(
          block.marker === '•'
            ? new Paragraph({ children: runs(block.runs), alignment, indent, numbering: { reference: 'vinetas', level: Math.min(block.depth, 4) }, spacing: { after } })
            : new Paragraph({ children: [new TextRun({ children: [block.marker, new Tab()] }), ...runs(block.runs)], alignment, indent, tabStops: [{ type: TabStopType.LEFT, position: left }], spacing: { after } })
        );
        fresh = true;
      } else if (block.type === 'quote') {
        children.push(new Paragraph({ children: runs(block.runs, { italics: true }), alignment, indent: { left: twips(base * 2) }, spacing: { before: spaced ? 0 : twips(base * 0.5), after: twips(base * 0.7) } }));
        fresh = true;
      } else {
        const text = plain(block.runs).trim();
        if (!text) return;
        // Tres líneas llenas como mínimo; si no, la letra capital quedaría colgando.
        const cut = capital && text.length > (boxW / (base * 0.45)) * 2.6 ? dropCapOf(block.runs) : null;
        if (cut) {
          children.push(
            new Paragraph({
              frame: { type: 'absolute', dropCap: DropCapType.DROP, lines: 3, wrap: FrameWrap.AROUND, anchor: { horizontal: FrameAnchorType.TEXT, vertical: FrameAnchorType.TEXT }, position: { x: 0, y: 0 }, space: { horizontal: twips(base * 0.35), vertical: 0 } },
              keepNext: true,
              spacing: exact(lineH * 3),
              children: [new TextRun({ text: cut.letter, bold, font: head, size: half((2 * lineH + 0.66 * base) / 0.69), position: `${-Number((base * 0.35).toFixed(1))}pt` })],
            })
          );
        }
        children.push(new Paragraph({ children: runs(cut ? cut.rest : block.runs), alignment, indent: spaced || fresh ? undefined : { firstLine: twips(base * 1.4) }, spacing: { after: spaced ? twips(base * 0.72) : 0 } }));
        capital = false;
        fresh = false;
      }
    });
    const lastOne = index === book.sections.length - 1;
    if (lastOne) children.push(new Paragraph({ spacing: exact(1), children: [new Bookmark({ id: END, children: [new TextRun({ text: '', size: 2 })] })] }));
    const restart = index === 0 && l.numberFrom !== 'all';
    sections.push({
      properties: {
        type: restart && l.mirror ? SectionType.ODD_PAGE : right,
        titlePage: Boolean(section.heading),
        page: { ...page, pageNumbers: { ...(restart ? { start: 1 } : {}), formatType: NumberFormat.DECIMAL } },
      },
      ...marks(h.title || h.label),
      children,
    });
  });

  const embed = ([l.bodyFont, l.headingFont] as FontKey[]).filter((k, i, all) => all.indexOf(k) === i && fonts[k]?.normal);
  const small = (id: string, size: number) => ({ id, name: id, basedOn: 'Normal', run: { size: half(size) } });
  const tocBase = l.tocStyle === 'modern' ? base * 1.05 : base;
  return new Document({
    title: book.title,
    ...(l.author ? { creator: l.author } : {}),
    numbering: { config: [{ reference: 'vinetas', levels: [0, 1, 2, 3, 4].map((level) => ({ level, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { run: { font: body } } })) }] },
    styles: {
      paragraphStyles: [small('Folio', folio), small('Indice1', tocBase), small('Indice2', tocBase * 0.92)],
      default: {
        ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`heading${n}`, { run: { color: '000000' } }])),
        document: { run: { font: body, size: half(base), language: { value: LANG[book.lang ?? 'es'] ?? 'es-ES' } }, paragraph: { spacing: exact(lineH) } },
      },
    },
    fonts: embed.map((k) => ({ name: fontInfo(k).word, data: fonts[k]!.normal as Buffer, bold: fonts[k]!.bold as Buffer | undefined, italic: fonts[k]!.italic as Buffer | undefined, boldItalic: fonts[k]!.bolditalic as Buffer | undefined })),
    hyphenation: l.hyphenate ? { autoHyphenation: true, consecutiveHyphenLimit: 2, doNotHyphenateCaps: true } : undefined,
    evenAndOddHeaderAndFooters: l.mirror,
    multiplePages: l.mirror ? { type: MultiplePagesType.MIRROR_MARGINS } : undefined,
    pageNumbers,
    sections,
  });
}
