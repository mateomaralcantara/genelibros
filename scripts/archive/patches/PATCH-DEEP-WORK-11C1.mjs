import fs from "node:fs";

const file = process.argv[2];

if (!file || !fs.existsSync(file)) {
  throw new Error("No encontré deep-work-runtime.ts");
}

let source = fs.readFileSync(file, "utf8");

const start = source.indexOf("async function generateJson(");
const end = source.indexOf("\nconst NO_FABRICATION", start);

if (start < 0 || end < 0) {
  throw new Error("No encontré generateJson de 11C.");
}

const replacement = `async function generateJson(input: {
  depth: DeepWorkDepth;
  system: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
}) {
  const model = modelFor(input.depth);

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

  for (let attempt = 1; attempt <= 3; attempt += 1) {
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
      } as any,
    });

    const callUsage = usageOf(response as any);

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

    const text = clean((response as any)?.text);

    if (!text) {
      throw new Error(
        \`Deep Work: \${model} devolvió respuesta vacía.\`,
      );
    }

    const finishReason = clean(
      (response as any)?.candidates?.[0]?.finishReason,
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
        (error as any)?.message || error,
      );

      const looksTruncated =
        finishReason.includes("MAX_TOKENS") ||
        /unterminated string/i.test(message) ||
        /unexpected end of json/i.test(message) ||
        /unexpected end of input/i.test(message);

      if (!looksTruncated) {
        throw error;
      }

      if (attempt >= 3 || maxOutputTokens >= 32000) {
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
        \`[Deep Work] Respuesta truncada. Reintento \${attempt + 1}/3: \${previous} -> \${maxOutputTokens} tokens.\`,
      );
    }
  }

  throw (
    lastError ||
    new Error("Deep Work: generación JSON falló.")
  );
}
`;

source =
  source.slice(0, start) +
  replacement +
  source.slice(end);

fs.writeFileSync(file, source, "utf8");

console.log("✅ Deep Work 11C.1 aplicado.");
console.log("✅ Retry automático para JSON truncado.");
console.log("✅ Escalamiento de salida hasta 32,000 tokens.");
console.log("✅ Usage de reintentos contabilizado.");
