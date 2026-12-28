// Plantillas de maquetación listas para imprimir. Los márgenes interiores
// (0,75 pulg. o más) sirven para lomos de hasta unas 700 páginas.

import { DEFAULT_LAYOUT, type BookLayout } from "./bookDesign";

export type LayoutTemplate = { id: string; name: string; use: string; layout: BookLayout };

/** Base común de un libro impreso profesional. */
const PRINT: BookLayout = {
  ...DEFAULT_LAYOUT,
  pageSize: "6x9",
  marginTop: 0.8,
  marginBottom: 0.8,
  marginInside: 0.85,
  marginOutside: 0.6,
  mirror: true,
  bodyFont: "garamond",
  headingFont: "garamond",
  fontSize: 11.5,
  lineHeight: 1.35,
  justify: true,
  hyphenate: true,
  paragraphs: "indent",
  sceneBreak: "stars",
  chapterStart: "right",
  chapterStyle: "stacked",
  chapterAlign: "center",
  chapterDrop: "low",
  numberFrom: "roman",
  numberOnOpening: false,
  tocStyle: "dots",
  proposal: false,
};
const t = (id: string, name: string, use: string, layout: Partial<BookLayout>): LayoutTemplate => ({ id, name, use, layout: { ...PRINT, ...layout, template: id } });
const novel: Partial<BookLayout> = { pageSize: "5.5x8.5", marginTop: 0.75, marginBottom: 0.75, marginInside: 0.8, marginOutside: 0.55, fontSize: 11 };

