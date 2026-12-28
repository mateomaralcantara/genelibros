import { expect, expectAccessible, openMenu, test } from "./backend";

const noOverflow = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("en el móvil el libro ocupa la pantalla y el menú se abre aparte", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  await expect(page.getByRole("button", { name: "Generar capítulo 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear Nuevo Libro" })).toBeHidden();
  await noOverflow(page);
  await page.getByRole("button", { name: "Menú" }).click();
  await page.getByRole("button", { name: "Crear Nuevo Libro" }).click();
  await expect(page.getByPlaceholder(/Escribe tu comando/)).toBeInViewport();
  await expect(page.getByRole("button", { name: "Crear Nuevo Libro" })).toBeHidden();
  await expectAccessible(page);
});

test("en el móvil se lee y se descarga el libro", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await page.getByRole("button", { name: "Documento Maestro" }).click();
  for (const name of ["PDF", "Word", "EPUB"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  await noOverflow(page);
});

test("en el móvil la ventana de portada cabe en la pantalla", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  await page.getByRole("button", { name: "Menú" }).click();
  await openMenu(page, "Portada");
  await page.getByRole("button", { name: "Crear portada" }).click();
  const box = (await page.getByRole("dialog", { name: "Crear portada" }).boundingBox())!;
  expect(box.width).toBe(page.viewportSize()!.width);
  await noOverflow(page);
  await expectAccessible(page);
});

test("en el móvil la ventana de maquetación cabe en la pantalla", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  await backend.signIn(page);
  await page.getByRole("button", { name: "Menú" }).click();
  await openMenu(page, "Maquetación");
  await page.getByRole("button", { name: "Plantillas y ajustes" }).click();
  const dialog = page.getByRole("dialog", { name: "Maquetación" });
  await dialog.getByRole("button", { name: /^Novela clásica/ }).click();
  await dialog.getByRole("tab", { name: "Numeración" }).click();
  if (process.env.E2E_SAVE) await page.screenshot({ path: `${process.env.E2E_SAVE}/maq-movil.png` });
  expect(await dialog.evaluate((el) => [...el.querySelectorAll("*")].every((x) => x.getBoundingClientRect().right <= innerWidth + 1))).toBe(true);
  await expectAccessible(page);
});

test("en el móvil se agranda el contenido y se lee a pantalla completa", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  await page.getByRole("button", { name: "Documento Maestro" }).click();
  await page.getByRole("button", { name: "Agrandar", exact: true }).click();
  await noOverflow(page);
  await page.getByRole("button", { name: "Pantalla completa" }).click();
  await expect(page.getByRole("button", { name: "Documento Maestro" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Pantalla completa" })).toBeInViewport({ ratio: 1 });
  if (process.env.E2E_SAVE) await page.screenshot({ path: `${process.env.E2E_SAVE}/vista-movil.png` });
  await expectAccessible(page);
  await page.getByRole("button", { name: "Pantalla completa" }).click();
  await expect(page.getByRole("button", { name: "Documento Maestro" })).toBeVisible();
});
