import fs from "node:fs";

const file =
  "src/server/research-intelligence-runtime.ts";

let src =
  fs.readFileSync(file, "utf8");

function must(ok, message) {
  if (!ok) throw new Error(message);
}

function section(text, start, end, label) {
  const a = text.indexOf(start);
  must(a >= 0, `No encontré inicio: ${label}`);

  const b = text.indexOf(end, a + start.length);
  must(b > a, `No encontré final: ${label}`);

  return {
    start: a,
    end: b,
    text: text.slice(a, b)
  };
}


// ============================================================
// 1. HELPERS DETERMINISTAS 11D.5
// ============================================================

if (!src.includes("function stableGapFingerprint(")) {

  const marker =
    "function usageOf(response: AnyRow)";

  const pos =
    src.indexOf(marker);

  must(
    pos >= 0,
    "No encontré usageOf()."
  );

  const helpers = `
/**
 * ============================================================
 * 11D.5 — CRITICAL EVIDENCE RESOLVER
 * ============================================================
 */

function normalizeGapFingerprintText(value: unknown) {
  const stop = new Set([
    "the","and","for","with","from","that",
    "de","del","la","las","el","los","y",
    "para","por","con","que","una","uno",
    "missing","lack","required","requires"
  ]);

  return Array.from(
    new Set(
      String(value || "")
        .normalize("NFKD")
        .replace(/[\\u0300-\\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\\s+/g)
        .filter(
          token =>
            token.length > 2 &&
            !stop.has(token)
        )
    )
  )
    .sort()
    .join("|");
}

function stableGapFingerprint(value: unknown) {
  const normalized =
    normalizeGapFingerprintText(value);

  return makeId(
    "gapfp",
    normalized ||
      clean(value) ||
      "unknown-gap"
  );
}

function researchSourceAuthorityKey(source: any) {
  const raw =
    clean(source?.url);

  if (!raw) {
    return String(
      source?.id || "unknown"
    );
  }

  try {
    const url =
      new URL(raw);

    return url.hostname
      .toLowerCase()
      .replace(/^www\\./, "");
  }
  catch {
    return raw.toLowerCase();
  }
}

function evidenceContainsNumber(
  evidence: any,
  value: number
) {
  if (!Number.isFinite(value)) {
    return false;
  }

  const text =
    String(evidence?.evidence || "")
      .replace(/\\s+/g, " ");

  const variants = [
    String(value),
    value.toFixed(1),
    value.toFixed(2),
    value.toFixed(3)
  ];

  return variants.some(
    variant =>
      text.includes(variant)
  );
}

function calculateResolverDerivations(
  proposals: any[],
  evidence: any[]
) {
  const evidenceMap =
    new Map(
      (evidence || []).map(
        item => [
          String(item?.id || ""),
          item
        ]
      )
    );

  const calculations: any[] = [];

  for (
    const proposal of
    Array.isArray(proposals)
      ? proposals
      : []
  ) {
    const operation =
      clean(proposal?.operation)
        .toUpperCase();

    if (
      ![
        "RATIO_PERCENT",
        "SUM",
        "DIFFERENCE"
      ].includes(operation)
    ) {
      continue;
    }

    const leftValue =
      Number(proposal?.left?.value);

    const rightValue =
      Number(proposal?.right?.value);

    const leftEvidenceId =
      clean(proposal?.left?.evidenceId);

    const rightEvidenceId =
      clean(proposal?.right?.evidenceId);

    const leftEvidence =
      evidenceMap.get(leftEvidenceId);

    const rightEvidence =
      evidenceMap.get(rightEvidenceId);

    if (
      !leftEvidence ||
      !rightEvidence ||
      !Number.isFinite(leftValue) ||
      !Number.isFinite(rightValue)
    ) {
      continue;
    }

    if (
      !evidenceContainsNumber(
        leftEvidence,
        leftValue
      ) ||
      !evidenceContainsNumber(
        rightEvidence,
        rightValue
      )
    ) {
      continue;
    }

    let result: number | null = null;

    if (operation === "RATIO_PERCENT") {
      if (rightValue === 0) continue;

      result =
        (leftValue / rightValue) * 100;
    }

    if (operation === "SUM") {
      result =
        leftValue + rightValue;
    }

    if (operation === "DIFFERENCE") {
      result =
        leftValue - rightValue;
    }

    if (
      result === null ||
      !Number.isFinite(result)
    ) {
      continue;
    }

    calculations.push({
      id: makeId(
        "calc",
        [
          operation,
          leftEvidenceId,
          rightEvidenceId,
          leftValue,
          rightValue
        ].join(":")
      ),

      type:
        "DERIVED_OFFICIAL_CALCULATION",

      operation,

      left: {
        value: leftValue,
        evidenceId: leftEvidenceId
      },

      right: {
        value: rightValue,
        evidenceId: rightEvidenceId
      },

      result:
        Number(result.toFixed(6)),

      expectedUnit:
        clean(proposal?.expectedUnit) ||
        (
          operation === "RATIO_PERCENT"
            ? "%"
            : null
        ),

      note:
        clean(proposal?.note)
    });
  }

  return calculations;
}

`;

  src =
    src.slice(0, pos) +
    helpers +
    src.slice(pos);

  console.log(
    "✅ Helpers deterministas 11D.5 instalados."
  );
}
else {
  console.log(
    "ℹ️ Helpers 11D.5 ya existían."
  );
}


