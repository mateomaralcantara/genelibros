import assert from "node:assert/strict";
import { buildBibliographyExpress, formatApa7, splitChapters, extractClaims, isValidReference, dedupe, renderMarkdown, searchCrossref, searchOpenAlex } from "../src/lib/bibliography-express/index.ts";

let pass = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { console.error("FAIL ", name, "\n   ", e.message); process.exitCode = 1; } };

const MANUSCRIPT = `Prólogo\ntexto previo\n\nCapítulo 1: Riego tecnificado en cultivos de arroz\nSegún la FAO, el riego tecnificado redujo el consumo de agua en 30% en los cultivos de arroz durante 2019. La productividad del arroz aumentó en la región del Cibao. El productor decide cada día cómo sembrar.\n\nCapítulo II: Seguridad alimentaria\nLa seguridad alimentaria en República Dominicana mejoró un 12% entre 2015 y 2020 según estudios oficiales sobre seguridad alimentaria.`;

let calls = 0;
const crossrefBody = { message: { items: [
  { DOI: "10.1000/ARROZ.1", title: ["Riego tecnificado y consumo de agua en cultivos de arroz"], author: [{ family: "Pérez", given: "Juan Carlos" }, { family: "Gómez", given: "Ana" }], issued: { "date-parts": [[2019]] }, "container-title": ["Revista de Agronomía"], volume: "12", issue: "3", page: "45-60", type: "journal-article", URL: "https://doi.org/10.1000/arroz.1", publisher: "Editorial X" },
  { DOI: "10.1000/otro.9", title: ["Astrofísica de agujeros negros supermasivos"], author: [{ family: "Smith", given: "John" }], issued: { "date-parts": [[2020]] }, "container-title": ["Astro J"], type: "journal-article", URL: "https://doi.org/10.1000/otro.9" },
  { DOI: "10.1000/malo.0", title: ["Sin año y sin enlace"], type: "journal-article" },
] } };
const openalexBody = { results: [
  { id: "https://openalex.org/W1", doi: "https://doi.org/10.1000/arroz.1", title: "Riego tecnificado y consumo de agua en cultivos de arroz", publication_year: 2019, type: "article", authorships: [{ author: { display_name: "Juan Carlos Pérez" } }], primary_location: { source: { display_name: "Revista de Agronomía" }, landing_page_url: "https://doi.org/10.1000/arroz.1" }, abstract_inverted_index: { "El": [0], "riego": [1], "tecnificado": [2], "reduce": [3], "agua": [4], "arroz": [5] } },
  { id: "https://openalex.org/W2", doi: "https://doi.org/10.1000/seg.2", title: "Seguridad alimentaria en República Dominicana: tendencias 2015-2020", publication_year: 2021, type: "article", authorships: [{ author: { display_name: "María Rosario" } }], primary_location: { source: { display_name: "Estudios del Caribe" }, landing_page_url: "https://doi.org/10.1000/seg.2" } },
] };
const mockFetch = async (url) => { calls++; if (!/^https:\/\/(api\.crossref\.org|api\.openalex\.org)\//.test(url)) throw new Error("host inesperado " + url); return { ok: true, status: 200, json: async () => (url.includes("crossref") ? crossrefBody : openalexBody) }; };

await t("divide capítulos arábigos y romanos e ignora el prólogo", () => {
  const ch = splitChapters(MANUSCRIPT);
  assert.deepEqual(ch.map((c) => c.number), [1, 2]);
  assert.equal(ch[0].title, "Riego tecnificado en cultivos de arroz");
});
await t("extrae afirmaciones que necesitan respaldo y omite opiniones", () => {
  const c = extractClaims(splitChapters(MANUSCRIPT)[0]);
  assert.ok(c.length >= 2);
  assert.ok(!c.some((x) => /decide cada día/.test(x.sentence)));
  assert.ok(c.some((x) => x.kind === "NUMERIC"));
});
await t("APA 7: artículo con 2 autores, volumen, número, páginas y DOI", () => {
  const apa = formatApa7({ id: "x", source: "crossref", type: "article", title: "Título del estudio.", authors: [{ family: "Pérez", given: "Juan Carlos" }, { family: "Gómez", given: "Ana" }], year: 2019, container: "Revista de Agronomía", volume: "12", issue: "3", pages: "45-60", doi: "10.1000/arroz.1" });
  assert.equal(apa, "Pérez, J. C., & Gómez, A. (2019). Título del estudio. *Revista de Agronomía*, *12*(3), 45-60. https://doi.org/10.1000/arroz.1");
});
await t("APA 7: sin autor mueve el título y sin año usa (s. f.); no inventa datos", () => {
  const apa = formatApa7({ id: "y", source: "openalex", type: "report", title: "Informe sectorial", authors: [], publisher: "FAO", url: "https://fao.org/x" });
  assert.ok(apa.startsWith("Informe sectorial. (s. f.)"));
  assert.ok(!/undefined|null/.test(apa));
});
await t("rechaza referencias inválidas y deduplica por DOI", () => {
  assert.equal(isValidReference({ id: "a", source: "crossref", type: "article", title: "Sin año y sin enlace", authors: [] }), false);
  const d = dedupe([{ id: "1", source: "crossref", type: "article", title: "Mismo trabajo sobre riego", authors: [], doi: "10.1/a" }, { id: "2", source: "openalex", type: "article", title: "Mismo trabajo sobre riego", authors: [], doi: "10.1/a", abstract: "resumen" }]);
  assert.equal(d.length, 1);
});
await t("deduplica la misma obra con DOI/handle distintos (título+año)", () => {
  const d = dedupe([{ id: "1", source: "crossref", type: "report", title: "Estado del Arte en Cambio Climático y Agricultura", authors: [], year: 2014, url: "http://a" }, { id: "2", source: "openalex", type: "report", title: "Estado del arte en cambio climático y agricultura", authors: [{ family: "Flores" }], year: 2014, doi: "10.1/z", url: "http://b" }]);
  assert.equal(d.length, 1);
  assert.equal(d[0].authors[0].family, "Flores");
  assert.equal(d[0].doi, "10.1/z");
});
await t("pipeline: referencias reales y pertinentes, sin irrelevantes ni inválidas", async () => {
  calls = 0;
  const r = await buildBibliographyExpress(MANUSCRIPT, { fetch: mockFetch, minRefs: 1 });
  assert.equal(r.llmCalls, 0);
  assert.ok(calls > 0);
  const c1 = r.chapters[0];
  const titles = c1.references.map((x) => x.title).join("|");
  assert.match(titles, /Riego tecnificado/);
  assert.ok(!/Astrofísica/.test(titles), "no debe incluir fuentes fuera de tema");
  assert.ok(!/Sin año/.test(titles));
  assert.equal(c1.references.filter((x) => x.doi === "10.1000/arroz.1").length, 1, "deduplicado entre Crossref y OpenAlex");
  assert.ok(c1.matches.every((m) => m.status === "CANDIDATE"), "nunca marca verificado");
});
await t("afirmaciones sin fuente quedan pendientes y no se rellena con decorativas", async () => {
  const r = await buildBibliographyExpress(MANUSCRIPT, { fetch: mockFetch, minRefs: 5 });
  const c1 = r.chapters[0];
  assert.ok(c1.warnings.some((w) => /decorativas/.test(w)));
  assert.equal(c1.stats.pending + c1.stats.withCandidate, c1.stats.claims);
});
await t("si un proveedor falla, avisa y sigue con el otro", async () => {
  const flaky = async (url) => { if (url.includes("crossref")) return { ok: false, status: 503, json: async () => ({}) }; return mockFetch(url); };
  const r = await buildBibliographyExpress(MANUSCRIPT, { fetch: flaky, minRefs: 1 });
  assert.ok(r.chapters[0].warnings.some((w) => /crossref falló/.test(w)));
  assert.ok(r.chapters[0].references.length >= 1);
});
await t("consolidada = unión ordenada de los capítulos; markdown la incluye", async () => {
  const r = await buildBibliographyExpress(MANUSCRIPT, { fetch: mockFetch, minRefs: 1 });
  const union = new Set(r.chapters.flatMap((c) => c.references.map((x) => x.apa)));
  assert.equal(r.consolidated.length, union.size);
  const md = renderMarkdown(r);
  assert.match(md, /Bibliografía consolidada/);
  assert.match(md, /requiere revisión humana/);
});
await t("el contacto es opcional: sin él no se envía ningún correo", async () => {
  let seen = "";
  await searchCrossref("riego", { fetch: async (u, i) => { seen = u + JSON.stringify(i?.headers); return { ok: true, status: 200, json: async () => ({ message: { items: [] } }) }; } });
  assert.ok(!/mailto/.test(seen));
  await searchOpenAlex("riego", { fetch: async (u) => { seen = u; return { ok: true, status: 200, json: async () => ({ results: [] }) }; } });
  assert.ok(!/mailto/.test(seen));
});
console.log(`\nBIBLIOGRAFÍA EXPRESS: ${pass} pruebas OK${process.exitCode ? " (hay fallos)" : ""}`);
