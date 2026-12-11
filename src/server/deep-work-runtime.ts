import { GoogleGenAI } from "@google/genai";
import type {
  CriticReview,
  DeepContextAnalysis,
  DeepDraft,
  DeepQualityScore,
  DeepWorkDepth,
  DeepWorkOperation,
  DeepWorkPlan,
  DeepWorkUsage,
  DraftCouncilResult,
} from "../lib/deep-work/types.js";

type AnyRow = Record<string, any>;

function clean(value: unknown): string {
  return String(value ?? "").trim();
}

function clampScore(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10, Number(n.toFixed(2))));
}

function stringArray(value: unknown, max = 24): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(clean).filter(Boolean).slice(0, max);
}

function modelFor(depth: DeepWorkDepth) {
  if (depth === "FAST") {
    return process.env.DEEP_FAST_MODEL || process.env.OS4_FAST_MODEL || "gemini-3.6-flash";
  }
  return (
    process.env.DEEP_SUPREME_MODEL ||
    process.env.DEEP_DEEP_MODEL ||
    process.env.REFINERY_DEEP_MODEL ||
    process.env.OS4_DEEP_MODEL ||
    "gemini-3.1-pro-preview"
  );
}

function aiClient() {
  const apiKey = clean(process.env.GEMINI_API_KEY);
  if (!apiKey) throw new Error("Deep Work: falta GEMINI_API_KEY server-side.");
  return new GoogleGenAI({ apiKey });
}

function jsonCandidate(text: string): string {
  const raw = clean(text)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");
  const start = raw.indexOf("{");
  if (start < 0) return raw;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const char = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return raw.slice(start);
}

// DEEP_JSON_CONTROL_SANITIZER_V1_APPLIED
function escapeIllegalJsonControlChars(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];

    if (!inString) {
      if (char === '"') inString = true;
      out += char;
      continue;
    }

    if (escaped) {
      out += char;
      escaped = false;
      continue;
    }

    if (char === "\\") {
      out += char;
      escaped = true;
      continue;
    }

    if (char === '"') {
      out += char;
      inString = false;
      continue;
    }

    const code = char.charCodeAt(0);
    if (code <= 0x1f) {
      if (code === 0x08) out += "\\b";
      else if (code === 0x09) out += "\\t";
      else if (code === 0x0a) out += "\\n";
      else if (code === 0x0c) out += "\\f";
      else if (code === 0x0d) out += "\\r";
      else out += "\\u" + code.toString(16).padStart(4, "0");
      continue;
    }

    out += char;
  }

  return out;
}

function parseJson(text: string): AnyRow {
  const candidate = jsonCandidate(text);
  try {
    return JSON.parse(candidate);
  } catch {
    const repaired = candidate.replace(/,\s*([}\]])/g, "$1").replace(/\u0000/g, "");
    const sanitized = escapeIllegalJsonControlChars(repaired);
    try {
      return JSON.parse(sanitized);
    } catch (error) {
      throw new Error(
        `Deep Work: respuesta JSON inválida tras saneo local. ${String((error as Record<string, unknown>)?.message || error)}. Preview: ${sanitized.slice(0, 350)}`,
      );
    }
  }
}

function usageOf(resp: AnyRow): DeepWorkUsage {
  const u = resp?.usageMetadata || resp?.usage || {};
  const inputTokens = Number(u.promptTokenCount || u.inputTokens || 0) || 0;
  const outputTokens = Number(u.candidatesTokenCount || u.outputTokens || 0) || 0;
  const totalTokens = Number(u.totalTokenCount || u.totalTokens || inputTokens + outputTokens) || 0;
  return { inputTokens, outputTokens, totalTokens, calls: 1 };
}

