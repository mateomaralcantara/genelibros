import type { Author, Reference } from "./types.ts";

const initials = (given?: string) =>
  (given || "")
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join(" ");

const one = (a: Author) => (a.given ? `${a.family}, ${initials(a.given)}` : a.family);

export function formatAuthors(authors: Author[]): string {
  if (!authors.length) return "";
  const list = authors.map(one);
  if (list.length === 1) return list[0];
  if (list.length <= 20) return `${list.slice(0, -1).join(", ")}, & ${list[list.length - 1]}`;
  return `${list.slice(0, 19).join(", ")}, ... ${list[list.length - 1]}`;
}

const endDot = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`);
const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** APA 7 en español. Cursivas con *asteriscos* (markdown). No inventa datos: omite lo que no tiene. */
export function formatApa7(r: Reference): string {
  const authors = formatAuthors(r.authors);
  const year = r.year ? `(${r.year})` : "(s. f.)";
  const title = clean(r.title).replace(/[.\s]+$/, "");
  const link = r.doi ? `https://doi.org/${r.doi}` : r.url || "";
  const tail = link ? ` ${link}` : "";

  let body: string;
  if (r.type === "article") {
    const vol = r.volume ? `, *${r.volume}*${r.issue ? `(${r.issue})` : ""}` : "";
    const pages = r.pages ? `, ${r.pages}` : "";
    body = `${endDot(title)} ${r.container ? `*${clean(r.container)}*${vol}${pages}.` : ""}`.trim();
  } else if (r.type === "chapter") {
    body = `${endDot(title)} ${r.container ? `En *${clean(r.container)}*${r.pages ? ` (pp. ${r.pages})` : ""}. ` : ""}${r.publisher ? endDot(clean(r.publisher)) : ""}`.trim();
  } else {
    body = `*${endDot(title)}*${r.publisher && !r.authors.some((a) => a.family === r.publisher) ? ` ${endDot(clean(r.publisher))}` : ""}`.trim();
  }

  if (!authors) return `${endDot(title)} ${year}.${r.container ? ` *${clean(r.container)}*.` : ""}${tail}`.replace(/\s+/g, " ").trim();
  return `${endDot(authors)} ${year}. ${body}${tail}`.replace(/\s+/g, " ").trim();
}
