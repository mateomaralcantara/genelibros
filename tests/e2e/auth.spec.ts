import { USER, expect, expectAccessible, test } from "./backend";

test("un visitante ve la portada y al escribir se le pide inscribirse", async ({ page, backend }) => {
  await page.goto("/");
  await expect(page.getByText("¡Bienvenido!")).toBeVisible();
  await expect(page.getByLabel("Plan gratis")).toBeVisible();
  await expectAccessible(page);
  await page.getByPlaceholder(/Escribe tu comando/).fill("Un libro sobre el mar");
  await page.getByRole("button", { name: "Enviar" }).click();
  await expect(page.getByRole("dialog", { name: "Inscríbete gratis" })).toBeVisible();
  await expectAccessible(page);
  expect(backend.calls.some((c) => c.url.startsWith("/api/composer"))).toBe(false);
});

test("la ventana se maneja con teclado: foco dentro, Escape cierra", async ({ page, backend: _ }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Correo")).toBeFocused();
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Iniciar sesión" })).toBeFocused();
});

test("contraseña incorrecta: mensaje en español", async ({ page, backend: _ }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByLabel("Correo").fill(USER.email);
  await page.getByLabel("Contraseña").fill("mala");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("El correo o la contraseña no son correctos.");
});

test("registro con confirmación por correo", async ({ page, backend }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Empieza gratis" }).click();
  await page.getByLabel("Correo").fill(USER.email);
  await page.getByLabel("Contraseña").fill("secreta1");
  await page.getByLabel("Nombre completo").fill("Ana");
  await page.getByLabel("WhatsApp o teléfono").fill("809");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Te enviamos un correo");
  expect(backend.calls.find((c) => c.url.startsWith("/auth/v1/signup"))?.body.data).toEqual({ full_name: "Ana", phone: "809" });
});

test("recuperar la contraseña: pide el enlace y guarda la nueva", async ({ page, backend }) => {
  backend.withPaidAccount();
  await page.goto("/");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await page.getByRole("button", { name: "¿Olvidaste tu contraseña?" }).click();
  await page.getByLabel("Correo").fill(USER.email);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("le llegará un enlace");

  // El usuario abre el enlace del correo.
  const s = backend.session();
  await page.goto("about:blank");
  await page.goto(`/#access_token=${s.access_token}&refresh_token=r&expires_in=3600&expires_at=${s.expires_at}&token_type=bearer&type=recovery`);
  await expect(page.getByRole("heading", { name: "Crea tu contraseña nueva" })).toBeVisible();
  await page.getByLabel(/Contraseña nueva/).fill("nueva123");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Crear Nuevo Libro" })).toBeVisible();
  expect(backend.calls.find((c) => c.url.startsWith("/auth/v1/user") && c.method === "PUT")?.body.password).toBe("nueva123");
});

test("un enlace caducado se explica", async ({ page, backend: _ }) => {
  await page.goto("/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid");
  await expect(page.getByRole("alert")).toContainText("caducó");
});
