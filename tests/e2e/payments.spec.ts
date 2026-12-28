import { USER, expect, expectAccessible, openMenu, test } from "./backend";

const order = (o: Record<string, unknown>) => ({
  user_id: USER.id, purpose: "CREDITS", reference_id: null, currency: "USD", catalog_code: "PACK_100", credits: 100, transfer_reference: null,
  paid_at: null, fulfilled_at: null, created_at: "2026-12-01T10:00:00Z", refunded_amount: 0, status: "PAID", ...o,
});

test("servicios y pagos del cliente son accesibles", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  backend.db.payment_orders = [order({ id: "a", provider: "PAYPAL", amount: 10 })];
  backend.db.credit_ledger = [{ id: "m", user_id: USER.id, delta: -25, reason: "Capítulo 2", created_at: "2026-12-02T10:00:00Z" }];
  await backend.signIn(page);
  await openMenu(page, "Servicios y cuenta");
  await page.getByRole("button", { name: /Servicios LibroSeller/ }).click();
  await expect(page.getByRole("heading", { name: "¿Cómo quieres hacer tu libro?" })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Mis pagos y créditos" }).click();
  await expect(page.getByText("Capítulo 2")).toBeVisible();
  await expectAccessible(page);
});

test("el admin reembolsa: parcial por PayPal y total por transferencia", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  backend.db.app_roles = [{ user_id: USER.id, role: "admin" }];
  backend.db.payment_orders = [
    order({ id: "44444444-4444-4444-8444-444444444444", provider: "PAYPAL", amount: 20 }),
    order({ id: "55555555-5555-4555-8555-555555555555", provider: "MANUAL_TRANSFER", amount: 10 }),
  ];
  await backend.signIn(page);
  await openMenu(page, "Servicios y cuenta");
  await page.getByRole("button", { name: /Servicios LibroSeller · Equipo/ }).click();
  await page.getByRole("button", { name: "Panel del equipo" }).click();
  await page.getByRole("button", { name: "Pagos", exact: true }).click();
  page.on("dialog", (d) => d.accept());

  await page.getByRole("row", { name: /PayPal/ }).getByRole("button", { name: "Reembolsar" }).click();
  await expectAccessible(page);
  await page.getByLabel(/Importe a devolver/).fill("21");
  await expect(page.getByRole("button", { name: "Reembolsar en PayPal" })).toBeDisabled();
  await page.getByLabel(/Importe a devolver/).fill("5");
  await page.getByRole("button", { name: "Reembolsar en PayPal" }).click();
  await expect(page.getByText("Reembolso registrado.")).toBeVisible();
  await expect(page.getByRole("row", { name: /PayPal/ })).toContainText("Devuelto 5.00");
  expect(backend.calls.find((c) => c.url.includes("action=refund"))?.body).toEqual({ paymentOrderId: "44444444-4444-4444-8444-444444444444", amount: 5 });

  await page.getByRole("row", { name: /Transferencia/ }).getByRole("button", { name: "Reembolsar" }).click();
  await page.getByLabel("Referencia de la devolución").fill("DEV-9");
  await page.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(page.getByRole("row", { name: /Transferencia/ })).toContainText("Reembolsado");
});

test("suscribirse con Paddle y cancelar la renovación", async ({ page, backend }) => {
  backend.withPaidAccount().withBook();
  backend.paddle = { enabled: true, clientToken: "live_x", env: "live", webhook: true };
  // Paddle.js simulado: el comprador paga y cierra la ventana.
  await page.route("https://cdn.paddle.com/**", (r) =>
    r.fulfill({
      contentType: "text/javascript",
      body: `window.Paddle = { Environment: { set() {} }, Initialize(o) { this.cb = o.eventCallback; }, Checkout: { open(o) { window.opened = o; const cb = window.Paddle.cb; if (window.abandon) return cb({ name: "checkout.closed" }); cb({ name: "checkout.completed" }); cb({ name: "checkout.closed" }); } } };`,
    }),
  );
  await backend.signIn(page);
  await openMenu(page, "Servicios y cuenta");
  await page.getByRole("button", { name: /Servicios LibroSeller/ }).click();
  await page.getByRole("button", { name: new RegExp("Suscripción de autor") }).click();
  await page.getByRole("button", { name: /Suscribirme|Comprar/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Pagar Autor inicial" });
  await expect(dialog.getByText("Se renueva automáticamente")).toBeVisible();
  if (process.env.E2E_SAVE) await page.screenshot({ path: `${process.env.E2E_SAVE}/pago-paddle.png` });
  await expectAccessible(page);

  await page.evaluate(() => ((window as any).abandon = true));
  await dialog.getByRole("button", { name: "Pagar US$25 cada mes" }).click();
  await expect(dialog.getByRole("button", { name: "Pagar US$25 cada mes" })).toBeEnabled();
  expect(backend.calls.some((c) => c.url.includes("paddle-confirm"))).toBe(false);

  await page.evaluate(() => ((window as any).abandon = false));
  await dialog.getByRole("button", { name: "Pagar US$25 cada mes" }).click();
  await expect(dialog.getByText("¡Pago confirmado!")).toBeVisible();
  expect(backend.calls.find((c) => c.url.includes("paddle-create"))?.body).toEqual({ code: "SUB_AUTOR_INICIAL" });
  expect(await page.evaluate(() => (window as any).opened.transactionId)).toBe("txn_1");

  await dialog.getByRole("button", { name: "Mis pagos" }).click();
  const card = page.getByRole("region", { name: "Tu suscripción" });
  await expect(card).toContainText("Se renueva sola");
  page.on("dialog", (d) => d.accept());
  await card.getByRole("button", { name: "Cancelar suscripción" }).click();
  await expect(card).toContainText("Cancelada: no se renovará");
  if (process.env.E2E_SAVE) await page.screenshot({ path: `${process.env.E2E_SAVE}/pago-suscripcion.png` });
  await expectAccessible(page);
});