export const TEMPLATES: LayoutTemplate[] = [
  t("novela-clasica", "Novela clásica", "Narrativa literaria", { ...novel, dropCap: true, header: "author-book", chapterLabel: "words", chapterDrop: "third" }),
  t("novela-actual", "Novela actual", "Narrativa contemporánea", { ...novel, bodyFont: "crimson", headingFont: "crimson", fontSize: 11.5, chapterStyle: "number", chapterLabel: "arabic", chapterStart: "page", tocStyle: "clean", sceneBreak: "space", numberFormat: "plain" }),
  t("romance", "Romance", "Novela romántica", { ...novel, bodyFont: "crimson", headingFont: "cormorant", fontSize: 11.5, chapterSize: "large", chapterStyle: "ruled", chapterLabel: "words", tocStyle: "centered", sceneBreak: "dots", numberFormat: "dots", dropCap: true }),
  t("suspenso", "Suspenso y novela negra", "Thriller, policial, misterio", { ...novel, bodyFont: "sourceserif", headingFont: "oswald", fontSize: 10.5, chapterStyle: "number", chapterLabel: "arabic", chapterAlign: "left", chapterCaps: true, chapterSize: "large", chapterStart: "page", tocStyle: "modern", tocTitle: "contenido", header: "book-chapter", numberPosition: "top-outside", sceneBreak: "line" }),
  t("ciencia-ficcion", "Ciencia ficción", "Futurista y tecnológica", { ...novel, bodyFont: "lora", headingFont: "montserrat", fontSize: 10.5, lineHeight: 1.4, chapterStyle: "framed", chapterLabel: "arabic", chapterCaps: true, chapterAlign: "left", tocStyle: "lines", tocTitle: "contenido", numberPosition: "bottom-outside", numberFormat: "brackets", sceneBreak: "line" }),
  t("cuentos", "Cuentos y relatos", "Antologías, sin número de capítulo", { ...novel, bodyFont: "lora", headingFont: "playfair", fontSize: 10.5, lineHeight: 1.4, chapterLabel: "none", chapterSize: "large", chapterDrop: "third", dropCap: true, tocStyle: "left", tocTitle: "contenido", header: "chapter" }),
  t("poesia", "Poesía", "Versos con mucho aire", { ...novel, marginInside: 1, marginOutside: 0.8, marginTop: 1, bodyFont: "cormorant", headingFont: "cormorant", fontSize: 13, lineHeight: 1.45, justify: false, hyphenate: false, paragraphs: "space", chapterLabel: "none", chapterAlign: "left", chapterStart: "page", tocStyle: "left", sceneBreak: "space" }),
  t("autoayuda", "Autoayuda y superación", "Lectura ágil, subtítulos en el índice", { ...novel, bodyFont: "lora", headingFont: "montserrat", fontSize: 10.5, lineHeight: 1.5, paragraphs: "space", chapterAlign: "left", chapterStyle: "ruled", chapterSize: "large", tocStyle: "modern", tocTitle: "contenido", tocDepth: "sections", numberPosition: "bottom-outside" }),
  t("espiritualidad", "Espiritualidad y reflexión", "Devocionales, meditación", { ...novel, bodyFont: "garamond", headingFont: "cinzel", fontSize: 12, lineHeight: 1.45, chapterStyle: "framed", chapterLabel: "roman", tocStyle: "centered", numberFormat: "dashes", sceneBreak: "dots", chapterDrop: "third" }),
  t("juvenil", "Juvenil", "Lectores de 9 a 15 años", { ...novel, bodyFont: "nunito", headingFont: "nunito", fontSize: 12, lineHeight: 1.5, hyphenate: false, justify: false, chapterStyle: "number", chapterLabel: "arabic", chapterSize: "large", chapterStart: "page", tocStyle: "lines", tocTitle: "contenido", numberFormat: "dots" }),
  t("fantasia", "Fantasía épica", "Sagas largas", { headingFont: "cinzel", chapterLabel: "roman", chapterStyle: "ruled", chapterCaps: true, dropCap: true, header: "book-chapter", chapterDrop: "third", numberFormat: "dashes" }),
  t("biografia", "Biografía y memorias", "Historias de vida", { bodyFont: "baskerville", headingFont: "baskerville", fontSize: 10, lineHeight: 1.55, header: "book-chapter", numberPosition: "top-outside", chapterLabel: "words", tocStyle: "dots" }),
  t("ensayo", "Ensayo", "Ideas y opinión", { pageSize: "6.14x9.21", bodyFont: "sourceserif", headingFont: "sourceserif", fontSize: 10.5, lineHeight: 1.45, chapterAlign: "left", chapterStyle: "inline", chapterLabel: "arabic", chapterSize: "large", header: "author-book", numberPosition: "bottom-outside", tocStyle: "clean", tocTitle: "sumario" }),
  t("negocios", "Negocios y emprendimiento", "Gestión, finanzas, liderazgo", { bodyFont: "sourceserif", headingFont: "sourcesans", fontSize: 10.5, lineHeight: 1.45, paragraphs: "space", chapterAlign: "left", chapterStyle: "number", chapterLabel: "arabic", chapterSize: "large", header: "chapter", headerRule: true, numberPosition: "top-outside", tocStyle: "modern", tocTitle: "contenido", tocDepth: "sections" }),
  t("historia", "Historia y divulgación", "Investigación para todos", { bodyFont: "crimson", headingFont: "playfair", fontSize: 12, chapterStyle: "stacked", chapterLabel: "roman", chapterSize: "large", dropCap: true, header: "book-chapter", headerRule: true, numberPosition: "top-outside", tocStyle: "dots", tocDepth: "sections" }),
  t("minimalista", "Minimalista moderno", "Diseño limpio, sin adornos", { bodyFont: "sourcesans", headingFont: "sourcesans", fontSize: 11, lineHeight: 1.5, justify: false, hyphenate: false, paragraphs: "space", chapterAlign: "left", chapterStyle: "inline", chapterLabel: "arabic", chapterStart: "page", tocStyle: "clean", tocTitle: "contenido", sceneBreak: "space", numberPosition: "bottom-outside", numberFrom: "body" }),
  t("letra-grande", "Letra grande", "Lectura cómoda, 16 puntos", { bodyFont: "lato", headingFont: "lato", fontSize: 16, lineHeight: 1.4, justify: false, hyphenate: false, paragraphs: "space", chapterAlign: "left", chapterSize: "medium", chapterDrop: "none", chapterStart: "page", tocStyle: "lines", numberFormat: "page", numberOnOpening: true }),
  t("academico", "Académico y tesis", "Universidad, investigación", { pageSize: "7x10", marginTop: 1, marginBottom: 1, marginInside: 1, marginOutside: 0.8, bodyFont: "serif", headingFont: "serif", fontSize: 11, lineHeight: 1.45, chapterAlign: "left", chapterStyle: "inline", chapterLabel: "arabic", chapterDrop: "none", header: "book-chapter", headerRule: true, numberPosition: "top-outside", tocStyle: "dots", tocTitle: "tabla", tocDepth: "sections" }),
  t("manual", "Manual práctico", "Guías, cursos, paso a paso", { pageSize: "7x10", marginInside: 1, marginOutside: 0.75, bodyFont: "sourcesans", headingFont: "montserrat", fontSize: 11, lineHeight: 1.5, justify: false, hyphenate: false, paragraphs: "space", chapterAlign: "left", chapterStyle: "framed", chapterStart: "page", chapterDrop: "none", header: "chapter", headerRule: true, numberFormat: "total", numberFrom: "body", numberOnOpening: true, tocStyle: "lines", tocTitle: "contenido", tocDepth: "sections" }),
  t("bolsillo", "Edición de bolsillo", "Compacta y económica", { pageSize: "5x8", marginTop: 0.65, marginBottom: 0.65, marginInside: 0.75, marginOutside: 0.5, bodyFont: "garamond", headingFont: "garamond", fontSize: 10.5, lineHeight: 1.3, chapterStart: "page", chapterStyle: "inline", chapterLabel: "none", tocStyle: "dots", numberFormat: "plain", numberOnOpening: true }),
];

/** Aplica una plantilla sin perder los textos propios del libro. */
export const applyTemplate = (current: BookLayout, template: LayoutTemplate): BookLayout => ({
  ...template.layout,
  author: current.author,
  dedication: current.dedication,
  legal: current.legal,
});
