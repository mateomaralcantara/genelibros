import fs from "node:fs";

const file = "./src/server/refinery-runtime.ts";
let s = fs.readFileSync(file, "utf8");

function mustReplace(label, oldText, newText) {
  if (!s.includes(oldText)) {
    throw new Error(`GUARD FALLÓ: ${label}`);
  }
  s = s.replace(oldText, newText);
}

/* ============================================================
   1. CHAPTER PROMPT — AUTORIDADES DETERMINISTAS
   ============================================================ */

mustReplace(
  "chapter deterministic vars",
  `  const content = clean(chapter.content);
  const clipped = content.slice(0, MAX_CHAPTER_CHARS);`,
  `  const content = clean(chapter.content);
  const clipped = content.slice(0, MAX_CHAPTER_CHARS);
  const authoritativeWordCount = wordCount(content);
  const currentDate = new Date().toISOString().slice(0, 10);`
);

mustReplace(
  "chapter hard invariants",
  `No inventes hechos. Marca afirmaciones que requieran verificación.
Evalúa repetición semántica, no solo frases idénticas.`,
  `No inventes hechos. Marca afirmaciones que requieran verificación.
Evalúa repetición semántica, no solo frases idénticas.

AUTORIDADES DETERMINISTAS — NO PUEDES CONTRADECIRLAS:
- FECHA ACTUAL DEL SERVIDOR: \${currentDate}
- WORD COUNT EXACTO DEL CAPÍTULO: \${authoritativeWordCount}
- El WORD COUNT anterior es autoritativo. Nunca estimes otra longitud.
- Nunca declares que el capítulo tiene una cantidad de palabras distinta.
- Una fecha anterior a FECHA ACTUAL no puede calificarse como futura solo por calendario.
- Si FECHA ACTUAL es posterior al 31-12-2025, los datos fechados en 2025 pueden ser históricos.
- Si cuestionas un dato de 2025, debe ser por falta de fuente, contradicción o provenance; NO porque 2025 sea futuro.
- No inventes omisiones. Antes de decir que una variable falta, verifica que realmente no aparezca en TEXTO.
- Distingue entre "dato no demostrado por la fuente" y "dato temporalmente imposible".
- No penalices factualidad por una premisa cronológica que contradiga FECHA ACTUAL.`
);

mustReplace(
  "exact word count label",
  `Palabras aproximadas: \${wordCount(content)}`,
  `Palabras EXACTAS — autoridad determinista: \${authoritativeWordCount}
Fecha actual del servidor: \${currentDate}`
);

/* ============================================================
   2. GLOBAL PROMPT — EVITAR QUE REINTRODUZCA EL ERROR
   ============================================================ */

mustReplace(
  "global current date",
  `): string {
  const chapterSummaries = chapters.map((chapter) => {`,
  `): string {
  const currentDate = new Date().toISOString().slice(0, 10);
  const chapterSummaries = chapters.map((chapter) => {`
);

mustReplace(
  "global input current date",
  `  const input = JSON.stringify({
    project: {`,
  `  const input = JSON.stringify({
    currentDate,
    project: {`
);

mustReplace(
  "global hard invariants",
  `Reglas:
- No reescribas el libro.`,
  `Reglas:
- FECHA ACTUAL AUTORITATIVA: \${currentDate}
- Los campos chapters[].words son conteos DETERMINISTAS y EXACTOS.
- Nunca inventes otra longitud para un capítulo.
- Nunca declares futura una fecha anterior a FECHA ACTUAL únicamente por calendario.
- No conviertas en factualRisk una premisa temporal que contradiga FECHA ACTUAL.
- No reproduzcas como hecho una debilidad de capítulo que contradiga los conteos deterministas.
- No inventes elementos ausentes: confirma su ausencia contra la información recibida.
- No reescribas el libro.`
);

fs.writeFileSync(file, s, "utf8");

console.log("AUDITOR_AUTHORITY_PATCH=OK");
console.log("AI_CALLS=0");
console.log("MODEL_TOKENS=0");
