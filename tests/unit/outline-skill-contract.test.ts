// Contrato de la fase OUTLINE (skill): numeración continua, títulos específicos y sin duplicados.
import { describe, expect, it } from "vitest";
import { buildFallbackOutline } from "../../src/lib/outline";

describe("OUTLINE · contrato de la skill", () => {
  const outline = buildFallbackOutline(8, "Cómo mejorar el cultivo de arroz en la República Dominicana", 3000);

  it("numera de 1 a N sin saltos", () => {
    expect(outline.map((c: any) => Number(c.chapter_number))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("no usa títulos genéricos ni duplicados", () => {
    const titles = outline.map((c: any) => String(c.chapter_title ?? c.title ?? ""));
    for (const t of titles) {
      expect(t.length).toBeGreaterThan(8);
      expect(/^cap[ií]tulo\s*\d+$/i.test(t.trim())).toBe(false);
    }
    expect(new Set(titles.map((t) => t.toLowerCase())).size).toBe(titles.length);
  });
});
