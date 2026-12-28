import fs from "node:fs";
import { unzipSync } from "fflate";
import type { Page } from "@playwright/test";
import { PROJECT, expect, expectAccessible, openMenu, test } from "./backend";

/** Imagen PNG lisa del tamaño pedido. */
async function png(page: Page, width: number, height: number, color = "#2a6") {
  const data = await page.evaluate(
    ([w, h, c]) => {
      const canvas = document.createElement("canvas");
      canvas.width = Number(w);
      canvas.height = Number(h);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = String(c);
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    [width, height, color]
  );
  return { name: "imagen.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

test("los menús se despliegan y recuerdan cómo quedaron", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  const side = page.getByRole("complementary");
  for (const name of ["Libro nuevo", "Mis libros", "Portada", "Imágenes", "Maquetación", "Estructura del libro", "Servicios y cuenta"]) {
    await expect(side.getByRole("button", { name: new RegExp(`^${name}`) })).toHaveAttribute("aria-expanded", /true|false/);
  }
  await expect(side.getByRole("button", { name: "Crear portada" })).toBeHidden();
  await openMenu(page, "Portada");
  await expect(side.getByRole("button", { name: "Crear portada" })).toBeVisible();
  await side.getByRole("button", { name: /^Mis libros/ }).click();
  await page.reload();
  await expect(side.getByRole("button", { name: "Crear portada" })).toBeVisible();
  await expect(side.getByRole("button", { name: "Borrar El relevo" })).toBeHidden();
  await expectAccessible(page);
});

test("un libro nuevo nace con la portada, las imágenes y la maquetación elegidas", async ({ page, backend }) => {
  backend.withPaidAccount().balance = 0;
  await backend.signIn(page);
  const options = page.getByRole("group", { name: /Opciones de tu libro nuevo/ });
  await options.getByRole("button", { name: /^Portada/ }).click();
  await options.getByRole("button", { name: "Crear portada" }).click();
  await page.getByLabel("Título", { exact: true }).fill("El mar");
  await page.getByRole("button", { name: "Guardar portada" }).click();
  await expect(options.getByAltText("Portada actual")).toBeVisible();

  await options.getByRole("button", { name: /^Imágenes/ }).click();
  await options.getByRole("button", { name: "Elegir imágenes" }).click();
  await page.getByLabel(/Añadir imágenes/).setInputFiles([await png(page, 300, 200), await png(page, 200, 300, "#c33")]);
  const items = page.getByRole("dialog").getByRole("listitem");
  await expect(items).toHaveCount(2);
  await items.nth(1).getByLabel("Dónde va").selectOption("chap-30");
  await items.nth(1).getByLabel(/Pie de foto/).fill("El faro");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Guardar imágenes" }).click();

  await options.getByRole("button", { name: /^Maquetación/ }).click();
  await options.getByRole("button", { name: "Plantillas y ajustes" }).click();
  await page.getByRole("tab", { name: "Página" }).click();
  await page.getByLabel("Tamaño de página").selectOption("a5");
  await page.getByRole("button", { name: "Guardar maquetación" }).click();
  await expectAccessible(page);
  expect(backend.db.project_design).toHaveLength(0);

  await page.getByPlaceholder(/Escribe tu comando/).fill("Un libro sobre el mar con 5 capítulos");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect.poll(() => backend.db.projects.length).toBe(1);
  await expect(page.getByRole("button", { name: "Documento Maestro" })).toBeVisible();
  const id = backend.db.projects[0].id;
  expect(backend.db.project_design).toMatchObject([{ project_id: id, layout: { pageSize: "a5" } }]);
  expect(backend.db.project_design[0].cover).toMatch(/^data:image\/jpeg/);
  // El libro tiene 5 capítulos: lo elegido para el 30 pasa al último.
  expect(backend.db.project_images).toMatchObject([
    { project_id: id, section: "intro", position: 0 },
    { project_id: id, section: "chap-5", position: 1, caption: "El faro" },
  ]);
});

test("las imágenes del libro se ven en el lector, se descargan y se quitan", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await page.getByRole("button", { name: "Documento Maestro" }).click();
  await openMenu(page, "Imágenes");
  await page.getByRole("button", { name: "Elegir imágenes" }).click();
  await page.getByLabel(/Añadir imágenes/).setInputFiles(await png(page, 900, 600));
  await page.getByLabel("Dónde va").selectOption({ label: "Capítulo 2: Título 2" });
  await page.getByLabel(/Pie de foto/).fill("El puerto");
  await page.getByRole("button", { name: "Guardar imágenes" }).click();
  const picture = page.locator(".book-content").getByAltText("El puerto");
  await expect(picture).toHaveCount(1);
  expect(await picture.evaluate((el) => el.closest("figure")!.previousElementSibling!.textContent)).toContain("Título 2");
  for (const name of ["PDF", "Word", "EPUB"]) {
    const wait = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).click();
    const data = fs.readFileSync(await (await wait).path());
    if (process.env.E2E_SAVE) fs.writeFileSync(`${process.env.E2E_SAVE}/img.${name}`, data);
    if (name === "PDF") expect(data.toString("latin1")).toContain("/DCTDecode");
    else expect(Object.keys(unzipSync(data)).some((f) => /\.jpe?g$/.test(f))).toBe(true);
  }
  await page.getByRole("button", { name: "Elegir imágenes" }).click();
  await page.getByRole("button", { name: "Quitar imagen 1" }).click();
  await page.getByRole("button", { name: "Guardar imágenes" }).click();
  await expect(picture).toHaveCount(0);
  expect(backend.db.project_images).toHaveLength(0);
});

