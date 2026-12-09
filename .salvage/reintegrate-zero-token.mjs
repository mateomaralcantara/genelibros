import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const JOB_ID =
  "4eaeafbb-f187-4847-aca1-ac2e53224939";

const candidatePath =
  ".salvage/4eaeafbb-f187-4847-aca1-ac2e53224939-COMPRESSED.md";

const reportPath =
  ".salvage/4eaeafbb-f187-4847-aca1-ac2e53224939-REPORT.json";

const candidate =
  fs.readFileSync(candidatePath, "utf8").trim();

const report =
  JSON.parse(
    fs.readFileSync(reportPath, "utf8")
  );

if (!report.withinRequiredRange) {
  throw new Error("GUARD: candidato fuera del rango.");
}

if (!report.allProtectedSentencesPreserved) {
  throw new Error("GUARD: faltan frases protegidas.");
}

if (!report.ctpcAdministrationProvenance?.preserved) {
  throw new Error("GUARD: provenance CTPC no preservada.");
}

if (report.aiCalls !== 0 || report.newModelTokens !== 0) {
  throw new Error("GUARD: el salvage no figura como zero-token.");
}

const words =
  candidate
    .split(/\s+/)
    .filter(Boolean)
    .length;

if (words < 2300 || words > 2700) {
  throw new Error(
    `GUARD WORD_COUNT: ${words}`
  );
}

const url =
  process.env.SUPABASE_URL ||
  process.env.VITE_SUPABASE_URL;

const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY;

if (!url || !key) {
  throw new Error("Faltan credenciales Supabase.");
}

const supabase = createClient(url, key, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const { data: job, error: readError } =
  await supabase
    .from("deep_work_jobs")
    .select("id,status,result")
    .eq("id", JOB_ID)
    .single();

if (readError) throw readError;
if (!job) throw new Error("Job no encontrado.");

const oldResult = job.result || {};
const oldUsage = oldResult.usage || {};

const existingRepairs = [
  ...(Array.isArray(oldResult?.quality?.requiredRepairs)
    ? oldResult.quality.requiredRepairs
    : []),
  ...(Array.isArray(oldResult?.quality?.weaknesses)
    ? oldResult.quality.weaknesses
    : []),
];

const nonWordRepairs =
  existingRepairs.filter(
    x => !/^WORD_COUNT:/i.test(String(x || "").trim())
  );

if (nonWordRepairs.length) {
  console.error(nonWordRepairs);

  throw new Error(
    "GUARD: existen reparaciones pendientes distintas de WORD_COUNT."
  );
}

if (
  Array.isArray(oldResult?.quality?.unsupportedNewClaims) &&
  oldResult.quality.unsupportedNewClaims.length
) {
  throw new Error(
    "GUARD: existen unsupportedNewClaims."
  );
}

const newResult = {
  ...oldResult,

  finalCandidate: {
    ...(oldResult.finalCandidate || {}),
    label: "REPAIR",
    content: candidate,
    rationale:
      `ZERO-TOKEN SALVAGE: ${report.initialWords} -> ${report.finalWords} palabras; 44 frases protegidas preservadas; provenance CTPC preservada.`,
    strengths: [
      "WORD_COUNT corregido sin IA.",
      "0 frases factuales protegidas perdidas.",
      "Provenance CTPC preservada.",
      "0 tokens adicionales.",
    ],
    risks: [
      "Pendiente de revisión humana antes de APPLY."
    ],
  },

  repairAttempts:
    Number(oldResult.repairAttempts || 0) + 1,

  usage: oldUsage,

  models: {
    ...(oldResult.models || {}),
    zeroTokenSalvage:
      "LOCAL_EXTRACTIVE_ZERO_TOKEN_V52",
  },

  zeroTokenSalvage: {
    version: "V5.2",
    originalWords: report.initialWords,
    finalWords: report.finalWords,
    protectedSentences:
      report.protectedSentences,
    protectedSentencesMissing: 0,
    ctpcProvenancePreserved: true,
    aiCalls: 0,
    newModelTokens: 0,
    completedAt: new Date().toISOString(),
  },
};

const { error: updateError } =
  await supabase
    .from("deep_work_jobs")
    .update({
      result: newResult,
      status: "COMPLETED",
      progress: 100,
      checkpoint: {
        version: "11C",
        step: "PERSIST",
      },
      completed_at: new Date().toISOString(),
      next_retry_at: null,
      locked_at: null,
      locked_by: null,
      heartbeat_at: null,
      lease_expires_at: null,
      error: null,
      last_error: null,
    })
    .eq("id", JOB_ID);

if (updateError) throw updateError;

const { data: verify, error: verifyError } =
  await supabase
    .from("deep_work_jobs")
    .select("id,status,progress,checkpoint,result")
    .eq("id", JOB_ID)
    .single();

if (verifyError) throw verifyError;

const final =
  String(
    verify?.result?.finalCandidate?.content || ""
  );

const finalWords =
  final.split(/\s+/).filter(Boolean).length;

console.log("");
console.log("==============================================");
console.log(" ZERO-TOKEN CANDIDATE REINTEGRATED");
console.log("==============================================");
console.log("STATUS:       ", verify.status);
console.log("PROGRESS:     ", verify.progress);
console.log("WORDS:        ", finalWords);
console.log(
  "AI CALLS:     ",
  verify.result?.zeroTokenSalvage?.aiCalls
);
console.log(
  "NEW TOKENS:    ",
  verify.result?.zeroTokenSalvage?.newModelTokens
);
console.log(
  "TOTAL USAGE:   ",
  JSON.stringify(verify.result?.usage || {})
);
console.log(
  "CTPC:          ",
  verify.result?.zeroTokenSalvage
    ?.ctpcProvenancePreserved
);
console.log("==============================================");
