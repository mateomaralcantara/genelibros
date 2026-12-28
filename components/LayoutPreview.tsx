// Vista previa de una página del libro con la maquetación elegida.

import React, { useEffect } from "react";
import { CHAPTER_SCALE, DROP_RATIO, FONTS, PAGE_SIZES, TOC_TITLES, type BookLayout } from "../src/lib/bookDesign";
import { chapterHeading, headingBold, headingLine, labelScale, pageNumberText, runningHeader, SCENE_TEXT, tocLabelAbove, type TocEntry } from "../src/lib/bookLabels";
import { showFont } from "../utils/fontFiles";

export const VIEWS = { chapter: "Inicio de capítulo", page: "Página interior", toc: "Índice" } as const;
export type View = keyof typeof VIEWS;

const TEXT = [
  "Había en aquella casa un silencio antiguo, de los que se heredan con los muebles. Nadie lo nombraba, pero todos caminaban a su alrededor con cuidado, como si pudiera romperse en cualquier momento.",
  "—No abras esa puerta —dijo Elena—. Tu abuelo la cerró el día de la tormenta y desde entonces nadie se ha atrevido a tocarla.",
  "La responsabilidad, comprendió entonces, no era una carga que se aceptaba con solemnidad, sino una costumbre silenciosa: levantarse, encender la lámpara y sostener la mirada de quienes esperaban una explicación.",
  "Afuera llovía. El agua bajaba por las canaletas con la paciencia de quien no espera ser escuchado.",
];
const CHAPTERS = [
  { heading: "Introducción", page: 1, subs: [] },
  { heading: "", number: 1, ownTitle: "La puerta cerrada", page: 5, subs: [["El silencio", 7], ["La lámpara", 12]] },
  { heading: "", number: 2, ownTitle: "El peso de la herencia", page: 21, subs: [["Las cuentas", 24], ["Una carta", 30]] },
  { heading: "", number: 3, ownTitle: "Lo que quedó", page: 39, subs: [["La tormenta", 43]] },
  { heading: "", number: 4, ownTitle: "Volver a casa", page: 58, subs: [["El regreso", 61]] },
] as const;

