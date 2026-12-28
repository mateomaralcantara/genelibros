import { describe, expect, it } from "vitest";
import { Packer } from "docx";
import { unzipSync, strFromU8 } from "fflate";
import { detectLanguage } from "../../utils/exportBook";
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
    expect(b.sections.at(-1)).toEqual({ heading: "Capítulo 1: El inicio", markdown: "Hola" });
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
