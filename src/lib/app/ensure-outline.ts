import { Project } from "../../../types";
import { normalizeOutlineTitles, clampInt, stripChapterPrefix, buildFallbackOutline } from "./outline-helpers";




/**
 * Garantiza que el proyecto tenga outline_12 y con longitud >= desiredCount.
 * - Si viene vacío pero ya hay chapters en state => reconstruimos desde chapters.
 * - Si viene corto => completamos con fallback.
 */
export function ensureOutlineForProject(proj: Project, desiredCount: number, seed: string, defaultChapterWords: number): Project {
  const st: any = (proj as { state?: unknown }).state ?? {};
  const rawOutline: unknown[] = Array.isArray(st?.outline_12) ? st.outline_12 : [];
  const outline = normalizeOutlineTitles(rawOutline, seed, defaultChapterWords);
  const desired = clampInt(desiredCount, 1, 120);

  // 1) Si no hay outline pero ya hay capítulos, reconstruimos títulos desde capítulos.
  if (!outline.length) {
    const chs: Record<string, unknown>[] = Array.isArray(st?.chapters) ? st.chapters : [];
    const byNum = new Map<number, any>();
    for (const c of chs) {
      const n = Number(c?.chapter_number ?? 0) || 0;
      if (!n) continue;
      const rawTitle = String(c?.title ?? `Capítulo ${n}`).trim();
      byNum.set(n, {
        id: `outline_${String(n).padStart(2, "0")}`,
        chapter_number: n,
        chapter_title: stripChapterPrefix(rawTitle, n) || rawTitle || `Capítulo ${n}`,
        status: "PENDING",
        target_words: Math.max(0, Number(defaultChapterWords || 0)),
      });
    }
    const rebuilt = Array.from(byNum.values()).sort((a, b) => (a.chapter_number ?? 0) - (b.chapter_number ?? 0));
    if (rebuilt.length) {
      const nextState = { ...st, outline_12: rebuilt };
      return { ...proj, state: nextState } as Project;
    }
  }

  // 2) Si outline existe pero es más corto que desired => completamos
  if (outline.length < desired) {
    const existingNums = new Set<number>(outline.map((o) => Number(o?.chapter_number ?? 0) || 0).filter(Boolean));
    const fillers = buildFallbackOutline(desired, seed, defaultChapterWords).filter((o: any) => !existingNums.has(o.chapter_number));
    const merged = [...outline, ...fillers].sort((a, b) => (Number(a?.chapter_number ?? 0) || 0) - (Number(b?.chapter_number ?? 0) || 0));
    const nextState = { ...st, outline_12: merged };
    return { ...proj, state: nextState } as Project;
  }

  if (outline.length) {
    return { ...proj, state: { ...st, outline_12: outline } } as Project;
  }

  return proj;
}
