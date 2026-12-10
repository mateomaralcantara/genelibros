import type { Claim, ClaimMatch, Reference } from "./types.ts";
import { norm, tokenize } from "./text.ts";

export const MIN_YEAR_SANITY = 1900;

/** Una referencia es utilizable solo si tiene lo mínimo para citarse y localizarse. */
export function isValidReference(r: Reference, now = new Date().getFullYear()): boolean {
  if (!r.title || r.title.length < 8) return false;
  if (r.year && (r.year < MIN_YEAR_SANITY || r.year > now + 1)) return false;
  if (!r.doi && !r.url) return false;
  if (!r.authors.length && !r.container && !r.publisher) return false;
  return true;
}

const titleKey = (r: Reference) => `${norm(r.title).replace(/[^a-z0-9]+/g, " ").trim().slice(0, 90)}:${r.year ?? ""}`;

/** Deduplica por DOI y, además, por título+año (misma obra con DOI/handle distintos). */
export function dedupe(refs: Reference[]): Reference[] {
  const merge = (prev: Reference, r: Reference): Reference => ({
    ...prev,
    abstract: prev.abstract || r.abstract,
    authors: prev.authors.length >= r.authors.length ? prev.authors : r.authors,
    container: prev.container || r.container,
    publisher: prev.publisher || r.publisher,
    volume: prev.volume || r.volume,
    issue: prev.issue || r.issue,
    pages: prev.pages || r.pages,
    doi: prev.doi || r.doi,
  });
  const byDoi = new Map<string, Reference>();
  const byTitle = new Map<string, Reference>();
  const out: Reference[] = [];
  for (const r of refs) {
    const existing = (r.doi && byDoi.get(r.doi)) || byTitle.get(titleKey(r));
    if (existing) {
      const merged = merge(existing, r);
      Object.assign(existing, merged);
      if (merged.doi) byDoi.set(merged.doi, existing);
      continue;
    }
    const copy = { ...r };
    out.push(copy);
    if (copy.doi) byDoi.set(copy.doi, copy);
    byTitle.set(titleKey(copy), copy);
  }
  return out;
}

/** Solapamiento léxico entre términos y título/resumen. Es evidencia de pertinencia, NO de que la fuente respalde la afirmación. */
export function lexicalScore(terms: string[], ref: Reference): { score: number; matched: string[]; titleHits: number } {
  const unique = [...new Set(terms.map(norm))].filter(Boolean);
  if (!unique.length) return { score: 0, matched: [], titleHits: 0 };
  const title = new Set(tokenize(norm(ref.title)).concat(norm(ref.title).split(/\W+/)));
  const abs = norm(ref.abstract || "");
  const matched: string[] = [];
  let titleHits = 0;
  let absHits = 0;
  for (const t of unique) {
    if (title.has(t)) { titleHits++; matched.push(t); }
    else if (abs.includes(t)) { absHits++; matched.push(t); }
  }
  return { score: Math.min(1, (2 * titleHits + absHits) / (2 * unique.length)), matched, titleHits };
}

export function matchClaims(claims: Claim[], refs: Reference[], minScore = 0.3): ClaimMatch[] {
  const out: ClaimMatch[] = [];
  for (const c of claims) {
    const scored = refs
      .map((r) => ({ r, ...lexicalScore(c.keywords, r) }))
      .filter((x) => x.score >= minScore && (x.titleHits >= 2 || (x.titleHits >= 1 && x.score >= 0.5)))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    for (const s of scored) out.push({ claimId: c.id, referenceId: s.r.id, score: Number(s.score.toFixed(3)), matchedTerms: s.matched, status: "CANDIDATE" });
  }
  return out;
}
