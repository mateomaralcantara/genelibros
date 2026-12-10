/** Contrato común: Libro → Capítulo → Afirmación → Evidencia → Fuente → Cita. Lo comparten OS4, Research 11D, PBI y Bibliografía Express. */
export type SourceRecord = { id: string; doi?: string; url?: string; title: string; apa: string; origin: "research-11d" | "bibliography-express" | "manual" };
export type ClaimRecord = { id: string; chapter: number; text: string; status: "VERIFIED" | "CANDIDATE" | "UNSUPPORTED" | "AUTHORIAL"; citationReady: boolean };
export type EvidenceLink = { claimId: string; sourceId: string; score?: number; quote?: string };
export type EvidenceGraph = { bookId: string; manuscriptVersion?: string; claims: ClaimRecord[]; sources: SourceRecord[]; links: EvidenceLink[] };

export type ContractIssue = { code: "ORPHAN_SOURCE" | "CLAIM_WITHOUT_SOURCE" | "LINK_TO_UNKNOWN" | "FALSE_VERIFICATION" | "DUPLICATE_ID"; detail: string };

export function validateGraph(g: EvidenceGraph): ContractIssue[] {
  const issues: ContractIssue[] = [];
  const claimIds = new Set<string>();
  const sourceIds = new Set<string>();
  for (const c of g.claims) { if (claimIds.has(c.id)) issues.push({ code: "DUPLICATE_ID", detail: c.id }); claimIds.add(c.id); }
  for (const s of g.sources) { if (sourceIds.has(s.id)) issues.push({ code: "DUPLICATE_ID", detail: s.id }); sourceIds.add(s.id); }
  const linkedClaims = new Set<string>();
  const linkedSources = new Set<string>();
  for (const l of g.links) {
    if (!claimIds.has(l.claimId) || !sourceIds.has(l.sourceId)) issues.push({ code: "LINK_TO_UNKNOWN", detail: `${l.claimId}→${l.sourceId}` });
    linkedClaims.add(l.claimId);
    linkedSources.add(l.sourceId);
  }
  for (const c of g.claims) {
    if (c.citationReady && !linkedClaims.has(c.id)) issues.push({ code: "CLAIM_WITHOUT_SOURCE", detail: c.id });
    // VERIFIED exige evidencia citable (quote). Una coincidencia léxica nunca es verificación.
    if (c.status === "VERIFIED" && !g.links.some((l) => l.claimId === c.id && l.quote)) issues.push({ code: "FALSE_VERIFICATION", detail: c.id });
  }
  for (const s of g.sources) if (!linkedSources.has(s.id)) issues.push({ code: "ORPHAN_SOURCE", detail: s.id });
  return issues;
}

type ExpressChapter = { chapter: number; references: Array<{ id: string; doi?: string; url?: string; title: string; apa: string }>; matches: Array<{ claimId: string; referenceId: string; score: number }>; pendingClaims: Array<{ id: string; chapter: number; sentence: string }>; claims?: Array<{ id: string; chapter: number; sentence: string }> };

/** Adaptador: salida de Bibliografía Express → contrato común. Las coincidencias entran como CANDIDATE. */
export function fromBibliographyExpress(bookId: string, chapters: ExpressChapter[], claimTexts: Record<string, string> = {}): EvidenceGraph {
  const sources = new Map<string, SourceRecord>();
  const claims = new Map<string, ClaimRecord>();
  const links: EvidenceLink[] = [];
  for (const ch of chapters) {
    for (const r of ch.references) sources.set(r.id, { id: r.id, doi: r.doi, url: r.url, title: r.title, apa: r.apa, origin: "bibliography-express" });
    for (const m of ch.matches) {
      if (!claims.has(m.claimId)) claims.set(m.claimId, { id: m.claimId, chapter: ch.chapter, text: claimTexts[m.claimId] ?? "", status: "CANDIDATE", citationReady: false });
      links.push({ claimId: m.claimId, sourceId: m.referenceId, score: m.score });
    }
    for (const p of ch.pendingClaims) claims.set(p.id, { id: p.id, chapter: ch.chapter, text: p.sentence, status: "UNSUPPORTED", citationReady: false });
  }
  return { bookId, claims: [...claims.values()], sources: [...sources.values()], links };
}
