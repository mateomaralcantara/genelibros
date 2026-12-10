import crypto from "node:crypto";
import type { ResearchUsage } from "../lib/research-intelligence/types.js";
import { GoogleGenAI } from "@google/genai";




export type AnyRow = Record<string, any>;

export const MODEL = process.env.RESEARCH_DEEP_MODEL || process.env.REFINERY_DEEP_MODEL || process.env.OS4_DEEP_MODEL || "gemini-3.6-flash";

export const MAX_EXTRACT_CHARS = 30000;

export const MAX_FETCH_BYTES = 2_000_000;

export const FETCH_TIMEOUT_MS = 15000;

export const MAX_REDIRECTS = 3;


export const clean = (v: unknown) => typeof v === "string" ? v.trim() : "";

export const makeId = (prefix: string, seed: string) => `${prefix}_${crypto.createHash("sha256").update(seed).digest("hex").slice(0, 16)}`;



/**
 * ============================================================
 * 11D.5 — CRITICAL EVIDENCE RESOLVER
 * ============================================================
 */

export function normalizeGapFingerprintText(value: unknown) {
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
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/g)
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


export function stableGapFingerprint(value: unknown) {
  const normalized =
    normalizeGapFingerprintText(value);

  return makeId(
    "gapfp",
    normalized ||
      clean(value) ||
      "unknown-gap"
  );
}


export function researchSourceAuthorityKey(source: any) {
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
      .replace(/^www\./, "");
  }
  catch {
    return raw.toLowerCase();
  }
}


export function evidenceContainsNumber(
  evidence: any,
  value: number
) {
  if (!Number.isFinite(value)) {
    return false;
  }

  const text =
    String(evidence?.evidence || "")
      .replace(/\s+/g, " ");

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


export function calculateResolverDerivations(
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


export function usageOf(response: AnyRow): ResearchUsage {
  const u = response?.usageMetadata || {};
  return {
    calls: 1,
    inputTokens: Number(u.promptTokenCount || 0),
    outputTokens: Number(u.candidatesTokenCount || 0),
    totalTokens: Number(u.totalTokenCount || 0),
  };
}


export function addUsage(a?: ResearchUsage, b?: ResearchUsage): ResearchUsage {
  return {
    calls: Number(a?.calls || 0) + Number(b?.calls || 0),
    inputTokens: Number(a?.inputTokens || 0) + Number(b?.inputTokens || 0),
    outputTokens: Number(a?.outputTokens || 0) + Number(b?.outputTokens || 0),
    totalTokens: Number(a?.totalTokens || 0) + Number(b?.totalTokens || 0),
  };
}


export function ai() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Falta GEMINI_API_KEY server-side.");
  return new GoogleGenAI({ apiKey: key });
}


export function balancedJson(text: string) {
  const raw = clean(text).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const positions = [raw.indexOf("{"), raw.indexOf("[")].filter((x) => x >= 0).sort((a, b) => a - b);
  if (!positions.length) return raw;
  const start = positions[0];
  const opener = raw[start];
  const closer = opener === "{" ? "}" : "]";
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const c = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === opener) depth += 1;
    if (c === closer) depth -= 1;
    if (depth === 0) return raw.slice(start, i + 1);
  }
  return raw.slice(start);
}


export function parseJson(text: string): AnyRow {
  const candidate = balancedJson(text);
  try { return JSON.parse(candidate); }
  catch (first: any) {
    const repaired = candidate.replace(/,\s*([}\]])/g, "$1").replace(/\u0000/g, "");
    try { return JSON.parse(repaired); }
    catch {
      throw new Error(`Research Intelligence: respuesta JSON inválida. ${first?.message || first}. Preview: ${repaired.slice(0, 500).replace(/\s+/g, " ")}`);
    }
  }
}
