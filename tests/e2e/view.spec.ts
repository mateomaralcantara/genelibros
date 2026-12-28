import { expect, expectAccessible, openMenu, test } from "./backend";

test("agrandar y reducir: menú, índice, zoom, pantalla completa y ventanas", async ({ page, backend }) => {
  backend.withPaidAccount().withBook({ done: 2 });
  await backend.signIn(page);
  const shot = async (name: string) => {
    if (process.env.E2E_SAVE) await page.screenshot({ path: `${process.env.E2E_SAVE}/vista-${name}.png` });
  };
  const menu = page.locator("#menu-lateral");
  const width = async (l = menu) => (await l.boundingBox())?.width ?? 0;
  const dragBy = async (name: string, dx: number) => {
    const b = (await page.getByRole("separator", { name }).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + 200);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + 200, { steps: 4 });
    await page.mouse.up();
  };

  // Menú: arrastrar, teclado, doble clic y ocultar.
  await expect(menu).toBeVisible();
  const start = await width();
  await dragBy("Ancho del menú", 100);
  await expect.poll(() => width()).toBeCloseTo(start + 100, 0);
  await page.getByRole("separator", { name: "Ancho del menú" }).press("ArrowLeft");
  await expect.poll(() => width()).toBeCloseTo(start + 80, 0);
  await page.reload();
  await expect.poll(() => width()).toBeCloseTo(start + 80, 0);
  await page.getByRole("separator", { name: "Ancho del menú" }).dblclick();
  await expect.poll(() => width()).toBeCloseTo(start, 0);
  await page.getByRole("button", { name: "Ocultar menú" }).click();
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Mostrar menú" }).click();
  await expect(menu).toBeVisible();

  // Zoom del contenido; el índice sigue al ratón también con zoom.
  await page.getByRole("button", { name: "Documento Maestro" }).click();
  const text = page.locator(".book-content p").first();
  await expect(text).toBeVisible();
  const index = page.locator("#indice-lector");
  const before = await width(index);
  await page.getByRole("button", { name: "Agrandar", exact: true }).click();
  await page.getByRole("button", { name: "Agrandar", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Tamaño 125 %/ })).toBeVisible();
  await expect.poll(() => width(index)).toBeCloseTo(before * 1.25, 0);
  await dragBy("Ancho del índice", -60);
  await expect.poll(async () => Math.abs((await width(index)) - (before * 1.25 - 60))).toBeLessThan(2);
  await shot("zoom");
  await expectAccessible(page);
  await page.getByRole("button", { name: /^Tamaño 125 %/ }).click();

  // Pantalla completa: solo el contenido; Escape vuelve.
  await page.getByRole("button", { name: "Pantalla completa" }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Documento Maestro" })).toBeHidden();
  await expect(text).toBeVisible();
  await shot("completa");
  await expectAccessible(page);
  await page.keyboard.press("Escape");
  await expect(menu).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);

  // Ventanas.
  await openMenu(page, "Maquetación");
  await page.getByRole("button", { name: "Plantillas y ajustes" }).click();
  const dialog = page.getByRole("dialog", { name: "Maquetación" });
  await dialog.getByRole("button", { name: "Agrandar ventana" }).click();
  await expect.poll(async () => (await dialog.locator("> div").boundingBox())!.width).toBeGreaterThan(1200);
  await shot("ventana");
  await expectAccessible(page);
});
