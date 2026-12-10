import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { formatApa7, formatAuthors, splitChapters, extractClaims, buildQueries } from "../../src/lib/bibliography-express/index.ts";

test("suite completa de Bibliografía Express (fetch simulado, 0 red)", () => {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/bibliography-express-tests.mjs"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /pruebas OK/);
});
test("APA 7: más de 20 autores usa puntos suspensivos y el último autor", () => {
  const many = Array.from({ length: 22 }, (_, i) => ({ family: `Autor${i + 1}`, given: "Ana" }));
  const s = formatAuthors(many);
  assert.match(s, /\.\.\. Autor22, A\.$/);
  assert.ok(!s.includes("Autor21"));
});
test("APA 7: un autor y dos autores", () => {
  assert.equal(formatAuthors([{ family: "Pérez", given: "Juan" }]), "Pérez, J.");
  assert.equal(formatAuthors([{ family: "A", given: "B" }, { family: "C", given: "D" }]), "A, B., & C, D.");
});
test("APA 7: libro con editorial y DOI; capítulo con páginas", () => {
  const book = formatApa7({ id: "b", source: "crossref", type: "book", title: "Agricultura dominicana", authors: [{ family: "Rosario", given: "María" }], year: 2020, publisher: "Editorial UASD", doi: "10.1/x" });
  assert.equal(book, "Rosario, M. (2020). *Agricultura dominicana.* Editorial UASD. https://doi.org/10.1/x");
  const ch = formatApa7({ id: "c", source: "openalex", type: "chapter", title: "Riego", authors: [{ family: "Gil", given: "Luis" }], year: 2018, container: "Manual de riego", pages: "10-20", publisher: "FAO" });
  assert.match(ch, /^Gil, L\. \(2018\)\. Riego\. En \*Manual de riego\* \(pp\. 10-20\)\. FAO\./);
});
test("manuscrito sin encabezados es un único capítulo; las frases cortas no son afirmaciones", () => {
  const ch = splitChapters("Texto libre sin capítulos. Según la FAO, la producción creció 15% en 2020 en la región.");
  assert.equal(ch.length, 1);
  assert.ok(extractClaims({ number: 1, title: "", text: "Sí. No. 2020." }).length === 0);
  assert.equal(extractClaims(ch[0]).length, 1);
});
test("las consultas se deduplican y respetan el máximo", () => {
  const q = buildQueries({ number: 1, title: "Riego tecnificado", text: "riego riego tecnificado arroz" }, [["riego", "arroz"], ["riego", "arroz"], ["maíz", "sequía"]], 2);
  assert.ok(q.length <= 2);
  assert.equal(new Set(q).size, q.length);
});

import { readDocxText, markdownToDocx } from "../../src/lib/bibliography-express/docx.ts";
test("docx: escribir y volver a leer conserva títulos, cursiva y acentos", () => {
  const md = "# Bibliografía\n\n## Capítulo 3: El arroz & la tierra\n\n- Pérez, J. (2020). *Título en cursiva*. Editorial <A>.\n";
  const buf = markdownToDocx(md);
  assert.equal(buf.subarray(0, 2).toString(), "PK");
  const back = readDocxText(buf);
  assert.match(back, /# Bibliografía/);
  assert.match(back, /# Capítulo 3: El arroz & la tierra/);
  assert.match(back, /Pérez, J\. \(2020\)\. Título en cursiva\. Editorial <A>\./);
});
test("docx: un manuscrito con títulos de Word se divide en capítulos", () => {
  const md = "# Capítulo 1: Semillas\n\nEl 40 % de la producción cayó en 2019.\n\n# Capítulo 2: Agua\n\nSegún la FAO, el riego aumentó.\n";
  const chapters = splitChapters(readDocxText(markdownToDocx(md)));
  assert.deepEqual(chapters.map((c) => c.number), [1, 2]);
  assert.match(chapters[0].text, /producción cayó/);
});
test("docx: rechaza archivos que no son .docx", () => {
  assert.throws(() => readDocxText(Buffer.from("esto no es un zip, solo texto plano de relleno....")), /docx/i);
});
test("docx: la negrita **x** no deja asteriscos sueltos", () => {
  const back = readDocxText(markdownToDocx("> Requiere **revisión humana** y *cursiva*."));
  assert.equal(back, "Requiere revisión humana y cursiva.");
});
import { groupBlocks } from "../../src/lib/bibliography-express/index.ts";
test("groupBlocks separa bloques cuando la numeración se reinicia", () => {
  const mk = (n) => ({ number: n, title: `c${n}`, text: "x" });
  const blocks = groupBlocks([1, 2, 3, 1, 2, 3, 4].map(mk));
  assert.deepEqual(blocks.map((b) => b.length), [3, 4]);
  assert.equal(groupBlocks([1, 2, 3].map(mk)).length, 1);
  assert.equal(groupBlocks([]).length, 0);
});