async function generateJson(input: {
  depth: DeepWorkDepth;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
}) {
  const creditGuardEnabled = !["0", "false", "off"].includes(
    clean(process.env.DEEP_CREDIT_GUARD || "1").toLowerCase()
  );
  const budgetStage = /DEEP_PLANNER|LONG_CONTEXT_ANALYST|ALTERNATIVE_DRAFT_WRITER|CRITIC_COUNCIL|DEEP_QUALITY_JUDGE/i.test(input.system);
  const model = creditGuardEnabled && budgetStage
    ? clean(process.env.DEEP_BUDGET_MODEL || process.env.DEEP_FAST_MODEL || "gemini-3.6-flash")
    : modelFor(input.depth);

  // DEEP_LONGFORM_TEXT_V1_APPLIED
  const longformTextMode = /MULTI_PASS_WRITER|ALTERNATIVE_DRAFT_WRITER|SYNTHESIS_EDITOR/i.test(input.system);
  if (longformTextMode) {
    const longformMaxOutputTokens = Math.min(
      32000,
      Math.max(24000, Number(input.maxOutputTokens || 0))
    );

    const longformConfig: AnyRow = {
      systemInstruction: input.system + "\nSALIDA OBLIGATORIA: devuelve exclusivamente el documento completo como texto plano. NO JSON. NO fences. NO comentarios editoriales.",
      maxOutputTokens: longformMaxOutputTokens,
      temperature: input.temperature ?? 0.55,
    };

    if (creditGuardEnabled && budgetStage) {
      longformConfig.thinkingConfig = {
        thinkingBudget: Math.max(0, Number(process.env.DEEP_LONGFORM_THINKING_BUDGET || 1024)),
        includeThoughts: false,
      };
    }

    const response = await aiClient().models.generateContent({
      model,
      contents: [{ role: "user", parts: [{ text: input.prompt + "\n\nDevuelve SOLO el documento completo en texto plano. No uses JSON." }] }],
      config: longformConfig,
    });

    const text = clean((response as { text?: unknown })?.text);
    const finishReason = clean((response as { candidates?: unknown })?.candidates?.[0]?.finishReason).toUpperCase();
    if (!text) throw new Error("Deep Work: longform vacío con " + model + ".");
    if (finishReason.includes("MAX_TOKENS")) {
      throw new Error("Deep Work: LONGFORM_TRUNCATED por MAX_TOKENS con " + model + "; no se reintenta automáticamente.");
    }

    return {
      data: {
        content: text,
        rationale: "Longform text mode: contenido separado del JSON para evitar truncación de strings extensos.",
        strengths: [],
        risks: [],
      },
      usage: usageOf(response as unknown),
      model,
    };
  }
  let maxOutputTokens = Math.max(
    1024,
    Number(input.maxOutputTokens || 8192),
  );

  let accumulatedUsage: DeepWorkUsage = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    calls: 0,
  };

  let lastError: unknown = null;

  const generateMaxAttempts = creditGuardEnabled
    ? Math.max(1, Number(process.env.DEEP_GENERATE_MAX_ATTEMPTS || 1))
    : 3;

  for (let attempt = 1; attempt <= generateMaxAttempts; attempt += 1) {
    const response = await aiClient().models.generateContent({
      model,
      contents: [
        {
          role: "user",
          parts: [{ text: input.prompt }],
        },
      ],
      config: {
        systemInstruction: input.system,
        responseMimeType: "application/json",
        maxOutputTokens,
        temperature: input.temperature ?? 0.55,
      } as unknown,
    });

    const callUsage = usageOf(response as unknown);

    accumulatedUsage = {
      inputTokens:
        accumulatedUsage.inputTokens + callUsage.inputTokens,
      outputTokens:
        accumulatedUsage.outputTokens + callUsage.outputTokens,
      totalTokens:
        accumulatedUsage.totalTokens + callUsage.totalTokens,
      calls:
        accumulatedUsage.calls + callUsage.calls,
    };

    const text = clean((response as { text?: unknown })?.text);

    if (!text) {
      throw new Error(
        `Deep Work: ${model} devolvió respuesta vacía.`,
      );
    }

    const finishReason = clean(
      (response as { candidates?: unknown })?.candidates?.[0]?.finishReason,
    ).toUpperCase();

    try {
      return {
        data: parseJson(text),
        usage: accumulatedUsage,
        model,
      };
    } catch (error) {
      lastError = error;

      const message = String(
        (error as Record<string, unknown>)?.message || error,
      );

      const looksTruncated =
        finishReason.includes("MAX_TOKENS") ||
        /unterminated string/i.test(message) ||
        /unexpected end of json/i.test(message) ||
        /unexpected end of input/i.test(message);

      if (!looksTruncated) {
        throw error;
      }

      if (attempt >= generateMaxAttempts || maxOutputTokens >= 32000) {
        throw error;
      }

      const previous = maxOutputTokens;

      maxOutputTokens = Math.min(
        32000,
        Math.max(
          previous + 4096,
          Math.ceil(previous * 1.8),
        ),
      );

      console.warn(
        `[Deep Work] Respuesta truncada. Reintento ${attempt + 1}/${generateMaxAttempts}: ${previous} -> ${maxOutputTokens} tokens.`,
      );
    }
  }

  throw (
    lastError ||
    new Error("Deep Work: generación JSON falló.")
  );
}

const NO_FABRICATION = `
REGLA DE INTEGRIDAD:
- No inventes fuentes, estadísticas, fechas, nombres, citas ni hechos.
- No conviertas inferencias en hechos.
- Si el material fuente no respalda un dato, conserva la incertidumbre o elimina el dato.
- Cuando exista Research certificado en CONTEXT, SOURCE es material editorial y NO autoridad factual: cifras, fechas, instituciones, costos, porcentajes y relaciones causales deben provenir exclusivamente de claims VERIFIED + citationReady del Research.
- Puedes mejorar estructura, claridad, profundidad conceptual y razonamiento sin fabricar evidencia.
`;

