import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Packer } from "docx";
import { estimatePageNumbersWith } from "docx/layout";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, FONTS, fontInfo, normalizeLayout, PAGE_SIZES, type BookLayout, type FontKey } from "../../src/lib/bookDesign";
import { chapterHeading, dropCapOf, headingLine, inWords, pageNumberText, roman } from "../../src/lib/bookLabels";
import { applyTemplate, TEMPLATES } from "../../src/lib/layoutTemplates";
import { buildDocx, buildExportBook, buildPdf } from "../../utils/download";
import type { Face, LoadedFonts } from "../../utils/fontFiles";
import { loadHyphenation } from "../../utils/hyphenate";
import { breakLines } from "../../utils/pdfText";

const FACES: Record<Face, string> = { normal: "400Regular", bold: "700Bold", italic: "400Regular_Italic", bolditalic: "700Bold_Italic" };
function fontsFor(l: BookLayout): LoadedFonts {
  const out: LoadedFonts = {};
  for (const key of [l.bodyFont, l.headingFont]) {
    const folder = fontInfo(key).folder;
    if (!folder) continue;
    out[key] = {};
    for (const [face, name] of Object.entries(FACES) as Array<[Face, string]>) {
      const dir = `node_modules/@expo-google-fonts/${folder}/${name}/`;
      if (existsSync(dir)) out[key]![face] = new Uint8Array(readFileSync(dir + readdirSync(dir).find((f) => f.endsWith(".ttf"))));
    }
  }
  return out;
}
const sentence = "La responsabilidad, comprendió entonces, no era una carga que se aceptaba con solemnidad, sino una costumbre silenciosa. ";
const text = (n: number) => Array.from({ length: n }, () => sentence.repeat(3)).join("\n\n");
const chapter = (n: number, title: string) => ({ chapter_number: n, title, text: `${text(6)}\n\n## Una parte\n\n${text(6)}\n\n***\n\n${text(3)}` });
const book = buildExportBook({ id: "p", state: { book_title: "La casa", introduction: { text: text(3) }, chapters: [chapter(1, "La puerta"), chapter(2, "La llave")] } } as any, { proposal: false });
type Outline = { title: string; options: { pageNumber: number }; children: Outline[] };
const outline = (pdf: ReturnType<typeof buildPdf>) => (pdf.outline as unknown as { root: Outline }).root.children;

