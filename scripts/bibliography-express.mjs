// Bibliografía Express: bibliografía APA 7 por capítulo, sin LLM.
// Uso: node --experimental-strip-types scripts/bibliography-express.mjs manuscrito.md [--out bibliografia.md] [--from-year 2010] [--min 5] [--max 10] [--contact correo] [--only 3]
import fs from "node:fs";
import { buildBibliographyExpress, renderMarkdown, splitChapters } from "../src/lib/bibliography-express/index.ts";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i > -1 ? args[i + 1] : d; };
if (!file || !fs.existsSync(file)) { console.error("Uso: bibliography-express.mjs <manuscrito.md|txt> [--out salida.md]"); process.exit(2); }

let chapters = splitChapters(fs.readFileSync(file, "utf8"));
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
console.log("Escrito:", out);