export async function deepPlanStep(input: {
  depth: DeepWorkDepth;
  operation: DeepWorkOperation;
  objective: string;
  targetWords: number;
  title: string;
  sourceContent: string;
}) {
  const { data, usage, model } = await generateJson({
    depth: input.depth,
    temperature: 0.35,
    system: `Eres DEEP_PLANNER de Genelibros. Diseñas un plan verificable antes de escribir. ${NO_FABRICATION}`,
    prompt: `
TAREA: ${input.operation}
OBJETIVO: ${input.objective}
CAPÍTULO: ${input.title}
PALABRAS OBJETIVO: ${input.targetWords}
SOURCE:
${input.sourceContent.slice(0, 60000)}

Devuelve JSON:
{
  "objective":"...",
  "operation":"${input.operation}",
  "targetWords":${input.targetWords},
  "constraints":[...],
  "successCriteria":[...],
  "passes":[...],
  "risks":[...],
  "requiredContext":[...]
}`,
  });
  const plan: DeepWorkPlan = {
    objective: clean(data.objective) || input.objective,
    operation: input.operation,
    targetWords: Math.max(300, input.targetWords),
    constraints: stringArray(data.constraints),
    successCriteria: stringArray(data.successCriteria),
    passes: stringArray(data.passes),
    risks: stringArray(data.risks),
    requiredContext: stringArray(data.requiredContext),
  };
  return { plan, usage, model };
}

export async function deepContextStep(input: {
  depth: DeepWorkDepth;
  title: string;
  sourceContent: string;
  priorContext: string;
  nextContext: string;
  projectContext: AnyRow;
  plan: DeepWorkPlan;
}) {
  const { data, usage, model } = await generateJson({
    depth: input.depth,
    temperature: 0.25,
    system: `Eres LONG_CONTEXT_ANALYST. Extraes dependencias editoriales y reglas de continuidad antes de redactar. Si PROJECT_CONTEXT.research existe, factsToPreserve solo puede contener hechos respaldados por sus claims VERIFIED + citationReady; TARGET_SOURCE es material editorial y no certifica hechos. Si un claim certificado contiene atribución, procedencia, reserva o limitación, esa atribución debe conservarse y nunca transformarse en una afirmación factual directa. ${NO_FABRICATION}`,
    prompt: `
PROJECT_CONTEXT:
${JSON.stringify(input.projectContext).slice(0, 20000)}

PLAN:
${JSON.stringify(input.plan)}

PREVIOUS_CHAPTER_CONTEXT:
${input.priorContext.slice(-24000)}

TARGET_SOURCE:
${input.sourceContent.slice(0, 60000)}

NEXT_CHAPTER_CONTEXT:
${input.nextContext.slice(0, 24000)}

Devuelve JSON:
{
 "chapterPurpose":"...",
 "priorDependencies":[...],
 "futureDependencies":[...],
 "factsToPreserve":[...],
 "terminology":[...],
 "voiceRules":[...],
 "continuityRisks":[...],
 "omissions":[...]
}`,
  });
  const certifiedResearchClaims = (() => {
    const research =
      input.projectContext &&
      typeof input.projectContext.research === "object"
        ? (input.projectContext.research as AnyRow)
        : null;

    const rawClaims =
      research && Array.isArray(research.claims)
        ? research.claims
        : [];

    return rawClaims
      .map((claim: AnyRow) => clean(claim && claim.claim))
      .filter(Boolean)
      .slice(0, 40);
  })();

  const context: DeepContextAnalysis = {
    chapterPurpose: clean(data.chapterPurpose),
    priorDependencies: stringArray(data.priorDependencies),
    futureDependencies: stringArray(data.futureDependencies),
    factsToPreserve: certifiedResearchClaims.length ? certifiedResearchClaims : stringArray(data.factsToPreserve, 40),
    terminology: stringArray(data.terminology, 40),
    voiceRules: stringArray(data.voiceRules),
    continuityRisks: stringArray(data.continuityRisks),
    omissions: stringArray(data.omissions),
  };
  return { context, usage, model };
}

export async function deepDraftStep(input: {
  depth: DeepWorkDepth;
  label: "A" | "B" | "C";
  operation: DeepWorkOperation;
  title: string;
  sourceContent: string;
  targetWords: number;
  plan: DeepWorkPlan;
  context?: DeepContextAnalysis;
}) {
  const approaches: Record<string, string> = {
    A: "máxima claridad, arquitectura lógica y precisión",
    B: "máxima profundidad, fuerza narrativa y capacidad explicativa",
    C: "síntesis editorial: concisión, ritmo, originalidad y utilidad práctica",
  };
  const { data, usage, model } = await generateJson({
    depth: input.depth,
    temperature: input.label === "A" ? 0.55 : 0.7,
    maxOutputTokens: Math.min(30000, Math.max(9000, Math.floor(input.targetWords * 2.4))),
    system: `Eres ${input.label === "A" ? "MULTI_PASS_WRITER" : "ALTERNATIVE_DRAFT_WRITER"}. Produces un candidato independiente de calidad editorial. ${NO_FABRICATION}`,
    prompt: `
CANDIDATO: ${input.label}
ENFOQUE: ${approaches[input.label]}
OPERACIÓN: ${input.operation}
CAPÍTULO: ${input.title}
TARGET_WORDS: ${input.targetWords}
PLAN:
${JSON.stringify(input.plan)}
CONTEXT_ANALYSIS:
${JSON.stringify(input.context || {})}
SOURCE:
${input.sourceContent.slice(0, 75000)}

REGLAS:
- Si operation=IMPROVE o REWRITE, preserva significado editorial, nombres, voz y continuidad. SOURCE no certifica hechos: cuando CONTEXT_ANALYSIS contenga Research, toda cifra, fecha, institución, costo, porcentaje y relación causal debe estar respaldada por los claims certificados del Research.
- Si un claim certificado contiene atribución o procedencia (por ejemplo, «la reacción de la administración afirma...»), conserva esa procedencia explícitamente. No conviertas una declaración atribuida en una determinación independiente.
- Si operation=GENERATE, usa solo hechos presentes en contexto; no rellenes con datos inventados.
- El contenido debe ser un capítulo terminado, no notas ni esquema.

Devuelve JSON:
{
 "content":"texto completo",
 "rationale":"...",
 "strengths":[...],
 "risks":[...]
}`,
  });
  const draft: DeepDraft = {
    label: input.label,
    content: clean(data.content),
    rationale: clean(data.rationale),
    strengths: stringArray(data.strengths),
    risks: stringArray(data.risks),
  };
  if (!draft.content || draft.content.length < 500) {
    throw new Error(`Deep Work: borrador ${input.label} insuficiente.`);
  }
  return { draft, usage, model };
}

