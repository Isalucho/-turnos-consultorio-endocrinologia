// Walks docs/guion-demo.md step by step (like Utopía's EnsayoDemoTests) and saves a screenshot of every step in
// docs/ensayo/. Runs once (PC project); the patient part uses a phone-sized context.
import path from "node:path";

import { devices, expect, test, type Page } from "@playwright/test";

import { db, nextWorkday, resetAndSeed } from "./db";
import { ADMIN, PHONES, root } from "./test-env";

const shots = path.join(root, "docs", "ensayo");
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });

test.beforeAll(resetAndSeed);
test.afterAll(() => db.$disconnect());

test("el guion de la demo se puede hacer de punta a punta tal como está escrito", async ({ browser, page }, info) => {
  test.skip(info.project.name !== "pc", "el guion se recorre una sola vez");
  test.setTimeout(180_000);
  const date = nextWorkday(10);

  // Paso 1 y 2: el paciente, en un celular.
  const phone = await (await browser.newContext({ ...devices["Pixel 7"], locale: "es-AR" })).newPage();
  await phone.goto("/");
  for (const number of PHONES) await expect(phone.getByRole("link", { name: number })).toBeVisible();
  await shot(phone, "01-inicio-celular");

  await phone.getByRole("link", { name: "Sacar turno" }).first().click();
  await phone.goto(`/turnos?date=${date}`);
  await phone.getByText("15:00", { exact: true }).click();
  await phone.getByLabel("Nombre y apellido").fill("María López");
  await phone.getByLabel("DNI").fill("28.555.444");
  await phone.getByLabel("Celular").fill("3865 444444");
  await phone.getByLabel("Obra social / prepaga (opcional)").selectOption("Subsidio de Salud");
  await shot(phone, "02a-paciente-completa-datos");
  await phone.getByLabel(/Leí y acepto la/).check();
  await phone.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(phone.getByText("¡Turno confirmado!")).toBeVisible();
  await shot(phone, "02b-turno-confirmado");

  // Paso 3: se equivoca.
  await phone.goto(`/turnos?date=${date}`);
  await phone.getByText("15:15", { exact: true }).click();
  await phone.getByLabel("Nombre y apellido").fill("María López");
  await phone.getByLabel("DNI").fill("28A555444");
  await phone.getByLabel("Celular").fill("3865 444444");
  await phone.getByLabel(/Leí y acepto la/).check();
  await phone.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(phone.getByText("Ingresá el DNI solo con números")).toBeVisible();
  await expect(phone.getByLabel("Nombre y apellido")).toHaveValue("María López");
  await shot(phone, "03-error-conserva-datos");

  // Paso 4: la secretaria, en la PC.
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Contraseña").fill(ADMIN.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await shot(page, "04a-panel");

  await page.goto(`/admin/turnos?date=${date}`);
  const row = page.getByRole("row").filter({ hasText: "María López" });
  await expect(row).toContainText("Subsidio de Salud");
  await shot(page, "04b-turnos-del-dia");
  await row.getByLabel("Forma de pago").selectOption("Transferencia");
  await row.getByRole("button", { name: "Marcar pagado" }).click();
  await expect.poll(async () => (await db.appointment.findFirstOrThrow()).paymentStatus).toBe("PAID");
  await shot(page, "04c-pagado");

  // Paso 5: bloquear una franja.
  await page.goto("/admin/bloqueos");
  await page.getByLabel("Fecha").fill(date);
  await page.getByLabel("Día completo").uncheck();
  await page.getByLabel("Desde").fill("14:00");
  await page.getByLabel("Hasta").fill("14:30");
  await page.getByLabel("Motivo (opcional)").fill("Reunión");
  await page.getByRole("button", { name: "Bloquear" }).click();
  await expect.poll(() => db.blockedDate.count()).toBe(1);
  await shot(page, "05a-bloqueo");
  await phone.goto(`/turnos?date=${date}`);
  await expect(phone.getByText("14:00", { exact: true })).toHaveCount(0);
  await shot(phone, "05b-web-sin-horarios-bloqueados");

  // Paso 6: limpiar.
  await page.goto(`/admin/turnos?date=${date}`);
  await page.getByRole("row").filter({ hasText: "María López" }).getByRole("button", { name: "Cancelar" }).click();
  await expect.poll(async () => (await db.appointment.findFirstOrThrow()).status).toBe("CANCELLED");
  await shot(page, "06-reserva-de-muestra-cancelada");
});
