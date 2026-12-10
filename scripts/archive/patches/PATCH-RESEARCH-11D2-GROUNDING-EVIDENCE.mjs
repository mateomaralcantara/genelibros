import fs from "node:fs";

const typesFile =
  "src/lib/research-intelligence/types.ts";

const runtimeFile =
  "src/server/research-intelligence-runtime.ts";

const workerFile =
  "api/research-worker.ts";

const testsFile =
  "scripts/research-11d-tests.mjs";

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function write(file, value) {
  fs.writeFileSync(file, value, "utf8");
}

function replaceSection(
  source,
  startMarker,
  endMarker,
  replacement,
  label
) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);

  if (start < 0 || end < 0 || end <= start) {
    throw new Error(
      `No pude localizar sección: ${label}`
    );
  }

  return (
    source.slice(0, start) +
    replacement.trim() +
    "\n\n" +
    source.slice(end)
  );
}

// ==========================================================
// 1. TYPES
// ==========================================================

{
  let source = read(typesFile);

  if (!source.includes("groundingExcerpt?:")) {

    const marker = "  excerpt?: string | null;";

    if (!source.includes(marker)) {
      throw new Error(
        "No encontré ResearchSource.excerpt."
      );
    }

    source = source.replace(
      marker,
      `${marker}
  groundingExcerpt?: string | null;
  groundingSupportCount?: number;`
    );
  }

  write(typesFile, source);

  console.log(
    "✅ ResearchSource soporta grounding evidence."
  );
}

// ==========================================================
// 2. DISCOVERY: groundingChunks + groundingSupports
// ==========================================================

{
  let source = read(runtimeFile);

  const replacement = `
export async function discoverGroundedSources(input: {
  query: ResearchQuery;
}) {
  const response = await ai().models.generateContent({
    model: MODEL,
    contents: [
      {
        role: "user",
        parts: [
          {
            text:
              \`Research this query carefully using Google Search: \${input.query.query}
Prioritize official and primary sources, statistics, government publications,
universities, international organizations and recognized institutions.
Do not fabricate URLs, statistics, dates or citations.
Summarize only evidence supported by Google Search grounding.\`,
          },
        ],
      },
    ],
    config: {
      temperature: 0.1,
      tools: [{ googleSearch: {} }],
    } as any,
  });

  const candidate =
    (response as AnyRow)?.candidates?.[0] || {};

  const metadata =
    candidate?.groundingMetadata ||
    candidate?.grounding_metadata ||
    {};

  const chunks =
    metadata?.groundingChunks ||
    metadata?.grounding_chunks ||
    [];

  const supports =
    metadata?.groundingSupports ||
    metadata?.grounding_supports ||
    [];

  /*
   * Cada groundingSupport enlaza un segmento concreto de la
   * respuesta con uno o varios groundingChunks.
   *
   * Esto permite conservar evidencia vinculada a la fuente
   * aunque la página posteriormente bloquee HTTP directo.
   */
  const supportByChunk =
    new Map<number, string[]>();

  for (const support of supports) {

    const segmentText = clean(
      support?.segment?.text ||
      support?.segment?.content
    );

    const indices =
      support?.groundingChunkIndices ||
      support?.grounding_chunk_indices ||
      [];

    if (
      !segmentText ||
      !Array.isArray(indices)
    ) {
      continue;
    }

    for (const rawIndex of indices) {

      const chunkIndex = Number(rawIndex);

      if (
        !Number.isInteger(chunkIndex) ||
        chunkIndex < 0
      ) {
        continue;
      }

      const current =
        supportByChunk.get(chunkIndex) || [];

      current.push(segmentText);

      supportByChunk.set(
        chunkIndex,
        current
      );
    }
  }

  const sources: ResearchSource[] = [];

  for (
    let chunkIndex = 0;
    chunkIndex < chunks.length;
    chunkIndex += 1
  ) {

    const chunk = chunks[chunkIndex];

    const web =
      chunk?.web ||
      chunk?.groundingChunk?.web;

    const url = clean(
      web?.uri ||
      web?.url
    );

    if (!url) {
      continue;
    }

    try {

      const normalized =
        new URL(url).toString();

      const title =
        clean(web?.title) ||
        new URL(normalized).hostname;

      const rating =
        classifySource(
          normalized,
          title
        );

      const supportSegments =
        Array.from(
          new Set(
            (supportByChunk.get(chunkIndex) || [])
              .map(clean)
              .filter(Boolean)
          )
        );

      const groundingExcerpt =
        supportSegments.length
          ? supportSegments
              .join("\\n")
              .slice(0, 6000)
          : null;

      sources.push({
        id: id("src", normalized),
        url: normalized,
        title,
        publisher: null,
        author: null,
        publishedAt: null,
        retrievedAt:
          new Date().toISOString(),

        sourceClass:
          rating.sourceClass,

        credibilityScore:
          rating.credibilityScore,

        queryIds: [
          input.query.id
        ],

        grounded: true,

        groundingExcerpt,

        groundingSupportCount:
          supportSegments.length,

        extractionStatus:
          "PENDING",
      });

    } catch {
      // URL grounding inválida: ignorar.
    }
  }

  return {
    sources,
    groundingSupports:
      supports.length,

    groundedSources:
      sources.filter(
        source =>
          Boolean(
            clean(source.groundingExcerpt)
          )
      ).length,

    usage:
      usageOf(response as AnyRow),

    model: MODEL,
  };
}
`;

  source = replaceSection(
    source,
    "export async function discoverGroundedSources",
    "export function sourceFromManualUrl",
    replacement,
    "discoverGroundedSources"
  );

  write(runtimeFile, source);

  console.log(
    "✅ Google groundingSupports capturados."
  );
}

