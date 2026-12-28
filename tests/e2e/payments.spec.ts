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
  expect(backend.calls.find((c) => c.url.includes("paypal-refund"))?.body).toEqual({ paymentOrderId: "44444444-4444-4444-8444-444444444444", amount: 5 });

  await page.getByRole("row", { name: /Transferencia/ }).getByRole("button", { name: "Reembolsar" }).click();
  await page.getByLabel("Referencia de la devolución").fill("DEV-9");
  await page.getByRole("button", { name: "Registrar devolución" }).click();
  await expect(page.getByRole("row", { name: /Transferencia/ })).toContainText("Reembolsado");
});
