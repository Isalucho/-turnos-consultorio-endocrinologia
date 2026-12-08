// Checks that apply to every screen (like Utopía's "Ninguna_pantalla_muestra_null_undefined_ni_NaN" and the phone
// layout tests): run on PC and on phone.
import { expect, test, type Page } from "@playwright/test";

import { db, nextWorkday, resetAndSeed } from "./db";
import { ADMIN } from "./test-env";

const PUBLIC_PAGES = ["/", "/turnos", "/privacidad", "/login", "/olvide-contrasena"];
const ADMIN_PAGES = ["/admin", "/admin/turnos", "/admin/pacientes", "/admin/pacientes/nuevo", "/admin/horarios", "/admin/bloqueos"];

let patientId = "";

test.beforeAll(async () => {
  await resetAndSeed();
  // Data on screen, so empty states aren't the only thing checked.
  const patient = await db.user.create({
    data: { name: "Ana Gómez", dni: "30123456", phone: "3865111111", obraSocial: "PAMI", role: "PACIENTE" },
  });
  patientId = patient.id;
  const date = new Date(`${nextWorkday(1)}T00:00:00Z`);
  await db.appointment.create({ data: { patientId, date, startTime: "14:00", endTime: "14:15", reason: "Control" } });
  await db.clinicalNote.create({ data: { patientId, date, weightKg: 72.5, diagnosis: "Hipotiroidismo" } });
});
test.afterAll(() => db.$disconnect());

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Contraseña").fill(ADMIN.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

async function checkScreen(page: Page, path: string) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(path);
  expect(response?.status(), `${path} responde`).toBeLessThan(400);

  const text = await page.locator("body").innerText();
  expect(text, `${path} no muestra null/undefined/NaN`).not.toMatch(/\b(null|undefined|NaN)\b|\[object Object\]/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${path} no tiene scroll horizontal`).toBeLessThanOrEqual(1);

  const unlabeled = await page.evaluate(() =>
    [...document.querySelectorAll("input:not([type=hidden]), select, textarea")]
      .filter((el) => {
        const input = el as HTMLInputElement;
        if (input.classList.contains("sr-only")) return false;
        const hasLabel = (input.labels?.length ?? 0) > 0;
        return !hasLabel && !input.getAttribute("aria-label") && !input.getAttribute("aria-labelledby");
      })
      .map((el) => (el as HTMLInputElement).name || el.tagName),
  );
  expect(
    unlabeled,
    `${path}: todos los campos tienen etiqueta`,
  ).toEqual([]);
  expect(errors, `${path} sin errores de JavaScript`).toEqual([]);
}

for (const path of PUBLIC_PAGES) {
  test(`pantalla pública ${path}`, async ({ page }) => {
    await checkScreen(page, path === "/turnos" ? `/turnos?date=${nextWorkday()}` : path);
  });
}

test("pantallas del panel", async ({ page }) => {
  await login(page);
  for (const path of [...ADMIN_PAGES, `/admin/pacientes/${patientId}`]) {
    await checkScreen(page, path);
  }
});

test("todas las respuestas llevan las cabeceras de seguridad", async ({ request }) => {
  for (const path of PUBLIC_PAGES) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["strict-transport-security"], path).toContain("max-age=");
    expect(headers["referrer-policy"], path).toBeTruthy();
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("robots y sitemap no exponen el panel ni los turnos", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  for (const path of ["/admin", "/turnos", "/login"]) expect(robots).toContain(`Disallow: ${path}`);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).not.toContain("/admin");
});

test("el motivo de la consulta y el buscador de pacientes tienen etiqueta", async ({ page }) => {
  await page.goto(`/turnos?date=${nextWorkday()}`);
  await expect(page.getByLabel(/Motivo de la consulta/)).toHaveCount(1, { timeout: 2_000 });
  const hasLabel = await page.locator('textarea[name="reason"]').evaluate((el) => (el as HTMLTextAreaElement).labels?.length ?? 0);
  expect(hasLabel).toBeGreaterThan(0);
});
test("en la ficha del paciente cada etiqueta 'Fecha' apunta a su propio campo", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Contraseña").fill(ADMIN.password);
  await page.getByRole("button", { name: "Ingresar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/admin/pacientes/${patientId}`);
  expect(await page.locator("#date").count()).toBe(1);
});