// ==========================================================
// 3. MERGE SOURCES: conservar grounding evidence
// ==========================================================

{
  let source = read(runtimeFile);

  const replacement = `
export function mergeSources(
  current: ResearchSource[],
  incoming: ResearchSource[],
) {
  const map =
    new Map<string, ResearchSource>();

  for (
    const source of [
      ...current,
      ...incoming
    ]
  ) {

    const existing =
      map.get(source.url);

    if (!existing) {

      map.set(
        source.url,
        {
          ...source,
        }
      );

      continue;
    }

    existing.queryIds =
      Array.from(
        new Set([
          ...existing.queryIds,
          ...source.queryIds,
        ])
      );

    if (
      source.credibilityScore >
      existing.credibilityScore
    ) {
      existing.credibilityScore =
        source.credibilityScore;

      existing.sourceClass =
        source.sourceClass;
    }

    const groundingParts =
      Array.from(
        new Set([
          ...clean(
            existing.groundingExcerpt
          )
            .split(/\\n+/)
            .map(clean)
            .filter(Boolean),

          ...clean(
            source.groundingExcerpt
          )
            .split(/\\n+/)
            .map(clean)
            .filter(Boolean),
        ])
      );

    existing.groundingExcerpt =
      groundingParts.length
        ? groundingParts
            .join("\\n")
            .slice(0, 6000)
        : null;

    existing.groundingSupportCount =
      groundingParts.length;
  }

  return [...map.values()];
}
`;

  source = replaceSection(
    source,
    "export function mergeSources",
    "export function rankSources",
    replacement,
    "mergeSources"
  );

  write(runtimeFile, source);

  console.log(
    "✅ Grounding evidence preservado al fusionar fuentes."
  );
}

// ==========================================================
// 4. EVIDENCE ANALYST:
//    DIRECT EXTRACT o GOOGLE GROUNDING FALLBACK
// ==========================================================