// ============================================================
// 2. CITATION AUDITOR — AUTORIDAD INDEPENDIENTE
// ============================================================

{
  const current =
    section(
      src,
      "export async function auditCitations(",
      "export async function detectResearchGaps(",
      "auditCitations"
    );

  if (
    !current.text.includes(
      "researchSourceAuthorityKey"
    )
  ) {
    const replacement = `
export async function auditCitations(
  input:{
    claims:ResearchClaim[];
    sources:ResearchSource[]
  }
){
  const map =
    new Map(
      input.sources.map(
        source => [
          source.id,
          source
        ]
      )
    );

  return input.claims.map(
    claim => {

      const sources =
        claim.sourceIds
          .map(id => map.get(id))
          .filter(Boolean)
          as ResearchSource[];

      const strong =
        sources.filter(
          source =>
            ["A","B"].includes(
              source.sourceClass
            ) &&
            source.credibilityScore >= 7.5
        );

      const authorities =
        new Set(
          strong.map(
            source =>
              researchSourceAuthorityKey(
                source
              )
          )
        );

      const primaryA =
        sources.some(
          source =>
            source.sourceClass === "A" &&
            source.credibilityScore >= 8
        );

      const sourceIntegrity =
        primaryA ||
        authorities.size >= 2;

      return {
        ...claim,

        citationReady:
          Boolean(claim.citationReady) &&
          sources.length > 0 &&
          claim.evidenceIds.length > 0 &&
          sourceIntegrity &&
          claim.status !== "UNVERIFIED"
      };
    }
  );
}


`;

    src =
      src.slice(0, current.start) +
      replacement +
      src.slice(current.end);

    console.log(
      "✅ Citation Auditor endurecido."
    );
  }
}


// ============================================================
// 3. GAP DETECTOR — FINGERPRINT ESTABLE
// ============================================================

