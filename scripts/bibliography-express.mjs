// Bibliografía Express: bibliografía APA 7 por capítulo, sin LLM.
// Entrada: .md, .txt o .docx (los títulos con estilo "Título/Heading" o que digan "Capítulo N"). Salida: .md + .json + (con --docx) un .docx con sangría francesa APA.
// Uso: node --experimental-strip-types scripts/bibliography-express.mjs manuscrito.docx [--docx bibliografia.docx] [--out bibliografia.md] [--from-year 2010] [--min 5] [--max 10] [--contact correo] [--only 3]
import fs from "node:fs";
import { buildBibliographyExpress, renderMarkdown, splitChapters, groupBlocks, wordCount } from "../src/lib/bibliography-express/index.ts";
import { readDocxText, markdownToDocx } from "../src/lib/bibliography-express/docx.ts";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i > -1 ? args[i + 1] : d; };
// Argumentos posicionales = los que no son opciones ni valores de opciones. npm parte las rutas con espacios, así que se reúnen.
const positional = [];
for (let i = 0; i < args.length; i++) { if (args[i].startsWith("--")) { i++; continue; } positional.push(args[i]); }
const joined = positional.join(" ");
const file = fs.existsSync(positional[0] || "") ? positional[0] : fs.existsSync(joined) ? joined : positional[0];
if (!file || !fs.existsSync(file)) {
  console.error(`No encuentro el manuscrito: "${joined || "(ninguno)"}"`);
  console.error("Copia tu .docx a la carpeta del proyecto con un nombre simple y vuelve a ejecutar, por ejemplo:");
  console.error("  npm run biblio:express -- libro.docx --docx bibliografia.docx");
  process.exit(2);
}

const manuscriptText = /\.docx$/i.test(file) ? readDocxText(fs.readFileSync(file)) : fs.readFileSync(file, "utf8");
let chapters = splitChapters(manuscriptText);
if (chapters.length === 1 && !chapters[0].title) console.warn("AVISO: no se detectaron encabezados 'Capítulo N'; se trata todo el manuscrito como un solo capítulo.");
// Si la numeración se reinicia (p. ej. un temario de 12 capítulos + el libro de 19), se elige UN bloque:
// el indicado con --block N (1 = primero) o, por defecto, el de más texto.
const blocks = groupBlocks(chapters);
if (blocks.length > 1) {
  console.log(`El manuscrito contiene ${blocks.length} bloques de capítulos con numeración propia:`);
  blocks.forEach((b, i) => console.log(`  bloque ${i + 1}: ${b.length} capítulos · ${wordCount(b)} palabras · empieza en "${b[0].title || "(sin título)"}"`));
  const forced = opt("block") ? Number(opt("block")) : 0;
  const pick = forced >= 1 && forced <= blocks.length ? forced - 1 : blocks.reduce((best, b, i) => (wordCount(b) > wordCount(blocks[best]) ? i : best), 0);
  console.log(`Usando el bloque ${pick + 1}${forced ? " (--block)" : " (el de más texto; cambia con --block N)"}.`);
  chapters = blocks[pick];
}
const only = opt("only");
if (only) chapters = chapters.filter((c) => c.number === Number(only));
console.log(`[Bibliografía Express] ${chapters.length} capítulo(s). LLM: 0 llamadas. Red: Crossref + OpenAlex.`);

const result = await buildBibliographyExpress(chapters, {
  fetch: globalThis.fetch,
  fromYear: opt("from-year") ? Number(opt("from-year")) : undefined,
  minRefs: Number(opt("min", 5)),
  maxRefs: Number(opt("max", 10)),
  contact: opt("contact"),
  delayMs: 300,
  onProgress: (m) => console.log(" ·", m),
});

const out = opt("out", "bibliografia-express.md");
fs.writeFileSync(out, renderMarkdown(result), "utf8");
fs.writeFileSync(out.replace(/\.md$/, "") + ".json", JSON.stringify(result, null, 2), "utf8");
for (const c of result.chapters) console.log(`Cap ${c.chapter}: ${c.stats.references} refs · ${c.stats.withCandidate}/${c.stats.claims} afirmaciones con candidato · ${c.stats.pending} pendientes${c.warnings.length ? " · avisos: " + c.warnings.length : ""}`);
if (opt("docx")) { fs.writeFileSync(opt("docx"), markdownToDocx(renderMarkdown(result))); console.log("Escrito:", opt("docx")); }
console.log("Escrito:", out);