describe("plantillas de maquetación", () => {
  it("son 20, distintas, válidas y con medidas de imprenta", () => {
    expect(TEMPLATES).toHaveLength(20);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(20);
    expect(new Set(TEMPLATES.map((t) => JSON.stringify({ ...t.layout, template: "" }))).size).toBe(20);
    for (const size of ["5.5x8.5", "6x9"]) expect(TEMPLATES.filter((t) => t.layout.pageSize === size).length).toBeGreaterThanOrEqual(6);
    for (const { layout, id } of TEMPLATES) {
      expect(normalizeLayout(JSON.parse(JSON.stringify(layout))), id).toEqual(layout);
      expect(layout.marginInside, id).toBeGreaterThanOrEqual(0.75);
      // Renglones de 45 a 80 letras aproximadamente: lectura cómoda.
      const chars = (PAGE_SIZES[layout.pageSize].width - (layout.marginInside + layout.marginOutside) * 72) / (layout.fontSize * 0.46);
      expect(chars, id).toBeGreaterThan(38);
      expect(chars, id).toBeLessThan(85);
    }
  });

  it("cambiar de plantilla conserva los datos del libro", () => {
    expect(applyTemplate({ ...DEFAULT_LAYOUT, author: "Ana", legal: "ISBN" }, TEMPLATES[3])).toMatchObject({ template: TEMPLATES[3].id, author: "Ana", legal: "ISBN" });
  });

  it("cada letra incrustable tiene sus archivos", () => {
    for (const key of Object.keys(FONTS) as FontKey[]) {
      if (!fontInfo(key).folder) continue;
      const files = fontsFor({ ...DEFAULT_LAYOUT, bodyFont: key, headingFont: key })[key]!;
      expect(Object.keys(files), key).toEqual(expect.arrayContaining(fontInfo(key).kind === "display" ? ["normal", "bold"] : ["normal", "bold", "italic", "bolditalic"]));
    }
  });

  it.each(TEMPLATES.map((t) => [t.id, t.layout] as const))("%s: PDF y Word completos", async (_id, base) => {
    const layout = { ...base, author: "Ana Pérez", dedication: "A mi madre", legal: "ISBN 000" };
    const fonts = fontsFor(layout);
    const pdf = buildPdf(book, { cover: null, layout }, { fonts, hyphenate: layout.hyphenate ? await loadHyphenation("es") : undefined });
    const chapters = outline(pdf);
    expect(chapters).toHaveLength(3);
    // El texto numerado empieza en página derecha, y también cada capítulo si así se pide.
    const starts = chapters.map((c) => c.options.pageNumber);
    expect(starts[0] % 2).toBe(1);
    if (layout.chapterStart === "right") expect(starts.every((n) => n % 2 === 1)).toBe(true);
    if (fontInfo(layout.bodyFont).folder) expect(pdf.output()).toContain("/FontFile2");

    const zip = unzipSync(new Uint8Array(await Packer.toBuffer(buildDocx(book, { cover: null, layout }, { fonts, pageNumbers: estimatePageNumbersWith({ guess: true }) }))));
    const xml = strFromU8(zip["word/document.xml"]);
    const { width, height } = PAGE_SIZES[layout.pageSize];
    expect(xml).toContain(`w:w="${Math.round(width * 20)}" w:h="${Math.round(height * 20)}"`);
    // Todas las filas del índice salen ya con su número de página.
    const numbers = [...xml.matchAll(/PAGEREF sec_\S+.*?w:fldCharType="separate".*?<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);
    expect(numbers).toHaveLength(layout.tocDepth === "sections" ? 5 : 3);
    expect(numbers[0]).toBe("1");
    expect(numbers.every((n) => /^\d+$/.test(n))).toBe(true);
    if (fontInfo(layout.bodyFont).folder) expect(Object.keys(zip).some((f) => f.endsWith(".odttf"))).toBe(true);
  });
});

describe("rótulos y numeración", () => {
  const l = (patch: Partial<BookLayout>) => ({ ...DEFAULT_LAYOUT, ...patch });
  const c = { heading: "Capítulo 4: El faro", number: 4, ownTitle: "El faro" };

  it("títulos de capítulo", () => {
    expect(headingLine(chapterHeading(c, l({})))).toBe("Capítulo 4: El faro");
    expect(headingLine(chapterHeading(c, l({ chapterLabel: "roman" })))).toBe("IV. El faro");
    expect(headingLine(chapterHeading(c, l({ chapterLabel: "none", chapterCaps: true })))).toBe("EL FARO");
    expect(headingLine(chapterHeading({ heading: "Capítulo 4", number: 4, ownTitle: "" }, l({ chapterLabel: "none" })))).toBe("Capítulo 4");
    expect([4, 9, 14, 40, 99].map(roman)).toEqual(["IV", "IX", "XIV", "XL", "XCIX"]);
    expect([16, 22, 31, 40].map(inWords)).toEqual(["dieciséis", "veintidós", "treinta y uno", "cuarenta"]);
  });

  it("números de página", () => {
    expect(pageNumberText("12", "240", l({ numberFormat: "total" }))).toBe("12 de 240");
    expect(pageNumberText("iv", "240", l({ numberFormat: "total" }))).toBe("iv");
    expect(pageNumberText("", "240", l({ numberFormat: "dashes" }))).toBe("");
  });

  it("la letra capital respeta signos de apertura y no toca los diálogos", () => {
    expect(dropCapOf([{ text: "¿quién llama?" }])).toMatchObject({ letter: "¿Q", rest: [{ text: "uién llama?" }] });
    expect(dropCapOf([{ text: "—Hola" }])).toBeNull();
  });
});

describe("líneas", () => {
  const measure = (t: string) => t.length;
  it("divide palabras españolas por sus sílabas y conserva el texto", async () => {
    const lines = breakLines([{ text: "una responsabilidad extraordinaria", style: "normal" }], () => 14, measure, await loadHyphenation("es"));
    const out = lines.map((x) => x.words.map((w) => w.pieces.map((p) => p.text).join("")).join(" "));
    expect(out.every((x) => x.length <= 14)).toBe(true);
    expect(out[0]).toMatch(/^una .+-$/);
    expect(out.join("\n").replace(/-\n/g, "").replace(/\n/g, " ")).toBe("una responsabilidad extraordinaria");
  });

  it("corta una dirección más ancha que la línea sin perder letras", () => {
    const lines = breakLines([{ text: "https://ejemplo.com/ruta-larguisima", style: "normal" }], () => 10, measure);
    expect(lines.flatMap((x) => x.words.flatMap((w) => w.pieces.map((p) => p.text))).join("")).toBe("https://ejemplo.com/ruta-larguisima");
  });
});
