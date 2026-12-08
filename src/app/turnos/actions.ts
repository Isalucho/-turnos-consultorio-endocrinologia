"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getAvailableSlots } from "@/lib/availability";
import { cancelUrl, generateCancelToken, hashCancelToken } from "@/lib/cancel-token";
import { addDays, formatDateISO, formatDateLong, parseDateOnly, todayDateOnly } from "@/lib/dates";
import { sendAppointmentCancelledEmail, sendAppointmentConfirmedEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { suggestConsultType } from "@/lib/consult";
import { bookingRule, getClientIp, isLimited, recordHit } from "@/lib/rate-limit";
import { CancelTokenSchema, PublicBookAppointmentSchema } from "@/lib/validations";

type BookField = "name" | "dni" | "phone" | "email" | "obraSocial" | "privacyAccepted";

export type BookState =
  | {
      errors?: Partial<Record<BookField, string[]>>;
      message?: string;
      // React 19 resets the form after the action runs: sending back what was typed lets the form refill itself
      // after an error, so the patient doesn't have to write everything again.
      values?: Record<string, string>;
      attempt?: number;
    }
  | undefined;

const KEPT_FIELDS = ["startTime", "name", "dni", "phone", "email", "obraSocial", "reason", "privacyAccepted"] as const;

function withValues(formData: FormData, state: NonNullable<BookState>): BookState {
  const values = Object.fromEntries(KEPT_FIELDS.map((field) => [field, String(formData.get(field) ?? "")]));
  return { ...state, values, attempt: Date.now() };
}

const MAX_BOOKING_DAYS_AHEAD = 120;
// Evita que un mismo DNI ocupe la agenda. La administradora no tiene este límite al dar turnos a mano.
const MAX_ACTIVE_APPOINTMENTS = 2;

export async function bookAppointmentAction(_state: BookState, formData: FormData): Promise<BookState> {
  const limit = bookingRule(await getClientIp());
  if (limit && (await isLimited([limit]))) {
    return withValues(formData, { message: "Demasiados turnos pedidos desde esta conexión. Probá de nuevo en una hora o llamá al consultorio." });
  }

  const validated = PublicBookAppointmentSchema.safeParse({
    date: formData.get("date"),
    startTime: formData.get("startTime"),
    reason: (formData.get("reason") as string) || undefined,
    name: formData.get("name") ?? "",
    dni: formData.get("dni") ?? "",
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    obraSocial: (formData.get("obraSocial") as string) || undefined,
    privacyAccepted: formData.get("privacyAccepted"),
  });

  if (!validated.success) {
    const { fieldErrors } = validated.error.flatten();
    if (fieldErrors.date || fieldErrors.startTime) {
      return withValues(formData, { message: "Elegí un horario válido para continuar." });
    }
    return withValues(formData, { errors: fieldErrors });
  }

  const { date: dateStr, startTime, reason, name, dni, phone, email, obraSocial } = validated.data;
  const date = parseDateOnly(dateStr);

  const maxDate = addDays(todayDateOnly(), MAX_BOOKING_DAYS_AHEAD);
  if (date.getTime() > maxDate.getTime()) {
    return withValues(formData, { message: `Solo se pueden sacar turnos con hasta ${MAX_BOOKING_DAYS_AHEAD} días de anticipación.` });
  }

  // Se revalida la disponibilidad en el servidor por si cambió desde que se cargó la página.
  const slots = await getAvailableSlots(date);
  const slot = slots.find((s) => s.startTime === startTime);
  if (!slot) {
    return withValues(formData, { message: "Ese horario ya no está disponible. Elegí otro." });
  }

  if (limit) await recordHit([limit.key]);

  const { token, tokenHash } = generateCancelToken();

  try {
    await prisma.$transaction(async (tx) => {
      // Lock per DNI until the transaction ends: two simultaneous bookings with the same DNI run one after the
      // other, so the second one sees the patient and the appointment the first one created. Without it both could
      // pass the 2-appointment limit, or both could try to create the same new patient.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking-dni:${dni}`}))`;

      // Si el DNI ya existe, el turno se asigna a ese paciente SIN pisar sus datos: si no, cualquiera que conozca
      // un DNI podría cambiarle el nombre, el celular o el email a otra persona. Los datos los corrige la secretaria.
      const existing = await tx.user.findFirst({ where: { dni, role: "PACIENTE" } });
      const patient =
        existing ??
        (await tx.user.create({
          data: {
            name,
            dni,
            phone,
            // Si ese email ya es de otro paciente, se crea sin email para no chocar con el índice único.
            email: email && !(await tx.user.findUnique({ where: { email } })) ? email : null,
            obraSocial,
            role: "PACIENTE",
            privacyAcceptedAt: new Date(),
          },
        }));

      const activeCount = await tx.appointment.count({
        where: { patientId: patient.id, status: "CONFIRMED", date: { gte: todayDateOnly() } },
      });
      if (activeCount >= MAX_ACTIVE_APPOINTMENTS) throw new Error("LIMIT_REACHED");

      // Chequeo dentro de la transacción para evitar doble-booking por una condición de carrera.
      const clash = await tx.appointment.findFirst({
        where: { date, startTime: slot.startTime, status: "CONFIRMED" },
      });
      if (clash) throw new Error("SLOT_TAKEN");

      await tx.appointment.create({
        data: {
          patientId: patient.id,
          date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason,
          consultType: await suggestConsultType(patient.id, tx),
          cancelTokenHash: tokenHash,
        },
      });
    });
  } catch (error) {
    const isUniqueViolation = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
    if (isUniqueViolation && JSON.stringify(error.meta ?? {}).includes("email")) {
      // Another patient took that email a moment ago: the next attempt creates the patient without it.
      return withValues(formData, { message: "No pudimos guardar el turno. Tocá Confirmar turno de nuevo." });
    }
    if (isUniqueViolation || (error instanceof Error && error.message === "SLOT_TAKEN")) {
      return withValues(formData, { message: "Ese horario se acaba de ocupar. Elegí otro." });
    }
    if (error instanceof Error && error.message === "LIMIT_REACHED") {
      return withValues(formData, {
        message: `Ya hay ${MAX_ACTIVE_APPOINTMENTS} turnos pendientes con este DNI. Para sacar otro, cancelá uno desde el link del email o llamá al consultorio.`,
      });
    }
    throw error;
  }

  // El aviso va al email que se escribió en esta reserva: es de este turno, aunque el paciente ya existiera.
  if (email) {
    await sendAppointmentConfirmedEmail({
      to: email,
      patientName: name,
      dateLabel: formatDateLong(date),
      startTime: slot.startTime,
      endTime: slot.endTime,
      cancelUrl: cancelUrl(token),
    });
  }

  revalidatePath("/admin", "layout");
  revalidatePath("/turnos");

  const params = new URLSearchParams({ fecha: formatDateISO(date), hora: slot.startTime });
  if (email) params.set("email", "1");
  redirect(`/turnos/confirmado?${params}`);
}

export type CancelState = { cancelled?: boolean; message?: string } | undefined;

export async function cancelByTokenAction(_state: CancelState, formData: FormData): Promise<CancelState> {
  const parsed = CancelTokenSchema.safeParse(formData.get("token"));
  if (!parsed.success) return { message: "El link no es válido." };

  const appointment = await prisma.appointment.findUnique({
    where: { cancelTokenHash: hashCancelToken(parsed.data) },
    include: { patient: true },
  });
  if (!appointment || appointment.status !== "CONFIRMED" || appointment.date < todayDateOnly()) {
    return { message: "Este turno ya no se puede cancelar desde acá. Si necesitás ayuda, llamá al consultorio." };
  }

  // updateMany con status en el filtro: si dos pedidos llegan juntos, solo uno cancela y manda el mail.
  const { count } = await prisma.appointment.updateMany({
    where: { id: appointment.id, status: "CONFIRMED" },
    data: { status: "CANCELLED" },
  });
  if (count === 0) return { cancelled: true };

  if (appointment.patient.email) {
    await sendAppointmentCancelledEmail({
      to: appointment.patient.email,
      patientName: appointment.patient.name,
      dateLabel: formatDateLong(appointment.date),
      startTime: appointment.startTime,
    });
  }

  revalidatePath("/admin", "layout");
  revalidatePath("/turnos");
  return { cancelled: true };
}