export async function criticCouncilStep(input: {
  depth: DeepWorkDepth;
  title: string;
  sourceContent: string;
  plan: DeepWorkPlan;
  context?: DeepContextAnalysis;
  drafts: DeepDraft[];
}) {
  const packed = input.drafts.map((d) => ({ label: d.label, content: d.content.slice(0, 50000) }));
  const { data, usage, model } = await generateJson({
    depth: input.depth,
    temperature: 0.2,
    maxOutputTokens: 10000,
    system: `Eres CRITIC_COUNCIL. Actúas como cinco críticos independientes: STRUCTURE, CLARITY, DEPTH, CONTINUITY y ADVERSARIAL. No apruebes por cortesía. ${NO_FABRICATION}`,
    prompt: `
CAPÍTULO: ${input.title}
PLAN: ${JSON.stringify(input.plan)}
CONTEXT: ${JSON.stringify(input.context || {})}
SOURCE ORIGINAL:
${input.sourceContent.slice(0, 45000)}
DRAFTS:
${JSON.stringify(packed)}

Evalúa comparativamente. Devuelve JSON:
{
 "selectedDrafts":["A","B"],
 "ranking":[{"label":"A","score":8.7,"reason":"..."}],
 "reviews":[
   {"critic":"STRUCTURE","score":8.5,"strengths":[...],"problems":[...],"requiredRepairs":[...]}
 ],
 "synthesisInstructions":[...],
 "fatalProblems":[...]
}`,
  });
  const allowedCritics = new Set(["STRUCTURE", "CLARITY", "DEPTH", "CONTINUITY", "ADVERSARIAL"]);
  const reviews: CriticReview[] = (Array.isArray(data.reviews) ? data.reviews : [])
    .map((r: AnyRow) => ({
      critic: allowedCritics.has(clean(r.critic).toUpperCase())
        ? (clean(r.critic).toUpperCase() as CriticReview["critic"])
        : "ADVERSARIAL",
      score: clampScore(r.score),
      strengths: stringArray(r.strengths),
      problems: stringArray(r.problems),
      requiredRepairs: stringArray(r.requiredRepairs),
    }))
    .slice(0, 12);
  const council: DraftCouncilResult = {
    selectedDrafts: stringArray(data.selectedDrafts, 3),
    ranking: (Array.isArray(data.ranking) ? data.ranking : [])
      .map((r: AnyRow) => ({ label: clean(r.label), score: clampScore(r.score), reason: clean(r.reason) }))
      .filter((r: AnyRow) => r.label),
    reviews,
    synthesisInstructions: stringArray(data.synthesisInstructions, 30),
    fatalProblems: stringArray(data.fatalProblems),
  };
  return { council, usage, model };
}

export async function synthesisStep(input: {
  depth: DeepWorkDepth;
  title: string;
  sourceContent: string;
  targetWords: number;
  plan: DeepWorkPlan;
  context?: DeepContextAnalysis;
  drafts: DeepDraft[];
  council: DraftCouncilResult;
}) {
  const { data, usage, model } = await generateJson({
    depth: input.depth,
    temperature: 0.4,
    maxOutputTokens: Math.min(32000, Math.max(10000, Math.floor(input.targetWords * 2.5))),
    system: `Eres SYNTHESIS_EDITOR. Fusionas lo mejor de candidatos independientes sin crear un collage incoherente. Las atribuciones, reservas y procedencia de los claims certificados son parte inseparable del hecho: no las suprimas ni las conviertas en afirmaciones directas. ${NO_FABRICATION}`,
    prompt: `
CAPÍTULO: ${input.title}
PLAN: ${JSON.stringify(input.plan)}
CONTEXT: ${JSON.stringify(input.context || {})}
COUNCIL: ${JSON.stringify(input.council)}
SOURCE ORIGINAL:
${input.sourceContent.slice(0, 55000)}
DRAFTS:
${JSON.stringify(input.drafts.map((d) => ({ label: d.label, content: d.content.slice(0, 55000) })))}
TARGET_WORDS: ${input.targetWords}

Devuelve JSON:
{"content":"capítulo final sintetizado","rationale":"...","strengths":[...],"risks":[...]}
`,
  });
  const draft: DeepDraft = {
    label: "SYNTHESIS",
    content: clean(data.content),
    rationale: clean(data.rationale),
    strengths: stringArray(data.strengths),
    risks: stringArray(data.risks),
  };
  if (draft.content.length < 500) throw new Error("Deep Work: síntesis insuficiente.");
  return { draft, usage, model };
}

