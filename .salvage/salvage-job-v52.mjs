import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const JOB_ID = "4eaeafbb-f187-4847-aca1-ac2e53224939";

const url =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL;

const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY;

if (!url || !key) {
  throw new Error("Faltan credenciales server-side de Supabase.");
}

const supabase = createClient(url, key, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const { data: job, error } = await supabase
  .from("deep_work_jobs")
  .select("id,status,progress,checkpoint,target_words,result")
  .eq("id", JOB_ID)
  .single();

if (error) throw error;
if (!job) throw new Error("Job no encontrado.");

const result = job.result || {};
const candidate = String(
  result?.finalCandidate?.content || ""
).trim();

if (!candidate) {
  throw new Error("El job no contiene finalCandidate.");
}

const wc = (text) =>
  String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .length;

const initialWords = wc(candidate);

const targetWords = Math.max(
  300,
  Number(job.target_words || 2500)
);

const minWords = Math.floor(targetWords * 0.92);
const maxWords = Math.ceil(targetWords * 1.08);

/*
 * ZERO-TOKEN EXTRACTIVE COMPRESSION
 *
 * No genera ninguna frase nueva.
 * Solo elimina frases editoriales de menor prioridad.
 *
 * Toda frase con:
 * - cifras,
 * - monedas,
 * - porcentajes,
 * - instituciones,
 * - fuentes,
 * - atribuciones,
 * queda bloqueada y NO puede eliminarse.
 */

const factualPattern =
  /(?:\d|%|RD\$|US\$|MW\b|MWp\b|GWh\b|PIB\b|GDP\b|EPC\b|Cámara de Cuentas|Banco Mundial|World Bank|BID\b|Banco Interamericano|Ministerio de Energía|\bMEM\b|Comisión Nacional de Energía|\bCNE\b|Fondo Monetario|\bFMI\b|EGEPC|Punta Catalina|auditor|informe|según|de acuerdo con|reacción de la administración|consignad|afirma|fuente|evidencia)/i;

const redundancyPattern =
  /(?:en otras palabras|dicho de otro modo|conviene insistir|es importante señalar|cabe destacar|vale la pena señalar|en definitiva|en suma|por supuesto|como puede observarse|de hecho)/i;

const blocks = candidate
  .split(/\n{2,}/)
  .map(x => x.trim())
  .filter(Boolean);

const pieces = [];

for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
  const block = blocks[blockIndex];

  const isHeading =
    /^#{1,6}\s/.test(block) ||
    (
      wc(block) <= 14 &&
      !/[.!?…]["'»)]?$/.test(block)
    );

  if (isHeading) {
    pieces.push({
      block: blockIndex,
      index: 0,
      text: block,
      words: wc(block),
      mandatory: true,
      score: 1000,
      keep: true,
    });

    continue;
  }

  const sentences = block
    .split(/(?<=[.!?…])\s+(?=[A-ZÁÉÍÓÚÑ¿¡0-9])/u)
    .map(x => x.trim())
    .filter(Boolean);

  sentences.forEach((sentence, index) => {
    const words = wc(sentence);
    const mandatory = factualPattern.test(sentence);

    let score = 0;

    if (mandatory) score += 100;
    if (index === 0) score += 8;
    if (index === sentences.length - 1) score += 5;
    if (words >= 10 && words <= 42) score += 3;
    if (words > 55) score -= 2;
    if (redundancyPattern.test(sentence)) score -= 8;
    if (words < 8) score -= 2;

    pieces.push({
      block: blockIndex,
      index,
      text: sentence,
      words,
      mandatory,
      score,
      keep: true,
    });
  });
}

const protectedPieces =
  pieces.filter(p => p.mandatory);

let currentWords =
  pieces.reduce((sum, p) => sum + p.words, 0);

const removable = pieces
  .filter(p => !p.mandatory)
  .sort((a, b) => {
    if (a.score !== b.score) {
      return a.score - b.score;
    }

    return b.words - a.words;
  });

for (const piece of removable) {
  if (currentWords <= targetWords) break;

  const projected =
    currentWords - piece.words;

  if (projected < minWords) continue;

  piece.keep = false;
  currentWords = projected;
}

const rebuilt = [];

for (
  let blockIndex = 0;
  blockIndex < blocks.length;
  blockIndex++
) {
  const kept = pieces
    .filter(
      p =>
        p.block === blockIndex &&
        p.keep
    )
    .sort((a, b) => a.index - b.index);

  if (!kept.length) continue;

  const originalBlock =
    blocks[blockIndex];

  const heading =
    /^#{1,6}\s/.test(originalBlock) ||
    (
      kept.length === 1 &&
      kept[0].score >= 1000
    );

  rebuilt.push(
    heading
      ? kept.map(p => p.text).join("\n")
      : kept.map(p => p.text).join(" ")
  );
}

const compressed =
  rebuilt.join("\n\n").trim();

const finalWords = wc(compressed);

const missingProtected =
  protectedPieces
    .filter(p => !compressed.includes(p.text))
    .map(p => p.text);

const provenanceOriginal =
  /reacción de la administración/i.test(candidate);

const provenanceFinal =
  /reacción de la administración/i.test(compressed);

const report = {
  jobId: JOB_ID,

  databaseStatus: job.status,
  checkpoint: job.checkpoint,

  initialWords,
  finalWords,

  targetWords,
  minWords,
  maxWords,

  withinRequiredRange:
    finalWords >= minWords &&
    finalWords <= maxWords,

  protectedSentences:
    protectedPieces.length,

  protectedSentencesMissing:
    missingProtected.length,

  allProtectedSentencesPreserved:
    missingProtected.length === 0,

  ctpcAdministrationProvenance: {
    existedBefore: provenanceOriginal,
    existsAfter: provenanceFinal,
    preserved:
      !provenanceOriginal ||
      provenanceFinal,
  },

  aiCalls: 0,
  newModelTokens: 0,
};

const outputDir =
  path.resolve(".salvage");

const originalPath =
  path.join(
    outputDir,
    `${JOB_ID}-ORIGINAL-3368.md`
  );

const compressedPath =
  path.join(
    outputDir,
    `${JOB_ID}-COMPRESSED.md`
  );

const reportPath =
  path.join(
    outputDir,
    `${JOB_ID}-REPORT.json`
  );

fs.writeFileSync(
  originalPath,
  candidate,
  "utf8"
);

fs.writeFileSync(
  compressedPath,
  compressed,
  "utf8"
);

fs.writeFileSync(
  reportPath,
  JSON.stringify(report, null, 2),
  "utf8"
);

console.log("");
console.log("==============================================");
console.log(" GENELIBROS — ZERO TOKEN SALVAGE");
console.log("==============================================");
console.log(`Original:      ${initialWords} palabras`);
console.log(`Comprimido:    ${finalWords} palabras`);
console.log(`Rango:         ${minWords}-${maxWords}`);
console.log(`Dentro rango:  ${report.withinRequiredRange}`);
console.log(`Protegidas:    ${protectedPieces.length}`);
console.log(`Perdidas:      ${missingProtected.length}`);
console.log(`CTPC preserv.: ${report.ctpcAdministrationProvenance.preserved}`);
console.log("IA calls:      0");
console.log("Tokens nuevos: 0");
console.log("");
console.log(`ORIGINAL:   ${originalPath}`);
console.log(`CANDIDATO:  ${compressedPath}`);
console.log(`REPORTE:    ${reportPath}`);
console.log("==============================================");

if (!report.withinRequiredRange) {
  throw new Error(
    `Compresión fuera del rango: ${finalWords} palabras.`
  );
}

if (!report.allProtectedSentencesPreserved) {
  throw new Error(
    "Guard factual: se perdió una frase protegida."
  );
}

if (!report.ctpcAdministrationProvenance.preserved) {
  throw new Error(
    "Guard CTPC: se perdió la atribución a la reacción de la administración."
  );
}
