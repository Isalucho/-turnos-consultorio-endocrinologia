// What a patient does on the public site, on a PC and on a phone (both Playwright projects run every test).
import { expect, test, type Page } from "@playwright/test";

import { db, knownCancelToken, nextWorkday, resetAndSeed } from "./db";
import { CLINIC, PHONES } from "./test-env";

test.beforeEach(resetAndSeed);
test.afterAll(() => db.$disconnect());

async function fillPatient(page: Page, overrides: Partial<Record<"name" | "dni" | "phone" | "email", string>> = {}) {
  const v = { name: "Ana Gómez", dni: "30.123.456", phone: "3865 111111", email: "", ...overrides };
  await page.getByLabel("Nombre y apellido").fill(v.name);
  await page.getByLabel("DNI").fill(v.dni);
  await page.getByLabel("Celular").fill(v.phone);
  await page.getByLabel("Email (opcional)").fill(v.email);
  await page.getByLabel("Obra social / prepaga (opcional)").selectOption("Subsidio de Salud");
}

test("la página principal invita a sacar turno y muestra dirección y teléfonos", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Sacá tu turno online");
  await expect(page.getByText(`${CLINIC.address}, ${CLINIC.city}`)).toBeVisible();
  for (const phone of PHONES) {
    await expect(page.getByRole("link", { name: phone })).toHaveAttribute("href", `tel:${phone}`);
  }
  await expect(page.getByRole("link", { name: /registr/i })).toHaveCount(0);
  await page.getByRole("link", { name: "Sacar turno" }).first().click();
  await expect(page).toHaveURL(/\/turnos$/);
});

test("reserva completa sin email: elige día y horario, completa datos y queda confirmado", async ({ page }) => {
  const date = nextWorkday();
  await page.goto("/turnos");
  await page.getByLabel("Fecha").fill(date);
  await page.getByLabel("Fecha").dispatchEvent("change");
  await expect(page).toHaveURL(new RegExp(`date=${date}`));

  await page.getByText("14:30", { exact: true }).click();
  await fillPatient(page);
  await page.getByLabel(/Leí y acepto la/).check();
  await page.getByRole("button", { name: "Confirmar turno" }).click();

  await expect(page).toHaveURL(/\/turnos\/confirmado/);
  await expect(page.getByText("¡Turno confirmado!")).toBeVisible();
  await expect(page.getByText(/a las 14:30 hs/)).toBeVisible();
  await expect(page.getByRole("link", { name: PHONES[0] })).toBeVisible();

  const patient = await db.user.findFirstOrThrow({ where: { dni: "30123456" } });
  expect(patient.obraSocial).toBe("Subsidio de Salud");
  const appointment = await db.appointment.findFirstOrThrow({ where: { patientId: patient.id } });
  expect(appointment.startTime).toBe("14:30");

  // El horario ya no se ofrece.
  await page.goto(`/turnos?date=${date}`);
  await expect(page.getByText("14:15", { exact: true })).toBeVisible();
  await expect(page.getByText("14:30", { exact: true })).toHaveCount(0);
});

test("con email, la confirmación avisa que llega un mail", async ({ page }) => {
  await page.goto(`/turnos?date=${nextWorkday()}`);
  await page.getByText("14:00", { exact: true }).click();
  await fillPatient(page, { email: "ana@prueba.local" });
  await page.getByLabel(/Leí y acepto la/).check();
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page.getByText(/Te mandamos un email/)).toBeVisible();
});

test("si se equivoca en un dato ve el error y no pierde lo que escribió", async ({ page }) => {
  await page.goto(`/turnos?date=${nextWorkday()}`);
  await page.getByText("15:00", { exact: true }).click();
  await fillPatient(page, { dni: "abc" });
  await page.getByLabel(/Leí y acepto la/).check();
  await page.getByRole("button", { name: "Confirmar turno" }).click();

  await expect(page.getByText("Ingresá el DNI solo con números")).toBeVisible();
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue("Ana Gómez");
  await expect(page.getByLabel("Celular")).toHaveValue("3865 111111");
  await expect(page.getByLabel("Obra social / prepaga (opcional)")).toHaveValue("Subsidio de Salud");
  await expect(page.getByRole("radio", { name: "15:00" })).toBeChecked();

  await page.getByLabel("DNI").fill("30123456");
  await page.getByLabel(/Leí y acepto la/).check();
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page.getByText("¡Turno confirmado!")).toBeVisible();
});

