import fs from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { expect, expectAccessible, test } from "./backend";

test("generar un capítulo lo guarda y actualiza el saldo", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  await expect(page.getByText("60 créditos")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Generar capítulo 2" }).press("Enter");
  await expect(page.getByText("35 créditos")).toBeVisible();
  // Era el último pendiente: se abre el libro terminado.
  await expect(page.getByRole("button", { name: "EPUB" })).toBeVisible();
  const saved = backend.db.sections.find((s) => s.type === "CHAPTER" && s.chapter_number === 2)!;
  expect(saved).toMatchObject({ status: "COMPLETED" });
  expect(saved.content).toContain("Texto nuevo.");
  expect(backend.calls.find((c) => c.url === "/api/composer")?.body.task).toMatchObject({ action: "GENERATE_CHAPTER", chapter_number: 2 });
});

test("sin saldo ofrece comprar y no pierde el libro", async ({ page, backend }) => {
  backend.withPaidAccount().withBook().balance = 10;
  await backend.signIn(page);
  await page.getByRole("button", { name: "Generar capítulo 2" }).click();
  const modal = page.getByRole("dialog", { name: "Añade créditos para continuar" });
  await expect(modal).toContainText("cuesta 25 y tienes 10");
  await expectAccessible(page);
  await modal.getByRole("button", { name: "Comprar" }).first().click();
  const checkout = page.getByRole("dialog", { name: /^Pagar/ });
  await checkout.getByRole("button", { name: "Pagaré por transferencia" }).click();
  await checkout.getByLabel("Referencia de la transferencia").fill("REF-1");
  await expectAccessible(page);
  await checkout.getByRole("button", { name: "Ya transferí" }).click();
  await expect(checkout).toContainText("Verificaremos tu transferencia");
  expect(backend.db.sections.filter((s) => s.status === "COMPLETED")).toHaveLength(3);
});

test("descarga PDF, Word y EPUB con el contenido", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await page.getByRole("button", { name: "Documento Maestro" }).click();
  await expect(page.getByRole("button", { name: "EPUB" })).toBeVisible();
  await expectAccessible(page);
  const get = async (name: string) => {
    const wait = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).click();
    const d = await wait;
    return { file: d.suggestedFilename(), data: fs.readFileSync(await d.path()) };
  };
  const pdf = await get("PDF");
  await page.getByLabel("Vista", { exact: true }).selectOption({ index: 1 });
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Cancelar" }).click();
  expect(pdf.file).toBe("El_relevo.pdf");
  expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
  const docx = unzipSync((await get("Word")).data);
  expect(strFromU8(docx["word/document.xml"])).toContain("—Hola, dijo “ella”.");
  const epub = await get("EPUB");
  expect(epub.file).toBe("El_relevo.epub");
  const files = unzipSync(epub.data);
  expect(strFromU8(files["OEBPS/nav.xhtml"])).toContain("Capítulo 2: Título 2");
  expect(strFromU8(files["OEBPS/nav.xhtml"])).not.toContain("Propuesta");
});

test("borrar un libro pide confirmación", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  const del = page.getByRole("button", { name: "Borrar El relevo" });
  page.once("dialog", (d) => d.dismiss());
  await del.click();
  await expect(del).toBeVisible();
  expect(backend.db.projects).toHaveLength(1);
  page.once("dialog", (d) => d.accept());
  await del.click();
  await expect(del).toBeHidden();
  expect(backend.db.projects).toHaveLength(0);
});

test("el lector da formato a los títulos y A+ agranda la letra", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await page.getByRole("button", { name: "Documento Maestro" }).click();
  const size = (sel: string) => page.locator(`.book-content ${sel}`).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  await expect(page.locator(".book-content p").first()).toBeVisible();
  // El lector puede redibujarse al cargar: un elemento ya retirado mide NaN.
  let text = NaN;
  await expect.poll(async () => (text = await size("p"))).toBeGreaterThan(0);
  await expect.poll(() => size("h1")).toBeGreaterThan(text);
  await page.getByRole("button", { name: "A+" }).click();
  await expect.poll(() => size("p")).toBeGreaterThan(text);
});