{
  let source = read(runtimeFile);

  const replacement = `
export async function analyzeEvidence(input: {
  source: ResearchSource;
  questions: ResearchQuestion[];
}) {
  const directText =
    clean(input.source.excerpt);

  const groundingText =
    clean(
      input.source.groundingExcerpt
    );

  const sourceText =
    directText ||
    groundingText;

  const evidenceOrigin =
    directText
      ? "DIRECT_EXTRACT"
      : groundingText
        ? "GOOGLE_SEARCH_GROUNDING_SUPPORT"
        : "NONE";

  if (!sourceText) {
    return {
      evidence:
        [] as ResearchEvidence[],

      usage: {
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      },

      model: MODEL,
    };
  }

  const result =
    await generateJson({

      system: \`
You are EVIDENCE_ANALYST for Genelibros.

Extract ONLY evidence explicitly supported by the supplied source material.

The material can originate from:
1. DIRECT_EXTRACT: text retrieved directly from the public source.
2. GOOGLE_SEARCH_GROUNDING_SUPPORT: a segment explicitly linked by
   Google Search grounding metadata to this source.

Both are usable evidence, but they are NOT permission to invent missing
context.

Never infer missing numbers, dates, quotes, causal relationships,
institutions or conclusions.

Never convert an interpretation into a factual claim.

If the supplied evidence is incomplete or ambiguous:
- lower confidence,
- state the limitation,
- do not fill the gap from memory.

Do not reproduce long copyrighted passages.
Paraphrase compactly.

Return JSON only.
\`,

      prompt: JSON.stringify({
        source: {
          id:
            input.source.id,

          url:
            input.source.url,

          title:
            input.source.title,

          class:
            input.source.sourceClass,

          credibility:
            input.source.credibilityScore,

          origin:
            evidenceOrigin,

          grounding_support_count:
            input.source
              .groundingSupportCount || 0,

          text:
            sourceText,
        },

        questions:
          input.questions,

        output_schema: {
          evidence: [
            {
              questionIds: ["Q1"],
              evidence: "string",
              relevanceScore: 0,
              confidenceScore: 0,
              supports: ["string"],
              limitations: ["string"],
            },
          ],
        },
      }),

      maxOutputTokens: 9000,
    });

  const evidence: ResearchEvidence[] =
    Array.isArray(
      result.data?.evidence
    )
      ? result.data.evidence
          .map(
            (
              e: AnyRow,
              index: number
            ) => ({
              id: id(
                "ev",
                \`\${input.source.id}:\${index}:\${clean(
                  e.evidence
                )}\`
              ),

              sourceId:
                input.source.id,

              questionIds:
                Array.isArray(
                  e.questionIds
                )
                  ? e.questionIds
                      .map(clean)
                      .filter(Boolean)
                  : [],

              evidence:
                clean(e.evidence),

              relevanceScore:
                Math.max(
                  0,
                  Math.min(
                    10,
                    Number(
                      e.relevanceScore || 0
                    )
                  )
                ),

              confidenceScore:
                Math.max(
                  0,
                  Math.min(
                    10,
                    Number(
                      e.confidenceScore || 0
                    )
                  )
                ),

              supports:
                Array.isArray(
                  e.supports
                )
                  ? e.supports
                      .map(clean)
                      .filter(Boolean)
                  : [],

              limitations:
                Array.from(
                  new Set([
                    ...(Array.isArray(
                      e.limitations
                    )
                      ? e.limitations
                          .map(clean)
                          .filter(Boolean)
                      : []),

                    ...(
                      evidenceOrigin ===
                      "GOOGLE_SEARCH_GROUNDING_SUPPORT"
                        ? [
                            "Evidence derived from Google Search grounding support because direct extraction was unavailable.",
                          ]
                        : []
                    ),
                  ])
                ),
            })
          )
          .filter(
            (e: ResearchEvidence) =>
              Boolean(e.evidence)
          )
      : [];

  return {
    evidence,
    usage:
      result.usage,

    model:
      result.model,
  };
}
`;

  source = replaceSection(
    source,
    "export async function analyzeEvidence",
    "export async function buildClaims",
    replacement,
    "analyzeEvidence"
  );

  write(runtimeFile, source);

  console.log(
    "✅ EVIDENCE_ANALYST usa grounding fallback."
  );
}

// ==========================================================
// 5. WORKER:
//    no saltar FAILED si existe grounding evidence
// ==========================================================

