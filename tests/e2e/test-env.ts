// Environment for the browser tests: the app runs against the "consultorio-test" Supabase project and NOTHING
// from production (.env) leaks in: process env vars win over .env files in Next.js, so every sensitive one is
// overridden here.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const TEST_PROJECT_REF = "yyagxdqjbgiljkuujscg";
export const root = path.resolve(__dirname, "..", "..");

const envTest = readFileSync(path.join(root, ".env.test"), "utf8");
export const TEST_DATABASE_URL = envTest.match(/^DATABASE_URL="?([^"\r\n]+)"?/m)?.[1] ?? "";
if (!TEST_DATABASE_URL.includes(TEST_PROJECT_REF)) {
  throw new Error(`.env.test no apunta a la base de pruebas (${TEST_PROJECT_REF}). No se corre nada.`);
}

export const PORT = 3100;
export const BASE_URL = `http://127.0.0.1:${PORT}`;

// Stable across the config process and the workers (Playwright re-imports this file), new for every run.
process.env.E2E_ADMIN_PASSWORD ??= `e2e-${randomBytes(12).toString("hex")}`;
export const ADMIN = { email: "admin@prueba.local", password: process.env.E2E_ADMIN_PASSWORD, name: "Secretaría" };
export const PHONES = ["3865734258", "3865862170"];
// The clinic's public data (as shown on dragracieladip.com.ar), so the demo screenshots look like the real site.
export const CLINIC = { doctor: "Dra. Graciela Dip", address: "Diego de Villaroel 856", city: "Aguilares, Tucumán" };

export const serverEnv: Record<string, string> = {
  DATABASE_URL: TEST_DATABASE_URL,
  AUTH_SECRET: randomBytes(32).toString("hex"),
  AUTH_TRUST_HOST: "true",
  // NOT empty: on Windows an empty env var is dropped, and then Next would load the real key from .env.
  // An invalid key makes Resend reject every send, so tests can never email anyone.
  RESEND_API_KEY: "re_invalid_key_for_e2e_tests",
  EMAIL_FROM: "Pruebas <noreply@prueba.local>",
  SITE_URL: BASE_URL,
  CLINIC_DOCTOR: CLINIC.doctor,
  CLINIC_ADDRESS: CLINIC.address,
  CLINIC_CITY: CLINIC.city,
  CLINIC_PHONE: PHONES.join(", "),
};
