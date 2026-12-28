import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { detectLanguage } from "../../utils/exportBook";
import { DEFAULT_LAYOUT, fitImagesToChapters, normalizeLayout } from "../../src/lib/bookDesign";
import { fitText, readJpeg } from "../../utils/cover";
import { buildEpub } from "../../utils/epub";
import { parseBlocks } from "../../utils/markdownBlocks";
import { buildDocx, buildExportBook, buildPdf, fileNameFor, markdownToText, pdfText } from "../../utils/download";

const words = (n: number, seed: string) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(" ");

function book(extra: any = {}): any {
  return {
    id: "p1",
    title: "Título del proyecto",
    state: {
      book_title: "El relevo del micrófono",
      proposal: { text: "## Propuesta\n\nUna **propuesta** editorial." },
      introduction: { text: "¿Por qué este libro? ¡Porque sí! Ñandú y acentos: áéíóú." },
      chapters: [
        { chapter_number: 2, title: "La decisión de ser distinto", text: `${words(3000, "dos")}.\n\nSegundo párrafo.` },
        { chapter_number: 1, title: "El peso de la herencia invisible", text: words(3000, "uno") },
        { chapter_number: 3, title: "Capítulo 3", text: "" },
      ],
      ...extra,
    },
  };
}

describe("buildExportBook", () => {
  it("ordena propuesta, introducción y capítulos con texto", () => {
    const b = buildExportBook(book());
    expect(b.title).toBe("El relevo del micrófono");
    expect(b.sections.map((s) => s.heading)).toEqual([
      "Propuesta editorial",
      "Introducción",
      "Capítulo 1: El peso de la herencia invisible",
      "Capítulo 2: La decisión de ser distinto",
    ]);
  });

  it("no falla si faltan propuesta o introducción (antes lanzaba un error)", () => {
    const b = buildExportBook(book({ proposal: undefined, introduction: undefined }));
    expect(b.sections.map((s) => s.heading)).toEqual([
      "Capítulo 1: El peso de la herencia invisible",
      "Capítulo 2: La decisión de ser distinto",
    ]);
  });

  it("usa el documento maestro si el estado no tiene secciones con texto", () => {
    const b = buildExportBook({ id: "p", title: "Libro", state: {}, master_document: { text: "# Libro\n\nTexto maestro" } } as any);
    expect(b.sections).toEqual([{ heading: "", markdown: "# Libro\n\nTexto maestro" }]);
  });
});

describe("markdownToText y fileNameFor", () => {
  it("quita marcas de Markdown conservando el texto", () => {
    expect(markdownToText("## Título\n\nTexto con **negrita**, *cursiva* y [enlace](https://x.com).\n- punto")).toBe(
      "Título\n\nTexto con negrita, cursiva y enlace.\n• punto"
    );
  });

  it("genera nombres de archivo seguros", () => {
    expect(fileNameFor("El relevo del micrófono: ¿y ahora?", "pdf")).toBe("El_relevo_del_microfono_y_ahora.pdf");
    expect(fileNameFor("", "docx")).toBe("libro.docx");
  });
});

describe("PDF", () => {
  it("genera un PDF de varias páginas con el contenido del libro largo", () => {
    const pdf = buildPdf(buildExportBook(book()));
    // portada + propuesta + intro + 2 capítulos largos (3.000 palabras cada uno)
    expect(pdf.getNumberOfPages()).toBeGreaterThan(10);
    expect(pdf.output().startsWith("%PDF-")).toBe(true);
  });

  it("conserva rayas, comillas y puntos suspensivos (antes corrompían el párrafo)", () => {
    expect(pdfText("—Hola… “sí” ‘no’ – 5 €")).toBe("\x97Hola\x85 \x93si\x94".replace("si", "sí") + " \x91no\x92 \x96 5 \x80");
    expect(pdfText("a ≥ b → c 🚀 ā")).toBe("a >= b -> c  a");
    // Nada fuera de Windows-1252: jsPDF pasaría a UTF-16 y se leería basura.
    expect([...pdfText("“ñ” — 漢字 🚀 Ω ≥")].every((c) => c.charCodeAt(0) <= 0xff)).toBe(true);
  });
});

describe("Word", () => {
  it("genera un .docx válido con título, secciones y acentos", async () => {
    const buffer = await Packer.toBuffer(buildDocx(buildExportBook(book())));
    const files = unzipSync(new Uint8Array(buffer));
    const xml = strFromU8(files["word/document.xml"]);
    expect(xml).toContain("El relevo del micrófono");
    expect(xml).toContain("Capítulo 1: El peso de la herencia invisible");
    expect(xml).toContain("¿Por qué este libro? ¡Porque sí! Ñandú y acentos: áéíóú.");
  });
});

