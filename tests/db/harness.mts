// Shared setup for the database tests (like Utopía's FlujoMesaTests): real server actions + real Postgres
// (the "consultorio-test" Supabase project), with only the Next.js runtime pieces simulated.
import { readFileSync } from "node:fs";
import path from "node:path";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";

const TEST_PROJECT_REF = "yyagxdqjbgiljkuujscg";
const root = path.resolve(import.meta.dirname, "..", "..");

// Safety lock: these tests create and delete data, so they only run against the test project. The URL is read
// from .env.test and forced into process.env before Prisma is imported (dotenv never overrides it).
const envTest = readFileSync(path.join(root, ".env.test"), "utf8");
const url = envTest.match(/^DATABASE_URL="?([^"\r\n]+)"?/m)?.[1];
if (!url || !url.includes(TEST_PROJECT_REF)) {
  throw new Error(`.env.test no apunta a la base de pruebas (${TEST_PROJECT_REF}). No se corre nada.`);
}
process.env.DATABASE_URL = url;
process.env.SITE_URL = "https://prueba.local";
process.env.CLINIC_PHONE = "3865734258, 3865862170";
delete process.env.RESEND_API_KEY;

export type SentEmail = { kind: string; to: string; [key: string]: unknown };

export const sim = {
  /** null = no session; otherwise the role of the logged-in user. */
  role: "ADMIN" as "ADMIN" | "PACIENTE" | null,
  ip: "10.0.0.1" as string | null,
  emails: [] as SentEmail[],
};

export class Redirect extends Error {
  constructor(public url: string) {
    super(`NEXT_REDIRECT ${url}`);
  }
}

const src = (file: string) => pathToFileURL(path.join(root, "src", file)).href;

mock.module("next/cache", { namedExports: { revalidatePath: () => {}, revalidateTag: () => {} } });
mock.module("next/navigation", {
  namedExports: {
    redirect: (to: string) => {
      throw new Redirect(to);
    },
  },
});
mock.module("next/headers", {
  namedExports: {
    headers: async () => new Headers(sim.ip ? { "x-forwarded-for": sim.ip } : {}),
  },
});
mock.module(src("lib/session.ts"), {
  namedExports: {
    requireUser: async () => {
      if (!sim.role) throw new Redirect("/login");
      return { id: "sim-user", role: sim.role, name: "Sim", email: null };
    },
    requireAdmin: async () => {
      if (sim.role !== "ADMIN") throw new Redirect(sim.role ? "/" : "/login");
      return { id: "sim-admin", role: "ADMIN", name: "Admin", email: null };
    },
  },
});
const record =
  (kind: string) =>
  async (params: { to: string }) => {
    sim.emails.push({ kind, ...params });
  };
mock.module(src("lib/email.ts"), {
  namedExports: {
    sendAppointmentConfirmedEmail: record("confirmed"),
    sendAppointmentCancelledEmail: record("cancelled"),
    sendPasswordResetEmail: record("password-reset"),
  },
});

export const { prisma } = await import("../../src/lib/prisma");
export const dates = await import("../../src/lib/dates");

/** Empties every table (test database only) and resets the simulated request. */
export async function resetDatabase() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE "ClinicalNoteRevision", "ClinicalNote", "PasswordResetToken", "Appointment", "BlockedDate",
     "WorkingHours", "RateLimitHit", "User" CASCADE`,
  );
  sim.role = "ADMIN";
  sim.ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  sim.emails = [];
}

/** A future date (in clinic time) that falls on the given weekday (0 = Sunday), at least `minDays` ahead. */
export function futureWeekday(weekday: number, minDays = 7) {
  let date = dates.addDays(dates.todayDateOnly(), minDays);
  while (date.getUTCDay() !== weekday) date = dates.addDays(date, 1);
  return date;
}

export async function openThursdayAfternoon() {
  // 14:00 to 15:00 in 15-minute slots: 14:00, 14:15, 14:30, 14:45.
  await prisma.workingHours.create({
    data: { dayOfWeek: 4, startTime: "14:00", endTime: "15:00", slotDurationMinutes: 15 },
  });
  return futureWeekday(4);
}

export function form(values: Record<string, string | undefined>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) if (value !== undefined) data.set(key, value);
  return data;
}

/** Runs a server action that may end in redirect(); returns either its state or the redirect target. */
export async function run<T>(action: () => Promise<T>): Promise<{ state?: T; redirectTo?: string }> {
  try {
    return { state: await action() };
  } catch (error) {
    if (error instanceof Redirect) return { redirectTo: error.url };
    throw error;
  }
}
