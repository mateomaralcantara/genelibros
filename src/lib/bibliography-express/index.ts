import type { ErrorLike } from "../error-like.js";
import type { Chapter, ChapterBibliography, FetchLike, Reference } from "./types.ts";
import { extractClaims, splitChapters, groupBlocks, wordCount } from "./extract.ts";
import { searchCrossref, searchOpenAlex } from "./sources.ts";
import { formatApa7, formatAuthors } from "./apa7.ts";
import { dedupe, isValidReference, lexicalScore, matchClaims } from "./verify.ts";
import { topKeywords } from "./text.ts";

export { formatAuthors, splitChapters, groupBlocks, wordCount, extractClaims, formatApa7, searchCrossref, searchOpenAlex, matchClaims, lexicalScore, dedupe, isValidReference };
export * from "./types.ts";

export type ExpressOptions = {
  fetch: FetchLike;
  minRefs?: number;
  maxRefs?: number;
  fromYear?: number;
  maxQueriesPerChapter?: number;
  rowsPerQuery?: number;
  /** Términos extra (p. ej. en inglés) añadidos a la consulta de capítulo. */
  extraTerms?: string[];
  contact?: string;
  delayMs?: number;
  onProgress?: (msg: string) => void;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function buildQueries(chapter: Chapter, claimsKeywords: string[][], max: number, extra: string[] = []): string[] {
  const chapterKw = topKeywords(`${chapter.title} ${chapter.title} ${chapter.text}`, 6);
  const queries = [[...chapter.title.split(/\s+/).filter((w) => w.length > 3).slice(0, 6), ...chapterKw.slice(0, 3), ...extra].join(" ")];
  for (const kw of claimsKeywords.slice(0, max)) queries.push(kw.slice(0, 5).join(" "));
  return [...new Set(queries.map((q) => q.trim()).filter((q) => q.length > 3))].slice(0, max);
}

export async function buildChapterBibliography(chapter: Chapter, o: ExpressOptions): Promise<ChapterBibliography> {
  const minRefs = o.minRefs ?? 5;
  const maxRefs = o.maxRefs ?? 10;
  const claims = extractClaims(chapter);
  const prioritized = [...claims].sort((a, b) => (a.kind === "NUMERIC" ? -1 : 0) - (b.kind === "NUMERIC" ? -1 : 0));
  const queries = buildQueries(chapter, prioritized.map((c) => c.keywords), o.maxQueriesPerChapter ?? 6, o.extraTerms);
  const warnings: string[] = [];
  let pool: Reference[] = [];

  for (const q of queries) {
    for (const [name, fn] of [["crossref", searchCrossref], ["openalex", searchOpenAlex]] as const) {
      try {
        pool.push(...(await fn(q, { fetch: o.fetch, rows: o.rowsPerQuery ?? 10, fromYear: o.fromYear, contact: o.contact })));
      } catch (e_: unknown) {
        const e = e_ as ErrorLike;
        warnings.push(`${name} falló para "${q}": ${e?.message || e}`);
      }
      if (o.delayMs) await sleep(o.delayMs);
    }
  }

  const valid = dedupe(pool).filter((r) => isValidReference(r));
  const chapterTerms = topKeywords(`${chapter.title} ${chapter.text}`, 14);
  const matches = matchClaims(claims, valid);
  const claimScore = new Map<string, number>();
  for (const m of matches) claimScore.set(m.referenceId, Math.max(claimScore.get(m.referenceId) || 0, m.score));

  const ranked = valid
    .map((r) => ({ r, rel: Math.max(claimScore.get(r.id) || 0, lexicalScore(chapterTerms, r).score) }))
    .filter((x) => x.rel >= 0.2)
    .sort((a, b) => b.rel - a.rel || (b.r.year || 0) - (a.r.year || 0));

  const chosen = ranked.slice(0, maxRefs).map((x) => x.r);
  const chosenIds = new Set(chosen.map((r) => r.id));
  const finalMatches = matches.filter((m) => chosenIds.has(m.referenceId));
  const covered = new Set(finalMatches.map((m) => m.claimId));
  const pendingClaims = claims.filter((c) => !covered.has(c.id));

  if (chosen.length < minRefs) warnings.push(`Solo ${chosen.length} referencias pertinentes (mínimo objetivo ${minRefs}). No se rellenó con fuentes decorativas.`);
  const references = chosen
    .map((r) => ({ ...r, apa: formatApa7(r) }))
    .sort((a, b) => a.apa.localeCompare(b.apa, "es"));

  return {
    chapter: chapter.number,
    title: chapter.title,
    references,
    matches: finalMatches,
    pendingClaims,
    stats: { claims: claims.length, withCandidate: covered.size, pending: pendingClaims.length, references: references.length, queries: queries.length },
    warnings,
  };
}

export async function buildBibliographyExpress(manuscript: string | Chapter[], o: ExpressOptions) {
  const chapters = typeof manuscript === "string" ? splitChapters(manuscript) : manuscript;
  const results: ChapterBibliography[] = [];
  for (const ch of chapters) {
    o.onProgress?.(`Capítulo ${ch.number}: ${ch.title || "(sin título)"}`);
    results.push(await buildChapterBibliography(ch, o));
  }
  const all = new Map<string, string>();
  for (const r of results) for (const ref of r.references) all.set(ref.id, ref.apa);
  const consolidated = [...all.values()].sort((a, b) => a.localeCompare(b, "es"));
  return { chapters: results, consolidated, llmCalls: 0 as const };
}

export function renderMarkdown(result: Awaited<ReturnType<typeof buildBibliographyExpress>>): string {
  const out: string[] = ["# Bibliografía por capítulo (Bibliografía Express)", "", "> Referencias reales localizadas en Crossref y OpenAlex. La coincidencia con cada afirmación es léxica y **requiere revisión humana**; las afirmaciones sin candidato quedan como pendientes.", ""];
  for (const c of result.chapters) {
    out.push(`## Capítulo ${c.chapter}${c.title ? `: ${c.title}` : ""}`, "");
    if (c.references.length) c.references.forEach((r) => out.push(`- ${r.apa}`));
    else out.push("_Sin referencias pertinentes encontradas._");
    out.push("", `Afirmaciones detectadas: ${c.stats.claims} · con fuente candidata: ${c.stats.withCandidate} · pendientes: ${c.stats.pending}`);
    for (const w of c.warnings) out.push(`- ⚠ ${w}`);
    if (c.pendingClaims.length) {
      out.push("", "<details><summary>Afirmaciones pendientes de respaldo</summary>", "");
      c.pendingClaims.slice(0, 15).forEach((p) => out.push(`- ${p.sentence}`));
      out.push("", "</details>");
    }
    out.push("");
  }
  out.push("## Bibliografía consolidada", "", ...result.consolidated.map((a) => `- ${a}`), "");
  return out.join("\n");
}
