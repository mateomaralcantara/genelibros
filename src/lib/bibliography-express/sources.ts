import type { Author, FetchLike, Reference, ReferenceType } from "./types.ts";

type SearchOpts = { fetch: FetchLike; rows?: number; fromYear?: number; timeoutMs?: number; contact?: string };

const first = (v: unknown): string => (Array.isArray(v) ? String(v[0] ?? "") : String(v ?? "")).trim();
const cleanDoi = (d?: string | null) => (d ? d.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").trim().toLowerCase() : undefined);

async function getJson(url: string, o: SearchOpts) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), o.timeoutMs ?? 15000);
  try {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": `GeneLibros-BibliografiaExpress/1.0${o.contact ? ` (mailto:${o.contact})` : ""}` };
    const r = await o.fetch(url, { headers, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

const crossrefType = (t: string): ReferenceType =>
  t === "journal-article" ? "article" : t === "book" || t === "monograph" || t === "edited-book" ? "book" : t === "book-chapter" ? "chapter" : t === "report" ? "report" : "other";

export async function searchCrossref(query: string, o: SearchOpts): Promise<Reference[]> {
  const select = "DOI,title,author,issued,container-title,publisher,type,volume,issue,page,URL,abstract";
  let url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query)}&rows=${o.rows ?? 10}&select=${select}`;
  if (o.fromYear) url += `&filter=from-pub-date:${o.fromYear}`;
  if (o.contact) url += `&mailto=${encodeURIComponent(o.contact)}`;
  const data = await getJson(url, o);
  return (data?.message?.items || [])
    .map((it: any): Reference => {
      const authors: Author[] = (it.author || []).filter((a: Record<string, unknown>) => a.family).map((a: Record<string, unknown>) => ({ family: a.family, given: a.given }));
      const year = it.issued?.["date-parts"]?.[0]?.[0];
      const doi = cleanDoi(it.DOI);
      return {
        id: `crossref:${doi || first(it.title)}`,
        source: "crossref",
        type: crossrefType(it.type),
        title: first(it.title).replace(/<[^>]+>/g, ""),
        authors,
        year: typeof year === "number" ? year : undefined,
        container: first(it["container-title"]) || undefined,
        publisher: it.publisher || undefined,
        volume: it.volume,
        issue: it.issue,
        pages: it.page,
        doi,
        url: it.URL,
        abstract: it.abstract ? String(it.abstract).replace(/<[^>]+>/g, " ") : undefined,
      };
    })
    .filter((r: Reference) => r.title);
}

function invertedToText(idx: Record<string, number[]> | null | undefined): string | undefined {
  if (!idx) return undefined;
  const words: string[] = [];
  for (const [w, positions] of Object.entries(idx)) for (const p of positions) words[p] = w;
  return words.filter(Boolean).join(" ");
}

const openAlexType = (t: string): ReferenceType =>
  t === "article" || t === "preprint" ? "article" : t === "book" ? "book" : t === "book-chapter" ? "chapter" : t === "report" ? "report" : "other";

export async function searchOpenAlex(query: string, o: SearchOpts): Promise<Reference[]> {
  let url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${o.rows ?? 10}`;
  if (o.fromYear) url += `&filter=from_publication_date:${o.fromYear}-01-01`;
  if (o.contact) url += `&mailto=${encodeURIComponent(o.contact)}`;
  const data = await getJson(url, o);
  return (data?.results || [])
    .map((w: any): Reference => {
      const authors: Author[] = (w.authorships || [])
        .map((a: any) => String(a.author?.display_name || "").trim())
        .filter(Boolean)
        .map((name: string) => {
          const parts = name.split(/\s+/);
          return parts.length > 1 ? { family: parts[parts.length - 1], given: parts.slice(0, -1).join(" ") } : { family: name };
        });
      const doi = cleanDoi(w.doi);
      const loc = w.primary_location || {};
      return {
        id: `openalex:${doi || w.id}`,
        source: "openalex",
        type: openAlexType(w.type),
        title: String(w.title || w.display_name || "").trim(),
        authors,
        year: typeof w.publication_year === "number" ? w.publication_year : undefined,
        container: loc.source?.display_name || undefined,
        publisher: loc.source?.host_organization_name || undefined,
        volume: w.biblio?.volume || undefined,
        issue: w.biblio?.issue || undefined,
        pages: w.biblio?.first_page ? `${w.biblio.first_page}${w.biblio.last_page && w.biblio.last_page !== w.biblio.first_page ? `–${w.biblio.last_page}` : ""}` : undefined,
        doi,
        url: loc.landing_page_url || w.id,
        abstract: invertedToText(w.abstract_inverted_index),
      };
    })
    .filter((r: Reference) => r.title);
}
