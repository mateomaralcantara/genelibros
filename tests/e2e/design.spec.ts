import fs from "node:fs";
import { unzipSync } from "fflate";
import { PROJECT, expect, expectAccessible, test } from "./backend";

test("sin libro abierto, portada y maquetación están desactivadas y van bajo «Crear Nuevo Libro»", async ({ page, backend }) => {
  backend.withPaidAccount();
  await backend.signIn(page);
  await expect(page.getByRole("button", { name: "Crear portada" })).toBeDisabled();
  const y = async (l: ReturnType<typeof page.getByRole>) => (await l.boundingBox())!.y;
  const nuevo = await y(page.getByRole("button", { name: "Crear Nuevo Libro" }));
  const portada = await y(page.getByRole("heading", { name: "Portada" }));
  expect(portada).toBeGreaterThan(nuevo);
  expect(await y(page.getByRole("heading", { name: "Maquetación" }))).toBeGreaterThan(portada);
});

test("crear portada, maquetar y descargar con ambas", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await page.getByRole("button", { name: "Crear portada" }).click();
  const create = page.getByRole("dialog", { name: "Crear portada" });
  await expect(create.getByLabel("Título", { exact: true })).toHaveValue("El relevo");
  await create.getByLabel("Autor").fill("Ana Pérez");
  await create.getByLabel("Estilo").selectOption("modern");
  await create.getByRole("button", { name: "Vino" }).click();
  await expectAccessible(page);
  await create.getByRole("button", { name: "Guardar portada" }).click();
  await expect(page.getByAltText("Portada actual")).toBeVisible();

  await page.getByRole("button", { name: "Ajustar maquetación" }).click();
  const layout = page.getByRole("dialog", { name: "Maquetación" });
  await layout.getByLabel("Tamaño de página").selectOption("6x9");
  await layout.getByLabel(/^Letra/).selectOption("serif");
  await layout.getByLabel("Justificar el texto").check();
  await layout.getByLabel("Incluir la propuesta editorial").uncheck();
  await expectAccessible(page);
  await layout.getByRole("button", { name: "Guardar maquetación" }).click();
  await expect(layout).toBeHidden();

  expect(backend.db.project_design).toHaveLength(1);
  expect(backend.db.project_design[0]).toMatchObject({ project_id: PROJECT, layout: { pageSize: "6x9", font: "serif", justify: true, proposal: false } });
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
  expect(Object.keys(unzipSync(await get("Word"))).some((f) => f.startsWith("word/media/"))).toBe(true);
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
  await page.getByRole("button", { name: "Subir portada" }).click();
  const dialog = page.getByRole("dialog", { name: "Subir portada" });
  const input = dialog.getByLabel("Imagen JPG, PNG o WebP");
  await input.setInputFiles({ name: "a.pdf", mimeType: "application/pdf", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("alert")).toHaveText("Elige una imagen JPG, PNG o WebP.");
  await input.setInputFiles({ name: "rota.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(dialog.getByRole("alert")).toContainText("No se pudo leer la imagen");
  await expect(dialog.getByRole("button", { name: "Guardar portada" })).toBeDisabled();
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 400;
      c.height = 600;
      return c.toDataURL("image/png").split(",")[1];
    }),
    "base64"
  );
  await input.setInputFiles({ name: "portada.png", mimeType: "image/png", buffer: png });
  await expect(dialog.getByRole("status")).toContainText("400 × 600");
  await expect(dialog.getByRole("alert")).toBeHidden();
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Guardar portada" }).click();
  await expect(page.getByAltText("Portada actual")).toBeVisible();
});
