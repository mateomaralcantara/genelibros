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