test("después de un error la casilla de privacidad sigue marcada", async ({ page }) => {
  await page.goto(`/turnos?date=${nextWorkday()}`);
  await page.getByText("15:00", { exact: true }).click();
  await fillPatient(page, { dni: "abc" });
  await page.getByLabel(/Leí y acepto la/).check();
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page.getByText("Ingresá el DNI solo con números")).toBeVisible();
  await expect(page.getByLabel(/Leí y acepto la/)).toBeChecked({ timeout: 2_000 });
});

test("sin aceptar la privacidad el navegador no deja confirmar", async ({ page }) => {
  await page.goto(`/turnos?date=${nextWorkday()}`);
  await page.getByText("14:00", { exact: true }).click();
  await fillPatient(page);
  await page.getByRole("button", { name: "Confirmar turno" }).click();
  await expect(page).toHaveURL(/\/turnos\?date=/);
  expect(await db.appointment.count()).toBe(0);
});

test("cancelar por el link: muestra solo fecha y hora, pide confirmar y libera el horario", async ({ page }) => {
  const date = nextWorkday();
  const patient = await db.user.create({
    data: { name: "Ana Gómez", dni: "30123456", phone: "1", email: "ana@prueba.local", role: "PACIENTE" },
  });
  const appointment = await db.appointment.create({
    data: { patientId: patient.id, date: new Date(`${date}T00:00:00Z`), startTime: "14:00", endTime: "14:15" },
  });
  const token = await knownCancelToken(appointment.id);

  await page.goto(`/turnos/cancelar/${token}`);
  await expect(page.getByText(/a las 14:00 hs/)).toBeVisible();
  await expect(page.getByText("Ana Gómez")).toHaveCount(0);
  await expect(page.getByText("30123456")).toHaveCount(0);

  await page.getByRole("button", { name: "Sí, cancelar turno" }).click();
  await expect(page.getByText(/cancelado/)).toBeVisible();
  await expect.poll(async () => (await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe(
    "CANCELLED",
  );

  await page.goto(`/turnos?date=${date}`);
  await expect(page.getByText("14:00", { exact: true })).toBeVisible();
});

test("al cancelar por el link se ve el mensaje de confirmación", async ({ page }) => {
  const patient = await db.user.create({ data: { name: "Ana", dni: "30123456", phone: "1", role: "PACIENTE" } });
  const appointment = await db.appointment.create({
    data: { patientId: patient.id, date: new Date(`${nextWorkday()}T00:00:00Z`), startTime: "14:00", endTime: "14:15" },
  });
  await page.goto(`/turnos/cancelar/${await knownCancelToken(appointment.id)}`);
  await page.getByRole("button", { name: "Sí, cancelar turno" }).click();
  await expect(page.getByText("Listo, el turno quedó cancelado")).toBeVisible({ timeout: 5_000 });
});

test("un link de cancelación inventado no muestra nada", async ({ page }) => {
  await page.goto(`/turnos/cancelar/${"a".repeat(64)}`);
  await expect(page.getByText("El link no es válido")).toBeVisible();
  await page.goto("/turnos/cancelar/cualquier-cosa");
  await expect(page.getByText("El link no es válido")).toBeVisible();
});

test("un día bloqueado y un fin de semana no ofrecen horarios", async ({ page }) => {
  const date = nextWorkday();
  await db.blockedDate.create({ data: { date: new Date(`${date}T00:00:00Z`), reason: "Feriado" } });
  await page.goto(`/turnos?date=${date}`);
  await expect(page.getByText("No hay horarios disponibles ese día")).toBeVisible();

  const sunday = new Date(`${date}T00:00:00Z`);
  while (sunday.getUTCDay() !== 0) sunday.setUTCDate(sunday.getUTCDate() + 1);
  await page.goto(`/turnos?date=${sunday.toISOString().slice(0, 10)}`);
  await expect(page.getByText("No hay horarios disponibles ese día")).toBeVisible();
});

test("una fecha pasada o inventada en la dirección muestra hoy", async ({ page }) => {
  await page.goto("/turnos?date=2020-01-01");
  await expect(page.getByLabel("Fecha")).not.toHaveValue("2020-01-01");
  await page.goto("/turnos?date=no-es-fecha");
  await expect(page.getByRole("heading", { name: "Sacar turno" })).toBeVisible();
});

test("las direcciones viejas de registro y mis turnos llevan a sacar turno", async ({ page }) => {
  await page.goto("/registro");
  await expect(page).toHaveURL(/\/turnos$/);
  await page.goto("/turnos/mis-turnos");
  await expect(page).toHaveURL(/\/turnos$/);
});