describe("Markdown → bloques", () => {
  it("separa títulos, listas, citas, tablas y estilos", () => {
    const b = parseBlocks("## Un *título*\n\nTexto **fuerte** y [web](https://x.com), snake_case.\nsigue\n\n- uno\n- dos\n  1. sub\n\n> cita\n\n---\n\n| a | b |\n|---|---|\n| 1 | 2 |");
    expect(b.map((x) => x.type)).toEqual(["heading", "paragraph", "item", "item", "item", "quote", "rule", "paragraph", "paragraph"]);
    expect(b[1]).toMatchObject({ runs: [{ text: "Texto " }, { text: "fuerte", bold: true }, { text: " y " }, { text: "web" }, { text: ", snake_case. sigue" }] });
    expect(b[4]).toMatchObject({ marker: "1.", depth: 1 });
  });

  it("no repite el título del capítulo si el texto ya empieza por él", () => {
    const b = buildExportBook(book({ chapters: [{ chapter_number: 1, title: "El inicio", text: "# Capítulo 1: El inicio\n\nHola" }] }));
    expect(b.sections.at(-1)).toMatchObject({ heading: "Capítulo 1: El inicio", markdown: "Hola" });
  });
});

describe("EPUB", () => {
  const md = "# Parte & más <3\n\n—Hola\u0007, “tú”. **Negrita**\n\n![foto](https://x.com/a.png)\n\n[ok](https://x.com/?a=1&b=2) [mal](/ruta)\n\n- [x] hecho\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nNota[^1]\n\n[^1]: Al pie.";
  const zip = buildEpub({ title: "Ñandú & Cía <1>", sections: [{ heading: "Capítulo 1: A & B", markdown: md }, { heading: "Capítulo 2", markdown: "Fin" }] }, { id: "11111111-1111-4111-8111-111111111111" });
  const files = Object.fromEntries(Object.entries(unzipSync(zip)).map(([k, v]) => [k, strFromU8(v)]));

  it("mimetype va primero y sin comprimir", () => {
    expect(Buffer.from(zip.slice(30, 58)).toString()).toBe("mimetypeapplication/epub+zip");
  });

  it("incluye índice, manifiesto y capítulos con el texto escapado", () => {
    expect(files["OEBPS/nav.xhtml"]).toContain('<a href="s1.xhtml">Capítulo 1: A &amp; B</a>');
    expect(files["OEBPS/content.opf"]).toContain("<dc:title>Ñandú &amp; Cía &lt;1&gt;</dc:title>");
    const c = files["OEBPS/s1.xhtml"];
    expect(c).toContain("<h2>Parte &amp; más &lt;3</h2>");
    expect(c).toContain("—Hola, “tú”. <strong>Negrita</strong>");
    expect(c).toContain('href="https://x.com/?a=1&amp;b=2"');
    expect(c).not.toMatch(/<img|<input|href="\/ruta"|\u0007/);
  });

  it("marca el idioma del libro", () => {
    expect(detectLanguage("The house of the wind and the sea is far")).toBe("en");
    expect(detectLanguage("A casa do vento não fica em Lisboa com os outros")).toBe("pt");
    expect(detectLanguage("La casa del viento y las olas")).toBe("es");
    expect(files["OEBPS/content.opf"]).toContain("<dc:language>es</dc:language>");
  });

  it("el libro para lectores no lleva la propuesta editorial", () => {
    expect(buildExportBook(book(), { proposal: false }).sections.map((s) => s.heading)).not.toContain("Propuesta editorial");
  });
});