export async function repairStep(input: {
  depth: DeepWorkDepth;
  title: string;
  sourceContent: string;
  candidate: DeepDraft;
  quality: DeepQualityScore;
  targetWords: number;
  context?: DeepContextAnalysis;
  researchContext?: AnyRow;
}) {
  // TOKEN_GUARD_V5.8
  // Estrategia principal: PRUNE, DON'T REWRITE.
  // Si el único problema duro es longitud, Gemini solo ordena oraciones removibles.
  // El texto final se compone localmente a partir del candidato original.

  const primaryModel = clean(
    process.env.DEEP_REPAIR_MODEL ||
    process.env.DEEP_BUDGET_MODEL ||
    process.env.DEEP_FAST_MODEL ||
    "gemini-3.6-flash"
  );
  const deepModel = clean(
    process.env.DEEP_REPAIR_DEEP_MODEL ||
    process.env.DEEP_REPAIR_MODEL ||
    process.env.DEEP_BUDGET_MODEL ||
    process.env.DEEP_FAST_MODEL ||
    "gemini-3.6-flash"
  );
  const targetWords = Math.max(300, Number(input.targetWords || 0));
  const minWords = Math.floor(targetWords * 0.92);
  const maxWords = Math.ceil(targetWords * 1.08);
  const preferredMin = Math.max(minWords, Math.floor(targetWords * 0.98));
  const preferredMax = Math.min(maxWords, Math.ceil(targetWords * 1.02));

  const countWords = (value: string) => clean(value).split(/\s+/).filter(Boolean).length;
  const sanitizeOutput = (value: string) =>
    clean(value)
      .replace(/^```(?:json|markdown|text)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .replace(/<<<BEGIN_[A-Z_]+>>>/gi, "")
      .replace(/<<<END_[A-Z_]+>>>/gi, "")
      .trim();

  const normalize = (value: string) =>
    clean(value)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[–—−]/g, "-")
      .replace(/\s+/g, " ")
      .trim();

  const candidateText = sanitizeOutput(input.candidate.content);
  const candidateWords = countWords(candidateText);

  const factsToPreserve = Array.isArray(input.context?.factsToPreserve)
    ? input.context!.factsToPreserve.map(clean).filter(Boolean).slice(0, 48)
    : [];
  const terminology = Array.isArray(input.context?.terminology)
    ? input.context!.terminology.map(clean).filter(Boolean).slice(0, 48)
    : [];
  const certifiedClaims = Array.isArray(input.researchContext?.claims)
    ? input.researchContext.claims.map((row: AnyRow) => clean(row?.claim)).filter(Boolean).slice(0, 28)
    : [];

  const qualityRepair = JSON.stringify({
    weaknesses: input.quality?.weaknesses || [],
    requiredRepairs: input.quality?.requiredRepairs || [],
    unsupportedNewClaims: input.quality?.unsupportedNewClaims || [],
  });

  const hardAnchorPatterns = [
    /\b(?:Ley|Decreto)\s+\d+(?:-\d+)?\b/gi,
    /\b\d+(?:[.,]\d+)?\s*[–—-]\s*\d+(?:[.,]\d+)?\s*%/g,
    /\b\d+(?:[.,]\d+)?\s*(?:%|MW|MWh|GWh|kWh(?:\s*\/\s*mes)?|US\$|RD\$)\b/gi,
    /\b(?:OPEX|CAPEX|VAD|CRI|curtailment)\b/gi,
  ];

  const tokenizeMeaningful = (value: string) =>
    Array.from(new Set(
      normalize(value)
        .replace(/[^a-z0-9%$-]+/g, " ")
        .split(/\s+/)
        .filter((token) => token.length >= 5 && !["entre", "sobre", "desde", "hasta", "donde", "sector", "sistema", "energia", "electrica", "dominicano", "dominicana"].includes(token))
    ));

  const factKeywordSets = [...factsToPreserve, ...certifiedClaims]
    .map(tokenizeMeaningful)
    .filter((tokens) => tokens.length >= 2);

  const sentenceHasSemanticFact = (sentence: string) => {
    const norm = normalize(sentence);
    return factKeywordSets.some((tokens) => {
      const matched = tokens.filter((token) => norm.includes(token)).length;
      return matched >= Math.min(3, Math.max(2, Math.ceil(tokens.length * 0.45)));
    });
  };

  const sentenceHasHardAnchor = (sentence: string) => {
    for (const pattern of hardAnchorPatterns) {
      pattern.lastIndex = 0;
      if (pattern.test(sentence)) return true;
    }
    return terminology.some((term) => term.length >= 2 && normalize(sentence).includes(normalize(term)));
  };

  type Unit = {
    id: string;
    paragraph: number;
    order: number;
    text: string;
    words: number;
    protected: boolean;
    heading: boolean;
  };

  const units: Unit[] = [];
  const paragraphs = candidateText.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let unitSeq = 0;

  for (let p = 0; p < paragraphs.length; p += 1) {
    const paragraph = paragraphs[p];
    const paragraphWords = countWords(paragraph);
    const heading = paragraphWords <= 16 && !/[.!?]$/.test(paragraph);
    const parts = heading
      ? [paragraph]
      : paragraph.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑÜ¿¡0-9“"(])/u).map((s) => s.trim()).filter(Boolean);

    for (let s = 0; s < parts.length; s += 1) {
      unitSeq += 1;
      const text = parts[s];
      units.push({
        id: `S${String(unitSeq).padStart(3, "0")}`,
        paragraph: p,
        order: s,
        text,
        words: countWords(text),
        heading,
        protected: heading || sentenceHasHardAnchor(text) || sentenceHasSemanticFact(text),
      });
    }
  }

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let calls = 0;
  const modelsUsed: string[] = [];

  const generationConfig = (model: string, maxOutputTokens: number) => {
    const isGemini3 = /^gemini-3(?:\.|[-])/i.test(model);
    const isGemini25 = /^gemini-2\.5(?:[-]|$)/i.test(model);
    const thinkingConfig = isGemini3
      ? { thinkingLevel: "LOW" }
      : isGemini25
        ? { thinkingBudget: 768 }
        : undefined;
    return {
      systemInstruction:
        "Eres PRUNE_RANKER V5.8 de Genelibros. No reescribes prosa. " +
        "Solo ordenas IDs de oraciones redundantes que pueden eliminarse conservando rigor, causalidad, evidencia, continuidad y voz. " +
        "Nunca selecciones información factual necesaria, definiciones técnicas, mecanismos causales, leyes, cifras, atribuciones ni conclusiones imprescindibles.",
      temperature: isGemini3 ? 1.0 : 0.1,
      maxOutputTokens,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    } as unknown;
  };

  const callModel = async (args: { model: string; prompt: string; maxOutputTokens: number }) => {
    const response = await aiClient().models.generateContent({
      model: args.model,
      contents: [{ role: "user", parts: [{ text: args.prompt }] }],
      config: generationConfig(args.model, args.maxOutputTokens),
    });
    calls += 1;
    modelsUsed.push(args.model);
    const u: AnyRow = (response as { usageMetadata?: unknown })?.usageMetadata || (response as { usage?: unknown })?.usage || {};
    const inputTokens = Number(u.promptTokenCount || u.inputTokens || 0) || 0;
    const outputTokens = Number(u.candidatesTokenCount || u.outputTokens || 0) || 0;
    const callTotalTokens = Number(u.totalTokenCount || u.totalTokens || inputTokens + outputTokens) || 0;
    totalInputTokens += inputTokens;
    totalOutputTokens += outputTokens;
    totalTokens += callTotalTokens;
    const text = sanitizeOutput(clean((response as { text?: unknown })?.text));
    if (!text) throw new Error("Deep Work V5.8: el ranker devolvió salida vacía.");
    return text;
  };

  const makeDraft = (content: string, rationale: string) => ({
    draft: {
      label: "REPAIR",
      content: sanitizeOutput(content),
      rationale,
      strengths: [],
      risks: [],
    } as DeepDraft,
    usage: { inputTokens: totalInputTokens, outputTokens: totalOutputTokens, totalTokens, calls },
    model: modelsUsed[modelsUsed.length - 1] || deepModel,
  });

  const compose = (removed: Set<string>) => {
    const grouped = new Map<number, Unit[]>();
    for (const unit of units) {
      if (removed.has(unit.id)) continue;
      if (!grouped.has(unit.paragraph)) grouped.set(unit.paragraph, []);
      grouped.get(unit.paragraph)!.push(unit);
    }
    return Array.from(grouped.keys())
      .sort((a, b) => a - b)
      .map((p) => grouped.get(p)!.sort((a, b) => a.order - b.order).map((u) => u.text).join(" ").trim())
      .filter(Boolean)
      .join("\n\n")
      .trim();
  };

  const parseIds = (raw: string) => {
    const normalized = raw.trim();
    let ids: string[] = [];
    try {
      const first = normalized.indexOf("[");
      const last = normalized.lastIndexOf("]");
      if (first >= 0 && last > first) {
        const parsed = JSON.parse(normalized.slice(first, last + 1));
        if (Array.isArray(parsed)) ids = parsed.map((x) => String(x).toUpperCase());
      }
    } catch {}
    if (!ids.length) ids = normalized.match(/S\d{3}/gi)?.map((x) => x.toUpperCase()) || [];
    return Array.from(new Set(ids));
  };

  // CASO A: candidato demasiado largo. No se reescribe; se poda determinísticamente.
  if (candidateWords > maxWords) {
    const removable = units.filter((unit) => !unit.protected && unit.words >= 4);
    const protectedWords = units.filter((unit) => unit.protected).reduce((sum, unit) => sum + unit.words, 0);
    if (protectedWords > maxWords) {
      throw new Error(`Deep Work V5.8: las unidades protegidas suman ${protectedWords} palabras y exceden el máximo ${maxWords}; requiere estrategia semántica, no poda.`);
    }

    const removalNeeded = Math.max(0, candidateWords - targetWords);
    const rankPrompt = `
CAPÍTULO: ${input.title}
PALABRAS ACTUALES: ${candidateWords}
OBJETIVO FINAL: ${targetWords}; RANGO DURO: ${minWords}-${maxWords}; RANGO PREFERIDO: ${preferredMin}-${preferredMax}.
NECESITAMOS ELIMINAR APROXIMADAMENTE ${removalNeeded} PALABRAS.

QUALITY_REPORT:
${qualityRepair}

Estas son ÚNICAMENTE las oraciones que el código determinó como removibles. Las frases con anclas factuales/técnicas ya fueron excluidas y no están disponibles para borrar.
Devuelve un array JSON con TODOS los IDs removibles ordenados desde el más prescindible/redundante hasta el menos prescindible.
No devuelvas prosa, explicación ni texto reescrito. Solo IDs, por ejemplo: ["S014","S027","S031"].
Prioriza: repetición, retórica genérica, adjetivación, transiciones infladas, duplicación de una idea ya explicada.
Penaliza fuertemente la eliminación de: causalidad, definiciones, ejemplos necesarios, secuencia de ciclos, contraste analítico, conclusión de una sección.

ORACIONES REMOVIBLES:
${removable.map((u) => `${u.id} (${u.words}w): ${u.text}`).join("\n")}
`;

    const rankedRaw = await callModel({
      model: primaryModel,
      prompt: rankPrompt,
      maxOutputTokens: 2600,
    });
    const rankedIds = parseIds(rankedRaw);
    const removableMap = new Map(removable.map((u) => [u.id, u]));
    const safeRank = rankedIds.filter((id) => removableMap.has(id));

    // Si el modelo omitió IDs, se anexan los restantes al final. El modelo decide prioridad;
    // el código decide cuántos borrar y nunca permite caer por debajo del mínimo.
    for (const unit of removable) {
      if (!safeRank.includes(unit.id)) safeRank.push(unit.id);
    }

    const removed = new Set<string>();
    let currentWords = candidateWords;
    for (const id of safeRank) {
      const unit = removableMap.get(id);
      if (!unit) continue;
      const after = currentWords - unit.words;
      if (after < preferredMin) continue;
      removed.add(id);
      currentWords = after;
      if (currentWords <= preferredMax) break;
    }

    let pruned = compose(removed);
    let prunedWords = countWords(pruned);

    // CREDIT_GUARD_V2_DETERMINISTIC_SECOND_PRUNE
    // Si seguimos por encima del máximo, NO compramos otra clasificación.
    // Recorremos el mismo ranking ya validado permitiendo acercarnos hasta el rango duro.
    if (prunedWords > maxWords) {
      for (const id of safeRank) {
        if (removed.has(id)) continue;
        const unit = removableMap.get(id);
        if (!unit) continue;
        const after = prunedWords - unit.words;
        if (after < minWords) continue;
        removed.add(id);
        pruned = compose(removed);
        prunedWords = countWords(pruned);
        if (prunedWords <= maxWords) break;
      }
    }

    if (prunedWords < minWords || prunedWords > maxWords) {
      throw new Error(`Deep Work V5.8: poda no alcanzó rango final; source=${candidateWords}; final=${prunedWords}; requerido=${minWords}-${maxWords}; protected=${units.filter((u) => u.protected).length}/${units.length}; removed=${removed.size}.`);
    }

    return makeDraft(
      pruned,
      `V5.8 deterministic sentence pruning; source=${candidateWords}; final=${prunedWords}; removed=${removed.size}; protected=${units.filter((u) => u.protected).length}/${units.length}`
    );
  }

  // CASO B: ya está en rango. Aquí sí hay defectos editoriales reales de QUALITY.
  // Una reparación de calidad puede reescribir, pero su salida solo se acepta si conserva
  // todas las anclas duras presentes y permanece en el rango del job.
  const anchorStrings: string[] = [];
  for (const pattern of hardAnchorPatterns) {
    pattern.lastIndex = 0;
    for (const match of candidateText.matchAll(pattern)) anchorStrings.push(clean(match[0]));
  }
  for (const term of terminology) {
    if (normalize(candidateText).includes(normalize(term))) anchorStrings.push(term);
  }
  const uniqueAnchors = Array.from(new Map(anchorStrings.map((a) => [normalize(a), a])).values());

  const repairRaw = await callModel({
    model: deepModel,
    maxOutputTokens: Math.max(8000, Math.ceil(targetWords * 3.0)),
    prompt: `
CAPÍTULO: ${input.title}
PALABRAS ACTUALES: ${candidateWords}
OBJETIVO: ${targetWords}; RANGO DURO: ${minWords}-${maxWords}.

QUALITY_REPORT A CORREGIR:
${qualityRepair}

HECHOS A PRESERVAR:
${JSON.stringify(factsToPreserve)}
TERMINOLOGÍA:
${JSON.stringify(terminology)}
ANCLAS LITERALES PRESENTES QUE NO PUEDEN DESAPARECER:
${JSON.stringify(uniqueAnchors)}

Haz una reparación editorial QUIRÚRGICA, no un resumen ni una reescritura desde cero. Conserva estructura, evidencia, unidades, atribuciones y causalidad; corrige únicamente lo señalado por QUALITY. Devuelve exclusivamente el capítulo completo y terminado dentro del rango.

CANDIDATO:
${candidateText}
`,
  });

  const repaired = sanitizeOutput(repairRaw);
  const repairedWords = countWords(repaired);
  const repairedNorm = normalize(repaired);
  const missing = uniqueAnchors.filter((anchor) => !repairedNorm.includes(normalize(anchor)));
  if (repairedWords < minWords || repairedWords > maxWords) {
    throw new Error(`Deep Work V5.8: reparación QUALITY fuera de rango (${repairedWords}; requerido ${minWords}-${maxWords}).`);
  }
  if (missing.length) {
    throw new Error(`Deep Work V5.8: reparación QUALITY perdió anclas: ${JSON.stringify(missing.slice(0, 12))}`);
  }

  return makeDraft(
    repaired,
    `V5.8 surgical quality repair; source=${candidateWords}; final=${repairedWords}; anchors=${uniqueAnchors.length}`
  );
}

export async function deepQualityStep(input: {
  depth: DeepWorkDepth;
  title: string;
  sourceContent: string;
  candidate: DeepDraft;
  context?: DeepContextAnalysis;
}) {
  const { data, usage, model } = await generateJson({
    depth: input.depth,
    temperature: 0.15,
    maxOutputTokens: 7000,
    system: `Eres DEEP_QUALITY_JUDGE. Juzgas con estándar editorial alto y detectas claims nuevos no respaldados. Cuando CONTEXT incluya Research certificado, valida la factualidad contra ese ledger: SOURCE ORIGINAL no certifica hechos. Cualquier cifra, fecha, institución, costo, porcentaje o relación causal que no pueda vincularse al Research debe reportarse en unsupportedNewClaims. La pérdida de atribución o procedencia de un claim certificado es una violación factual aunque las cifras sean correctas. ${NO_FABRICATION}`,
    prompt: `
CAPÍTULO: ${input.title}
SOURCE ORIGINAL:
${input.sourceContent.slice(0, 50000)}
CONTEXT:
${JSON.stringify(input.context || {})}
CANDIDATE_WORD_COUNT_VERIFICADO: ${clean(input.candidate.content).split(/\s+/).filter(Boolean).length}
REGLA DE LONGITUD: no estimes ni recalcules la longitud; usa exclusivamente CANDIDATE_WORD_COUNT_VERIFICADO. No penalices longitud si ese conteo está dentro del rango exigido por el job.
CANDIDATE:
${input.candidate.content.slice(0, 85000)}

Devuelve JSON:
{
 "overallScore":8.9,
 "verdict":"APPROVED|REPAIR|REJECTED",
 "scores":{"structure":0,"depth":0,"clarity":0,"continuity":0,"style":0,"originality":0,"factualDiscipline":0,"usefulness":0,"publishability":0},
 "strengths":[...],"weaknesses":[...],"requiredRepairs":[...],"unsupportedNewClaims":[...]
}`,
  });
  const s = data.scores || {};
  const unsupported = stringArray(data.unsupportedNewClaims, 40);
  const rawVerdict = clean(data.verdict).toUpperCase();
  const overall = clampScore(data.overallScore);
  let verdict: DeepQualityScore["verdict"] = rawVerdict === "APPROVED" ? "APPROVED" : rawVerdict === "REJECTED" ? "REJECTED" : "REPAIR";
  if (unsupported.length) verdict = "REPAIR";
  const quality: DeepQualityScore = {
    overallScore: overall,
    verdict,
    scores: {
      structure: clampScore(s.structure),
      depth: clampScore(s.depth),
      clarity: clampScore(s.clarity),
      continuity: clampScore(s.continuity),
      style: clampScore(s.style),
      originality: clampScore(s.originality),
      factualDiscipline: clampScore(s.factualDiscipline),
      usefulness: clampScore(s.usefulness),
      publishability: clampScore(s.publishability),
    },
    strengths: stringArray(data.strengths),
    weaknesses: stringArray(data.weaknesses),
    requiredRepairs: stringArray(data.requiredRepairs, 30),
    unsupportedNewClaims: unsupported,
  };
  return { quality, usage, model };
}

export function deepModePolicy(depth: DeepWorkDepth) {
  if (depth === "FAST") return { draftCount: 1, maxRepairAttempts: 0, threshold: 8.6, useContext: false, useCouncil: false };
  if (depth === "DEEP") return { draftCount: 2, maxRepairAttempts: 1, threshold: 9.0, useContext: true, useCouncil: true };
  if (depth === "SUPREME") {
    const creditGuardEnabled = !["0", "false", "off"].includes(
      clean(process.env.DEEP_CREDIT_GUARD || "1").toLowerCase()
    );
    return creditGuardEnabled
      ? { draftCount: 2, maxRepairAttempts: 1, threshold: 9.3, useContext: true, useCouncil: true }
      : { draftCount: 3, maxRepairAttempts: 2, threshold: 9.3, useContext: true, useCouncil: true };
  }
  return { draftCount: 3, maxRepairAttempts: 3, threshold: 9.5, useContext: true, useCouncil: true };
}

