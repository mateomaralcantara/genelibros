// Secciones de un libro donde se puede colocar una imagen.

import type { Project } from "../../types";

const NEW_BOOK_CHAPTERS = 40;

export function bookSections(project: Project | null): Array<{ value: string; label: string }> {
  const intro = { value: "intro", label: "Introducción" };
  if (!project) {
    return [intro, ...Array.from({ length: NEW_BOOK_CHAPTERS }, (_, i) => ({ value: `chap-${i + 1}`, label: `Capítulo ${i + 1}` }))];
  }
  const st = (project.state ?? {}) as unknown as Record<string, unknown>;
  const titles = new Map<number, string>();
  for (const list of [st.outline_12, st.chapters]) {
    if (!Array.isArray(list)) continue;
    for (const c of list as Array<Record<string, unknown>>) {
      const n = Number(c?.chapter_number) || 0;
      if (n > 0 && !titles.get(n)) titles.set(n, String(c?.chapter_title ?? c?.title ?? "").trim());
    }
  }
  return [
    intro,
    ...[...titles].sort(([a], [b]) => a - b).map(([n, title]) => ({
      value: `chap-${n}`,
      label: title && !/^cap[ií]tulo\s*\d+$/i.test(title) ? `Capítulo ${n}: ${title}` : `Capítulo ${n}`,
    })),
  ];
}