test("crear portada, maquetar y descargar con ambas", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await openMenu(page, "Portada");
  await openMenu(page, "Maquetación");
  await page.getByRole("button", { name: "Crear portada" }).click();
  const create = page.getByRole("dialog", { name: "Crear portada" });
  await expect(create.getByLabel("Título", { exact: true })).toHaveValue("El relevo");
  await create.getByLabel("Autor").fill("Ana Pérez");
  await create.getByLabel("Estilo").selectOption("modern");
  await create.getByRole("button", { name: "Vino" }).click();
  await expectAccessible(page);
  await create.getByRole("button", { name: "Guardar portada" }).click();
  await expect(page.getByAltText("Portada actual")).toBeVisible();

  await page.getByRole("button", { name: "Plantillas y ajustes" }).click();
  const layout = page.getByRole("dialog", { name: "Maquetación" });
  await expect(layout.getByRole("listitem")).toHaveCount(20);
  await layout.getByLabel("Ver plantillas de").selectOption("6x9");
  await layout.getByRole("button", { name: /^Fantasía épica/ }).click();
  await expect(layout.getByText("Plantilla: Fantasía épica")).toBeVisible();
  await expectAccessible(page);
  const shot = async (name: string) => {
    if (process.env.E2E_SAVE) await page.screenshot({ path: `${process.env.E2E_SAVE}/maq-${name}.png` });
  };
  await shot("plantillas");
  for (const tab of ["Página", "Letra y texto", "Capítulos", "Numeración", "Índice", "Datos del libro"]) {
    await layout.getByRole("tab", { name: tab }).click();
    if (tab === "Página") {
      await layout.getByLabel("Margen interior (lomo) (pulg.)").fill("0.9");
      await expect(layout.getByText(/Caja de texto: 4,5 × 7,4 pulg/)).toBeVisible();
    }
    if (tab === "Letra y texto") await layout.getByLabel("Letra del texto").selectOption("crimson");
    if (tab === "Numeración") await layout.getByLabel("Estilo del número").selectOption("total");
    if (tab === "Índice") await layout.getByLabel("Estilo del índice").selectOption("modern");
    if (tab === "Datos del libro") await layout.getByLabel("Autor").fill("Ana Pérez");
    await expectAccessible(page);
    await shot(tab.replace(/\W/g, "_"));
  }
  await expect(layout.getByText("(modificada)")).toBeVisible();
  await layout.getByRole("button", { name: "Guardar maquetación" }).click();
  await expect(layout).toBeHidden();

  expect(backend.db.project_design).toHaveLength(1);
  expect(backend.db.project_design[0]).toMatchObject({ project_id: PROJECT, layout: { template: "fantasia", pageSize: "6x9", bodyFont: "crimson", marginInside: 0.9, numberFormat: "total", tocStyle: "modern", author: "Ana Pérez", proposal: false } });
  expect(backend.db.project_design[0].cover).toMatch(/^data:image\/jpeg;base64,/);

  await page.getByRole("button", { name: "Documento Maestro" }).click();
  const get = async (name: string) => {
    const wait = page.waitForEvent("download");
    await page.getByRole("button", { name, exact: true }).click();
    const data = fs.readFileSync(await (await wait).path());
    if (process.env.E2E_SAVE) fs.writeFileSync(`${process.env.E2E_SAVE}/libro.${name}`, data);
    return data;
  };
  const pdf = (await get("PDF")).toString("latin1");
  expect(pdf).toContain("/MediaBox [0 0 432. 648.]");
  expect(pdf).toContain("/DCTDecode");
  expect(pdf).toContain("/FontFile2"); // la letra elegida va incrustada
  const word = Object.keys(unzipSync(await get("Word")));
  expect(word.some((f) => f.startsWith("word/media/"))).toBe(true);
  expect(word.some((f) => f.endsWith(".odttf"))).toBe(true);
  expect(unzipSync(await get("EPUB"))["OEBPS/cover.jpg"].length).toBeGreaterThan(10_000);

  // Sigue ahí al volver a entrar, y se puede quitar.
  await page.reload();
  await expect(page.getByAltText("Portada actual")).toBeVisible();
  await page.getByRole("button", { name: "Subir portada" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Quitar portada" }).click();
  await expect(page.getByAltText("Portada actual")).toBeHidden();
  expect(backend.db.project_design[0]).toMatchObject({ cover: null, layout: { pageSize: "6x9" } });
});

test("subir portada: avisa si es pequeña y rechaza lo que no es imagen", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  await openMenu(page, "Portada");
  await page.getByRole("button", { name: "Subir portada" }).click();
  const dialog = page.getByRole("dialog", { name: "Subir portada" });
  const input = dialog.getByLabel("Imagen JPG, PNG o WebP");
  await input.setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("alert")).toHaveText("Elige una imagen JPG, PNG o WebP.");
  await input.setInputFiles({ name: "rota.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("alert")).toContainText("No se pudo leer la imagen");
  await expect(dialog.getByRole("button", { name: "Guardar portada" })).toBeDisabled();
  await input.setInputFiles(await png(page, 400, 600));
  await expect(dialog.getByRole("status")).toContainText("400 × 600");
  await expect(dialog.getByRole("alert")).toBeHidden();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Guardar portada" }).click();
  await expect(page.getByAltText("Portada actual")).toBeVisible();
});