const LayoutPreview: React.FC<{ layout: BookLayout; view: View; width: number; title: string }> = ({ layout: l, view, width, title }) => {
  useEffect(() => {
    showFont(l.bodyFont);
    showFont(l.headingFont);
  }, [l.bodyFont, l.headingFont]);
  const page = PAGE_SIZES[l.pageSize];
  const zoom = width / page.width;
  const inch = 72 * zoom;
  const left = view === "page"; // la interior se muestra como página izquierda
  const inner = l.marginInside * inch;
  const outer = l.marginOutside * inch;
  const flip = left && l.mirror;
  const headFont: React.CSSProperties = { fontFamily: FONTS[l.headingFont].css, fontWeight: headingBold(l) ? 700 : 400, lineHeight: 1.2 };
  const folio = (Math.max(8, Math.min(l.fontSize * 0.85, 11)) / l.fontSize) * 1;
  const spaced = l.paragraphs === "space";

  const paragraph = (text: string, i: number, first = false) => (
    <p key={i} style={{ marginBottom: spaced ? "0.72em" : 0, textIndent: spaced || first ? 0 : "1.4em" }}>{text}</p>
  );
  const scene =
    l.sceneBreak === "line" ? <div style={{ width: 48 * zoom, borderTop: "1px solid", margin: `${l.lineHeight}em auto` }} /> : <div style={{ textAlign: "center", height: `${l.lineHeight * 2}em`, lineHeight: `${l.lineHeight * 2}em`, whiteSpace: "pre" }}>{SCENE_TEXT[l.sceneBreak]}</div>;

  const heading = () => {
    const h = chapterHeading({ heading: "", number: 1, ownTitle: "La puerta cerrada" }, l);
    const size = (1.65 * CHAPTER_SCALE[l.chapterSize]) / CHAPTER_SCALE.medium;
    const framed = l.chapterStyle === "framed";
    return (
      <div style={{ ...headFont, textAlign: l.chapterAlign, marginTop: page.height * DROP_RATIO[l.chapterDrop] * zoom, marginBottom: l.chapterDrop === "none" ? "1.3em" : "2.4em", ...(framed ? { borderBlock: "1px solid", paddingBlock: "0.9em" } : {}) }}>
        {l.chapterStyle === "inline" ? (
          <div style={{ fontSize: `${size}em` }}>{headingLine(h)}</div>
        ) : (
          <>
            {h.label && <div style={{ fontSize: `${size * labelScale(h.label, l)}em`, marginBottom: `${0.25 / labelScale(h.label, l)}em` }}>{h.label}</div>}
            <div style={{ fontSize: `${size}em` }}>{h.title}</div>
          </>
        )}
        {l.chapterStyle === "ruled" && <div style={{ width: 90 * zoom, borderTop: "1px solid", marginTop: "0.8em", marginLeft: l.chapterAlign === "left" ? 0 : "auto", marginRight: l.chapterAlign === "right" ? 0 : "auto" }} />}
      </div>
    );
  };

  const toc = () => {
    const row = (entry: Pick<TocEntry, "depth" | "label" | "title" | "text">, number: number, key: string) => {
      const sub = entry.depth > 0;
      const strong = l.tocStyle === "modern" && !sub;
      const above = strong ? tocLabelAbove(entry as TocEntry) : "";
      const font: React.CSSProperties = strong ? { fontFamily: FONTS[l.headingFont].css, fontWeight: 700 } : {};
      const size = (l.tocStyle === "modern" ? 1.05 : 1) * (sub ? 0.92 : 1);
      if (l.tocStyle === "centered") return <div key={key} style={{ textAlign: "center", marginBottom: "0.8em", fontSize: `${size}em` }}>{entry.text}<div style={{ fontStyle: "italic" }}>{number}</div></div>;
      return (
        <div key={key} style={{ fontSize: `${size}em`, marginBottom: sub ? "0.25em" : "0.55em", paddingLeft: sub ? "1.4em" : 0, ...(l.tocStyle === "lines" ? { borderBottom: "1px solid #9ca3af", paddingBottom: "0.25em" } : {}) }}>
          {above && <div style={{ fontSize: "0.8em" }}>{above}</div>}
          <div style={{ display: "flex", gap: "0.5em", alignItems: "baseline", ...font }}>
            {l.tocStyle === "left" && <span style={{ width: "2em", textAlign: "right" }}>{number}</span>}
            <span style={{ paddingLeft: l.tocStyle === "left" ? "0.5em" : 0 }}>{above ? entry.title : entry.text}</span>
            <span style={{ flex: 1, borderBottom: l.tocStyle === "dots" ? "1px dotted" : undefined }} />
            {l.tocStyle !== "left" && <span>{number}</span>}
          </div>
        </div>
      );
    };
    return (
      <>
        <div style={{ ...headFont, fontSize: "1.65em", marginBottom: "1.2em", textAlign: l.tocStyle === "centered" ? "center" : l.chapterAlign }}>{TOC_TITLES[l.tocTitle]}</div>
        {CHAPTERS.flatMap((c) => {
          const h = chapterHeading(c, { ...l, chapterCaps: false });
          return [
            row({ depth: 0, label: h.title ? h.label : "", title: h.title || h.label, text: headingLine(h) }, c.page, c.heading || c.page.toString()),
            ...(l.tocDepth === "sections" ? c.subs.map(([text, n]) => row({ depth: 1, label: "", title: text, text }, n, text)) : []),
          ];
        })}
      </>
    );
  };

  const numberAt = l.numberPosition === "none" ? null : view === "page" ? l.numberPosition : l.numberOnOpening ? (l.numberPosition === "top-outside" ? "bottom-center" : l.numberPosition) : null;
  const label = view === "toc" ? (l.numberFrom === "roman" ? "v" : l.numberFrom === "all" ? "5" : "") : view === "page" ? "12" : "11";
  const bar = (top: boolean): React.CSSProperties => ({ position: "absolute", left: flip ? outer : inner, right: flip ? inner : outer, fontSize: `${folio}em`, lineHeight: 1, ...(top ? { top: l.marginTop * inch * 0.5 } : { bottom: l.marginBottom * inch * 0.45 }) });
  const outside = left && l.mirror ? "left" : "right";
  const header = view === "page" ? runningHeader(left, title, "La puerta cerrada", l) : "";

  return (
    <div lang="es" className="relative shrink-0 overflow-hidden bg-white text-black shadow-xl" style={{ width, height: page.height * zoom, fontFamily: FONTS[l.bodyFont].css, fontSize: l.fontSize * zoom, lineHeight: l.lineHeight }}>
      {(header || numberAt === "top-outside") && (
        <div style={{ ...bar(true), textAlign: "center", ...(l.headerRule && header ? { borderBottom: "1px solid", paddingBottom: "0.4em" } : {}) }}>
          <span style={{ fontStyle: "italic", display: "inline-block", maxWidth: "78%", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis", verticalAlign: "bottom", minHeight: "1em" }}>{header}</span>
          {numberAt === "top-outside" && <span style={{ position: "absolute", top: 0, [outside]: 0 }}>{pageNumberText(label, "240", l)}</span>}
        </div>
      )}
      <div
        className="absolute overflow-hidden"
        style={{ top: l.marginTop * inch, bottom: l.marginBottom * inch, left: flip ? outer : inner, right: flip ? inner : outer, textAlign: l.justify ? "justify" : "left", hyphens: l.hyphenate ? "auto" : "manual" }}
      >
        {view === "toc" ? (
          l.tocStyle === "none" ? <p style={{ textAlign: "center", marginTop: "40%" }}>Sin índice</p> : toc()
        ) : view === "chapter" ? (
          <>
            {heading()}
            {l.dropCap ? (
              <p style={{ marginBottom: spaced ? "0.72em" : 0 }}>
                <span style={{ ...headFont, float: "left", fontSize: `${l.lineHeight * 2.95 + 0.55}em`, lineHeight: 0.78, paddingRight: "0.06em", paddingTop: "0.04em" }}>H</span>
                {TEXT[0].slice(1)}
              </p>
            ) : paragraph(TEXT[0], 0, true)}
            {[1, 2, 3, 0, 1, 2, 3].map((n, i) => paragraph(TEXT[n], i + 1))}
          </>
        ) : (
          <>
            {[2, 1, 3].map((n, i) => paragraph(TEXT[n], i))}
            {scene}
            {paragraph(TEXT[0], 10, true)}
            {[1, 2, 3, 0, 1, 2, 3, 0].map((n, i) => paragraph(TEXT[n], i + 11))}
          </>
        )}
      </div>
      {numberAt && numberAt !== "top-outside" && <div style={{ ...bar(false), textAlign: numberAt === "bottom-center" ? "center" : outside }}>{pageNumberText(label, "240", l)}</div>}
    </div>
  );
};

export default React.memo(LayoutPreview);
