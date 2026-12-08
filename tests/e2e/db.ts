// Direct access to the TEST database from the browser tests: seed data and check results.
import { createHash, randomBytes } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

import { ADMIN, TEST_DATABASE_URL } from "./test-env";

export const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: TEST_DATABASE_URL }) });

export async function resetAndSeed() {
  await db.$executeRawUnsafe(
    `TRUNCATE "ClinicalNoteRevision", "ClinicalNote", "PasswordResetToken", "Appointment", "BlockedDate",
     "WorkingHours", "RateLimitHit", "User" CASCADE`,
  );
  // Monday to Friday, 14:00 to 16:00 in 15-minute slots.
  await db.workingHours.createMany({
    data: [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startTime: "14:00", endTime: "16:00", slotDurationMinutes: 15 })),
  });
  await db.user.create({
    data: {
      name: ADMIN.name,
      email: ADMIN.email,
      passwordHash: await bcrypt.hash(ADMIN.password, 10),
      phone: "-",
      dni: "-",
      role: "ADMIN",
    },
  });
}

/** Gives an appointment a known cancel token (the real one only travels by email) and returns it. */
export async function knownCancelToken(appointmentId: string) {
  const token = randomBytes(32).toString("hex");
  await db.appointment.update({
    where: { id: appointmentId },
    data: { cancelTokenHash: createHash("sha256").update(token).digest("hex") },
  });
  return token;
}

/** Next weekday (Mon-Fri) at least `minDays` from today, as YYYY-MM-DD. */
export function nextWorkday(minDays = 7) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + minDays);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