{
  const current =
    section(
      src,
      "export async function detectResearchGaps(",
      "export async function buildDossier(",
      "detectResearchGaps"
    );

  if (
    !current.text.includes(
      "stableGapFingerprint"
    )
  ) {
    const replacement = `
export async function detectResearchGaps(
  input:{
    topic:string;
    questions:ResearchQuestion[];
    claims:ResearchClaim[];
    evidence:ResearchEvidence[];
    sources:ResearchSource[]
  }
){
  const r =
    await generateJson({
      system:
        "You are RESEARCH_GAP_DETECTOR. " +
        "Re-evaluate the FULL CURRENT evidence set after every research pass. " +
        "Identify only material gaps that remain insufficiently supported. " +
        "Missing primary source, stale statistic, single-source dependency or unresolved contradiction is a gap. " +
        "Do not repeat a gap already resolved by newer explicit evidence. " +
        "A CRITICAL gap must represent an essential factual requirement still missing for safe writing. " +
        "Never downgrade or close a gap without explicit supplied evidence. " +
        "Never fill missing facts from memory. Do not invent facts. Return JSON only.",

      prompt:
        JSON.stringify({
          ...input,

          sources:
            input.sources.map(
              source => ({
                id: source.id,
                url: source.url,
                class:
                  source.sourceClass,
                credibility:
                  source.credibilityScore
              })
            ),

          output_schema: {
            gaps: [
              {
                gap: "string",
                severity:
                  "CRITICAL|HIGH|MEDIUM|LOW",
                recommendedQueries: [
                  "string"
                ]
              }
            ]
          }
        })
    });

  const severityRank: Record<string, number> = {
    CRITICAL: 4,
    HIGH: 3,
    MEDIUM: 2,
    LOW: 1
  };

  const byFingerprint =
    new Map<string, any>();

  for (
    const raw of
    Array.isArray(r.data?.gaps)
      ? r.data.gaps
      : []
  ) {
    const gapText =
      clean(raw?.gap);

    if (!gapText) continue;

    const rawSeverity =
      clean(raw?.severity);

    const severity =
      [
        "CRITICAL",
        "HIGH",
        "MEDIUM",
        "LOW"
      ].includes(rawSeverity)
        ? rawSeverity
        : "MEDIUM";

    const fingerprint =
      stableGapFingerprint(
        gapText
      );

    const item: any = {
      id:
        makeId(
          "gap",
          fingerprint
        ),

      fingerprint,

      gap:
        gapText,

      severity,

      recommendedQueries:
        Array.isArray(
          raw?.recommendedQueries
        )
          ? raw.recommendedQueries
              .map(clean)
              .filter(Boolean)
          : []
    };

    const existing =
      byFingerprint.get(
        fingerprint
      );

    if (
      !existing ||
      severityRank[item.severity] >
      severityRank[existing.severity]
    ) {
      byFingerprint.set(
        fingerprint,
        item
      );
    }
  }

  return {
    gaps:
      Array.from(
        byFingerprint.values()
      ) as ResearchGap[],

    usage:
      r.usage,

    model:
      r.model
  };
}


/**
 * 11D.5 — CRITICAL EVIDENCE RESOLVER
 */
export async function resolveBlockingResearchGaps(
  input:{
    topic:string;
    gaps:ResearchGap[];
    evidence:ResearchEvidence[];
    sources:ResearchSource[];
    claims:ResearchClaim[];
    contradictions:ResearchContradiction[];
  }
){
  const blockers =
    (input.gaps || [])
      .filter(
        gap =>
          ["CRITICAL","HIGH"]
            .includes(
              gap.severity
            )
      );

  if (!blockers.length) {
    return {
      resolutions: [],
      calculations: [],
      usage: {
        calls: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0
      } as ResearchUsage,
      model: MODEL
    };
  }

  const r =
    await generateJson({
      system:
        "You are CRITICAL_EVIDENCE_RESOLVER. " +
        "Resolve only supplied CRITICAL/HIGH blockers. " +
        "Use ONLY supplied sources and evidence. " +
        "Do not fill facts from memory. " +
        "RESOLVED requires explicit evidence satisfying the full requirement. " +
        "A required official or primary source cannot be replaced by secondary commentary. " +
        "For apparent contradictions normalize amount, currency, unit, as-of date, period, entity scope, obligation type and status. " +
        "Different periods, scopes or definitions are not automatically contradictions. " +
        "If insufficient, return OPEN or PARTIAL and at most two targeted search queries. " +
        "Do not invent URLs. Return JSON only.",

      prompt:
        JSON.stringify({
          topic:
            input.topic,

          gaps:
            blockers.map(
              (gap: any) => ({
                id:
                  gap.id,

                fingerprint:
                  gap.fingerprint ||
                  stableGapFingerprint(
                    gap.gap
                  ),

                severity:
                  gap.severity,

                gap:
                  gap.gap,

                recommendedQueries:
                  gap.recommendedQueries
              })
            ),

          evidence:
            input.evidence.map(
              evidence => ({
                id:
                  evidence.id,

                sourceId:
                  evidence.sourceId,

                confidence:
                  evidence.confidenceScore,

                evidence:
                  String(
                    evidence.evidence || ""
                  ).slice(0, 2000)
              })
            ),

          sources:
            input.sources.map(
              source => ({
                id:
                  source.id,

                title:
                  source.title,

                url:
                  source.url,

                sourceClass:
                  source.sourceClass,

                credibility:
                  source.credibilityScore
              })
            ),

          claims:
            input.claims,

          contradictions:
            input.contradictions,

          output_schema: {
            resolutions: [
              {
                gapId: "gap_x",

                status:
                  "OPEN|PARTIAL|RESOLVED",

                requirementType:
                  "PRIMARY_SOURCE|CORROBORATION|CONTRADICTION|NUMERIC_METRIC|CONTRACTUAL|OTHER",

                rationale:
                  "string",

                evidenceIds: [
                  "ev_x"
                ],

                sourceIds: [
                  "src_x"
                ],

                contradictionStatus:
                  "NOT_APPLICABLE|CONTRADICTION_CONFIRMED|APPARENT_CONTRADICTION_RESOLVED_BY_SCOPE|NOT_COMPARABLE",

                targetedQueries: [
                  "string"
                ]
              }
            ],

            calculations: [
              {
                operation:
                  "RATIO_PERCENT|SUM|DIFFERENCE",

                left: {
                  value: 0,
                  evidenceId: "ev_x"
                },

                right: {
                  value: 0,
                  evidenceId: "ev_y"
                },

                expectedUnit:
                  "string",

                note:
                  "string"
              }
            ]
          }
        }),

      maxOutputTokens:
        12000
    });

  const gapMap =
    new Map(
      blockers.map(
        gap => [
          gap.id,
          gap
        ]
      )
    );

  const evidenceMap =
    new Map(
      input.evidence.map(
        item => [
          item.id,
          item
        ]
      )
    );

  const sourceMap =
    new Map(
      input.sources.map(
        item => [
          item.id,
          item
        ]
      )
    );

  const resolutions: any[] = [];

  for (
    const raw of
    Array.isArray(r.data?.resolutions)
      ? r.data.resolutions
      : []
  ) {
    const gapId =
      clean(raw?.gapId);

    const gap: any =
      gapMap.get(gapId);

    if (!gap) continue;

    const evidenceIds =
      Array.isArray(
        raw?.evidenceIds
      )
        ? raw.evidenceIds
            .map(clean)
            .filter(
              (id: string) =>
                evidenceMap.has(id)
            )
        : [];

    const sourceIds =
      Array.from(
        new Set<string>(
          Array.isArray(
            raw?.sourceIds
          )
            ? raw.sourceIds
                .map(clean)
                .filter(
                  (id: string) =>
                    sourceMap.has(id)
                )
            : []
        )
      );

    const sources =
      sourceIds
        .map(
          id =>
            sourceMap.get(id)
        )
        .filter(Boolean)
        as ResearchSource[];

    const authorities =
      new Set(
        sources
          .filter(
            source =>
              ["A","B"].includes(
                source.sourceClass
              ) &&
              source.credibilityScore >= 7.5
          )
          .map(
            source =>
              researchSourceAuthorityKey(
                source
              )
          )
      );

    const primaryA =
      sources.some(
        source =>
          source.sourceClass === "A" &&
          source.credibilityScore >= 8
      );

    const gapText =
      clean(gap.gap)
        .toLowerCase();

    const requiresPrimary =
      /official|primary|audit|audited|estado financiero|ministerio|superintendencia|digepres|agreement|contract|contrato/.test(
        gapText
      );

    const requiresIndependent =
      /corrobor|contradict|conflict|single-source|independent|dependenc/.test(
        gapText
      );

    const rawStatus =
      clean(raw?.status);

    let status =
      [
        "OPEN",
        "PARTIAL",
        "RESOLVED"
      ].includes(rawStatus)
        ? rawStatus
        : "OPEN";

    if (status === "RESOLVED") {
      const baseEvidence =
        evidenceIds.length > 0 &&
        sourceIds.length > 0;

      const primarySatisfied =
        !requiresPrimary ||
        primaryA;

      const independentSatisfied =
        !requiresIndependent ||
        authorities.size >= 2;

      const strongSatisfied =
        primaryA ||
        authorities.size >= 1;

      if (
        !baseEvidence ||
        !primarySatisfied ||
        !independentSatisfied ||
        !strongSatisfied
      ) {
        status =
          baseEvidence
            ? "PARTIAL"
            : "OPEN";
      }
    }

    resolutions.push({
      gapId,

      fingerprint:
        gap.fingerprint ||
        stableGapFingerprint(
          gap.gap
        ),

      severity:
        gap.severity,

      status,

      requirementType:
        clean(
          raw?.requirementType
        ) || "OTHER",

      rationale:
        clean(raw?.rationale),

      evidenceIds,

      sourceIds,

      independentStrongAuthorities:
        authorities.size,

      primarySourceSatisfied:
        primaryA,

      contradictionStatus:
        clean(
          raw?.contradictionStatus
        ) ||
        "NOT_APPLICABLE",

      targetedQueries:
        status === "RESOLVED"
          ? []
          : Array.from(
              new Set<string>(
                Array.isArray(
                  raw?.targetedQueries
                )
                  ? raw.targetedQueries
                      .map(clean)
                      .filter(Boolean)
                  : []
              )
            ).slice(0, 2)
    });
  }

  for (
    const blocker: any
    of blockers
  ) {
    if (
      resolutions.some(
        item =>
          item.gapId === blocker.id
      )
    ) {
      continue;
    }

    resolutions.push({
      gapId:
        blocker.id,

      fingerprint:
        blocker.fingerprint ||
        stableGapFingerprint(
          blocker.gap
        ),

      severity:
        blocker.severity,

      status:
        "OPEN",

      requirementType:
        "OTHER",

      rationale:
        "Resolver returned no validated disposition.",

      evidenceIds:
        [],

      sourceIds:
        [],

      independentStrongAuthorities:
        0,

      primarySourceSatisfied:
        false,

      contradictionStatus:
        "NOT_APPLICABLE",

      targetedQueries:
        Array.isArray(
          blocker.recommendedQueries
        )
          ? blocker.recommendedQueries
              .map(clean)
              .filter(Boolean)
              .slice(0, 2)
          : []
    });
  }

  return {
    resolutions,

    calculations:
      calculateResolverDerivations(
        r.data?.calculations,
        input.evidence
      ),

    usage:
      r.usage,

    model:
      r.model
  };
}


`;

    src =
      src.slice(0, current.start) +
      replacement +
      src.slice(current.end);

    console.log(
      "✅ Gap fingerprints + Critical Resolver instalados."
    );
  }
}


fs.writeFileSync(
  file,
  src,
  "utf8"
);

const checks = [
  "stableGapFingerprint",
  "researchSourceAuthorityKey",
  "DERIVED_OFFICIAL_CALCULATION",
  "resolveBlockingResearchGaps",
  "APPARENT_CONTRADICTION_RESOLVED_BY_SCOPE"
];

for (const check of checks) {
  must(
    src.includes(check),
    `Falta marcador: ${check}`
  );

  console.log(
    "✅",
    check
  );
}

console.log("");
console.log(
  "11D.5 RUNTIME PATCH OK"
);