{
  let source = read(workerFile);

  const old =
    'if (source.extractionStatus !== "EXTRACTED") {';

  const replacement =
    `if (
        source.extractionStatus !== "EXTRACTED" &&
        !String(source.groundingExcerpt || "").trim()
      ) {`;

  if (!source.includes(old)) {
    throw new Error(
      "No encontré gate EVIDENCE del worker."
    );
  }

  source =
    source.replace(
      old,
      replacement
    );

  /*
   * Persistir texto grounding cuando no existe
   * extracción directa.
   */
  const oldExcerpt = `excerpt: source.excerpt
              ? String(source.excerpt).slice(0, 4000)
              : null,`;

  const newExcerpt = `excerpt:
              source.excerpt || source.groundingExcerpt
                ? String(
                    source.excerpt ||
                    source.groundingExcerpt
                  ).slice(0, 4000)
                : null,`;

  if (
    source.includes(oldExcerpt)
  ) {
    source =
      source.replace(
        oldExcerpt,
        newExcerpt
      );
  }

  const metadataMarker =
    "extractionError: source.extractionError,";

  if (
    source.includes(metadataMarker) &&
    !source.includes(
      "groundingSupportCount: source.groundingSupportCount"
    )
  ) {
    source =
      source.replace(
        metadataMarker,
        `${metadataMarker}
              groundingSupportCount:
                source.groundingSupportCount || 0,
              groundingEvidenceAvailable:
                Boolean(source.groundingExcerpt),
              evidenceFallback:
                !source.excerpt &&
                Boolean(source.groundingExcerpt)
                  ? "GOOGLE_SEARCH_GROUNDING_SUPPORT"
                  : null,`
      );
  }

  write(workerFile, source);

  console.log(
    "✅ Worker procesa fuentes FAILED con grounding evidence."
  );
}

// ==========================================================
// 6. TESTS 11D.2
// ==========================================================

{
  let source = read(testsFile);

  if (
    !source.includes(
      "11D.2 captura groundingSupports"
    )
  ) {

    const marker =
      'check("Discovery usa grounding metadata", runtime.includes("groundingMetadata"));';

    if (!source.includes(marker)) {
      throw new Error(
        "No encontré marker de grounding tests."
      );
    }

    source = source.replace(
      marker,
      `${marker}

check(
  "11D.2 captura groundingSupports",
  runtime.includes("groundingSupports")
);

check(
  "11D.2 preserva groundingExcerpt",
  runtime.includes("groundingExcerpt")
);

check(
  "11D.2 Evidence usa grounding fallback",
  runtime.includes(
    "GOOGLE_SEARCH_GROUNDING_SUPPORT"
  )
);

check(
  "11D.2 worker no descarta grounding evidence",
  worker.includes("source.groundingExcerpt")
);`
    );
  }

  write(testsFile, source);

  console.log(
    "✅ Tests 11D.2 añadidos."
  );
}

// ==========================================================
// 7. VALIDACIÓN ESTÁTICA
// ==========================================================

{
  const runtime =
    read(runtimeFile);

  const worker =
    read(workerFile);

  const types =
    read(typesFile);

  const required = [
    [
      "groundingSupports",
      runtime.includes(
        "groundingSupports"
      ),
    ],
    [
      "groundingExcerpt",
      runtime.includes(
        "groundingExcerpt"
      ),
    ],
    [
      "GROUNDING SUPPORT",
      runtime.includes(
        "GOOGLE_SEARCH_GROUNDING_SUPPORT"
      ),
    ],
    [
      "worker fallback",
      worker.includes(
        "source.groundingExcerpt"
      ),
    ],
    [
      "type groundingExcerpt",
      types.includes(
        "groundingExcerpt?:"
      ),
    ],
  ];

  for (
    const [name, ok]
    of required
  ) {
    if (!ok) {
      throw new Error(
        `Validación falló: ${name}`
      );
    }
  }
}

console.log("");
console.log(
  "=============================================="
);

console.log(
  " GENELIBROS 11D.2 PATCH APLICADO"
);

console.log(
  "=============================================="
);

console.log(
  "✅ Grounding chunks"
);

console.log(
  "✅ Grounding supports"
);

console.log(
  "✅ Evidence fallback"
);

console.log(
  "✅ Direct extraction preservada"
);

console.log(
  "✅ Sin inventar fuentes"
);