describe("portada y maquetación", () => {
  // JPEG mínimo de 2 × 3 px: solo se lee la cabecera.
  const cover = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/wAALCAADAAIBAREA/9k=";
  const layout = { ...DEFAULT_LAYOUT, pageSize: "6x9", bodyFont: "serif", headingFont: "serif", justify: true, fontSize: 12 } as const;

  it("lee el tamaño de la imagen y rechaza lo que no es JPEG", () => {
    expect(readJpeg(cover)).toMatchObject({ width: 2, height: 3 });
    expect(() => readJpeg("data:image/jpeg;base64,AAAAAAAAAAAAAAAA")).toThrow(/Vuelve a subirla/);
  });

  it("PDF: portada primero, tamaño elegido y el índice apunta a las páginas correctas", () => {
    const pdf = buildPdf(buildExportBook(book()), { cover, layout });
    const plain = buildPdf(buildExportBook(book()), { cover: null, layout });
    expect(pdf.getNumberOfPages()).toBe(plain.getNumberOfPages() + 1);
    expect(pdf.getPageInfo(1).pageContext.mediaBox).toMatchObject({ topRightX: 432, topRightY: 648 });
    expect(pdf.getPageInfo(3).pageContext.mediaBox).toMatchObject({ topRightX: 432, topRightY: 648 });
    const first = (d: any) => d.outline.root.children[0].options.pageNumber;
    expect(first(pdf)).toBe(first(plain) + 1);
  });

  it("Word: imagen, letra, tamaño de página y justificado", async () => {
    const zip = unzipSync(new Uint8Array(await Packer.toBuffer(buildDocx(buildExportBook(book()), { cover, layout }))));
    expect(Object.keys(zip).some((f) => /^word\/media\/.+\.jpe?g$/.test(f))).toBe(true);
    const xml = strFromU8(zip["word/document.xml"]);
    expect(xml).toContain('w:w="8640" w:h="12960"');
    expect(xml).toContain('<w:jc w:val="both"/>');
    expect(strFromU8(zip["word/styles.xml"])).toContain("Times New Roman");
  });

  it("EPUB: la portada se declara para la biblioteca del lector", () => {
    const files = unzipSync(buildEpub({ title: "T", sections: [{ heading: "Uno", markdown: "Hola" }] }, { cover }));
    expect(files["OEBPS/cover.jpg"]).toEqual(readJpeg(cover).bytes);
    const opf = strFromU8(files["OEBPS/content.opf"]);
    expect(opf).toContain('properties="cover-image"');
    expect(opf).toContain('<spine toc="ncx"><itemref idref="cover"/>');
  });

  it("las imágenes van al empezar su sección, con su pie, en los tres formatos", async () => {
    const images = [{ id: "a", section: "chap-1", caption: "El <faro>", image: cover }];
    const withImages = buildExportBook(book(), { images });
    expect(withImages.sections.filter((x) => x.images).map((x) => x.heading)).toEqual([expect.stringMatching(/^Capítulo 1/)]);
    expect(buildPdf(withImages).output()).toContain("/DCTDecode");
    const xml = strFromU8(unzipSync(new Uint8Array(await Packer.toBuffer(buildDocx(withImages))))["word/document.xml"]);
    expect(xml).toContain("El &lt;faro&gt;");
    expect(xml).toContain("<w:drawing>");
    // Con altura de línea fija, Word recorta la imagen a una franja.
    const picture = xml.split("<w:p>").find((x) => x.includes("<w:drawing>"))!;
    expect(picture).toContain('w:lineRule="auto"');
    const files = unzipSync(buildEpub(withImages));
    expect(files["OEBPS/img1.jpg"]).toEqual(readJpeg(cover).bytes);
    expect(Object.entries(files).some(([k, v]) => k.endsWith(".xhtml") && strFromU8(v).includes("<figcaption>El &lt;faro&gt;</figcaption>"))).toBe(true);
    expect(strFromU8(files["OEBPS/content.opf"])).toContain('href="img1.jpg"');
  });

  it("al crear el libro, una imagen de un capítulo inexistente pasa al último", () => {
    const at = (section: string) => ({ id: section, section, caption: "", image: cover });
    expect(fitImagesToChapters([at("intro"), at("chap-3"), at("chap-30")], 12).map((i) => i.section)).toEqual(["intro", "chap-3", "chap-12"]);
  });

  it("un ajuste guardado que ya no existe vuelve al valor por defecto", () => {
    expect(normalizeLayout({ pageSize: "toString", bodyFont: "cinzel", tocStyle: 3, fontSize: NaN, justify: true })).toEqual({ ...DEFAULT_LAYOUT, justify: true });
    expect(normalizeLayout({ fontSize: 99, marginInside: 0 })).toMatchObject({ fontSize: 20, marginInside: 0.375 });
    // Guardado con la primera versión: una sola letra y márgenes por nombre.
    expect(normalizeLayout({ pageSize: "6x9", font: "serif", margins: "wide" })).toMatchObject({ bodyFont: "serif", headingFont: "serif", marginInside: 0.84, marginTop: 0.84 });
    expect(normalizeLayout(null)).toEqual(DEFAULT_LAYOUT);
  });

  it("el título de la portada se parte y encoge hasta caber", () => {
    const measure = (t: string, size: number) => t.length * size * 0.5;
    const fit = fitText(measure, "Un título bastante largo para una portada pequeña", 600, 300, 190);
    expect(fit.lines.join(" ")).toBe("Un título bastante largo para una portada pequeña");
    expect(fit.lines.every((l) => measure(l, fit.size) <= 600)).toBe(true);
    expect(fit.lines.length * fit.size * 1.15).toBeLessThanOrEqual(300);
    expect(fitText(measure, "", 600, 300, 190).lines).toEqual([]);
  });
});
