// What the secretary does in the panel, and who can't get in (like Utopía's FlujoE2ETests "La_moza_no_entra_...").
import bcrypt from "bcryptjs";
import { expect, test, type Page } from "@playwright/test";

import { db, nextWorkday, resetAndSeed } from "./db";
import { ADMIN } from "./test-env";

test.beforeEach(async ({ page }) => {
  await resetAndSeed();
  page.on("dialog", (dialog) => dialog.accept()); // "¿Seguro que querés cancelar?" confirmations
});
test.afterAll(() => db.$disconnect());

async function login(page: Page, email = ADMIN.email, password = ADMIN.password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  // Wait for the result: navigating right away can happen before the session cookie is set.
  if (email === ADMIN.email && password === ADMIN.password) await expect(page).toHaveURL(/\/admin$/);
  else await expect(page.locator("p.text-red-600")).toBeVisible();
}

const ADMIN_PAGES = ["/admin", "/admin/turnos", "/admin/pacientes", "/admin/pacientes/nuevo", "/admin/horarios", "/admin/bloqueos"];

test("sin sesión, ninguna pantalla del panel se abre", async ({ page }) => {
  for (const path of ADMIN_PAGES) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/login$/);
  }
});

test("una contraseña equivocada no entra", async ({ page }) => {
  await login(page, ADMIN.email, "incorrecta-123");
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/);
});

test("un paciente con contraseña de antes ya no puede entrar", async ({ page }) => {
  await db.user.create({
    data: {
      name: "Paciente Viejo",
      email: "viejo@prueba.local",
      passwordHash: await bcrypt.hash("clave-vieja-1", 10),
      phone: "1",
      dni: "20111222",
      role: "PACIENTE",
    },
  });
  await login(page, "viejo@prueba.local", "clave-vieja-1");
  await expect(page).toHaveURL(/\/login$/);
});

test("después de muchas contraseñas equivocadas ni la correcta entra por un rato", async ({ page }) => {
  for (let i = 0; i < 8; i++) {
    await login(page, ADMIN.email, `mala-${i}`);
    await expect(page).toHaveURL(/\/login$/);
  }
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Contraseña").fill(ADMIN.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page.locator("p.text-red-600")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("la secretaria entra, recorre todas las pantallas y sale", async ({ page }) => {
  await login(page);
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText(`Buen`)).toBeVisible();
  for (const path of ADMIN_PAGES) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
  }
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login$/);
});

test("flujo completo: el paciente reserva en la web, la secretaria lo ve, lo cobra y lo marca realizado", async ({
  browser,
  page,
}) => {
  const date = nextWorkday();
  const patientPage = await (await browser.newContext()).newPage();
  await patientPage.goto(`/turnos?date=${date}`);
  await patientPage.getByText("14:45", { exact: true }).click();
  await patientPage.getByLabel("Nombre y apellido").fill("Beto Paz");
  await patientPage.getByLabel("DNI").fill("40111222");
  await patientPage.getByLabel("Celular").fill("3865222222");
  await patientPage.getByLabel(/Leí y acepto la/).check();
  await patientPage.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(patientPage.getByText("¡Turno confirmado!")).toBeVisible();

  await login(page);
  await page.goto(`/admin/turnos?date=${date}`);
  const row = page.getByRole("row").filter({ hasText: "Beto Paz" });
  await expect(row).toContainText("14:45 hs");
  await expect(row).toContainText("DNI 40111222");
  await expect(row).toContainText("Primera");

  await row.getByLabel("Forma de pago").selectOption("Efectivo");
  await row.getByRole("button", { name: "Marcar pagado" }).click();
  await expect.poll(async () => (await db.appointment.findFirstOrThrow()).paymentStatus).toBe("PAID");

  await page.getByRole("row").filter({ hasText: "Beto Paz" }).getByRole("button", { name: "Marcar realizado" }).click();
  await expect.poll(async () => (await db.appointment.findFirstOrThrow()).status).toBe("COMPLETED");
});

test("cancelar un turno desde el panel lo libera para la web", async ({ page }) => {
  const date = nextWorkday();
  const patient = await db.user.create({ data: { name: "Ana Gómez", dni: "30123456", phone: "1", role: "PACIENTE" } });
  await db.appointment.create({
    data: { patientId: patient.id, date: new Date(`${date}T00:00:00Z`), startTime: "14:00", endTime: "14:15" },
  });

  await login(page);
  await page.goto(`/admin/turnos?date=${date}`);
  await page.getByRole("row").filter({ hasText: "Ana Gómez" }).getByRole("button", { name: "Cancelar" }).click();
  await expect.poll(async () => (await db.appointment.findFirstOrThrow()).status).toBe("CANCELLED");

  await page.goto(`/turnos?date=${date}`);
  await expect(page.getByText("14:00", { exact: true })).toBeVisible();
});

test("un bloqueo cargado en el panel saca esos horarios de la web", async ({ page }) => {
  const date = nextWorkday();
  await login(page);
  await page.goto("/admin/bloqueos");
  await page.getByLabel("Fecha").fill(date);
  await page.getByLabel("Día completo").uncheck(); // starts checked
  await page.getByLabel("Desde").fill("14:00");
  await page.getByLabel("Hasta").fill("15:00");
  await page.getByLabel("Motivo (opcional)").fill("Trámite");
  await page.getByRole("button", { name: "Bloquear" }).click();
  await expect.poll(() => db.blockedDate.count()).toBe(1);

  await page.goto(`/turnos?date=${date}`);
  await expect(page.getByText("14:45", { exact: true })).toHaveCount(0);
  await expect(page.getByText("15:00", { exact: true })).toBeVisible();
});

test("dar de alta un paciente sin email desde el panel", async ({ page }) => {
  await login(page);
  await page.goto("/admin/pacientes/nuevo");
  await page.getByLabel("Nombre y apellido").fill("Carla Ruiz");
  await page.getByLabel("DNI").fill("35111222");
  await page.getByLabel("Teléfono").fill("3865333333");
  await page.getByRole("button", { name: /guardar|crear|agregar/i }).click();
  await expect(page).toHaveURL(/\/admin\/pacientes\/[^/]+\?nuevo=1/);
  const carla = await db.user.findFirstOrThrow({ where: { dni: "35111222" } });
  expect(carla.email).toBeNull();
});
