"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getAvailableSlots } from "@/lib/availability";
import { addDays, formatDateLong, parseDateOnly, todayDateOnly } from "@/lib/dates";
import { sendAppointmentCancelledEmail, sendAppointmentConfirmedEmail, sendAppointmentRescheduledEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { suggestConsultType } from "@/lib/consult";
import { requirePaciente } from "@/lib/session";
import { BookAppointmentSchema } from "@/lib/validations";

export type BookState = { message?: string } | undefined;

const MAX_BOOKING_DAYS_AHEAD = 120;
// Evita que una sola cuenta ocupe la agenda. La administradora no tiene este límite al dar turnos a mano.
const MAX_ACTIVE_APPOINTMENTS = 2;

export async function bookAppointmentAction(_state: BookState, formData: FormData): Promise<BookState> {
  const user = await requirePaciente();

  const validated = BookAppointmentSchema.safeParse({
    date: formData.get("date"),
    startTime: formData.get("startTime"),
    reason: (formData.get("reason") as string) || undefined,
  });

  if (!validated.success) {
    return { message: "Elegí un horario válido para continuar." };
  }

  const rescheduleId = (formData.get("rescheduleId") as string) || null;
  const { date: dateStr, startTime, reason } = validated.data;
  const date = parseDateOnly(dateStr);

  const maxDate = addDays(todayDateOnly(), MAX_BOOKING_DAYS_AHEAD);
  if (date.getTime() > maxDate.getTime()) {
    return { message: `Solo se pueden sacar turnos con hasta ${MAX_BOOKING_DAYS_AHEAD} días de anticipación.` };
  }

  // Se revalida la disponibilidad en el servidor por si cambió desde que se cargó la página.
  const slots = await getAvailableSlots(date);
  const slot = slots.find((s) => s.startTime === startTime);
  if (!slot) {
    return { message: "Ese horario ya no está disponible. Elegí otro." };
  }

  let previousAppointment = null;
  if (rescheduleId) {
    previousAppointment = await prisma.appointment.findUnique({ where: { id: rescheduleId } });
    if (
      !previousAppointment ||
      previousAppointment.patientId !== user.id ||
      previousAppointment.status !== "CONFIRMED"
    ) {
      return { message: "No se pudo reprogramar ese turno." };
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      if (previousAppointment) {
        await tx.appointment.update({
          where: { id: previousAppointment.id },
          data: { status: "CANCELLED" },
        });
      }

      // En una reprogramación el turno anterior ya quedó cancelado arriba, así que no cuenta contra el límite.
      const activeCount = await tx.appointment.count({
        where: { patientId: user.id, status: "CONFIRMED", date: { gte: todayDateOnly() } },
      });
      if (activeCount >= MAX_ACTIVE_APPOINTMENTS) throw new Error("LIMIT_REACHED");

      // Chequeo dentro de la transacción para evitar doble-booking por una condición de carrera.
      const clash = await tx.appointment.findFirst({
        where: { date, startTime: slot.startTime, status: "CONFIRMED" },
      });
      if (clash) throw new Error("SLOT_TAKEN");

      await tx.appointment.create({
        data: {
          patientId: user.id,
          date,
          startTime: slot.startTime,
          endTime: slot.endTime,
          reason,
          // Se calcula antes de cancelar el turno anterior en una reprogramación, para no volver a "primera consulta".
          consultType: previousAppointment?.consultType ?? (await suggestConsultType(user.id, tx)),
        },
      });
    });
  } catch (error) {
    const isUniqueViolation = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
    if (isUniqueViolation || (error instanceof Error && error.message === "SLOT_TAKEN")) {
      return { message: "Ese horario se acaba de ocupar. Elegí otro." };
    }
    if (error instanceof Error && error.message === "LIMIT_REACHED") {
      return {
        message: `Ya tenés ${MAX_ACTIVE_APPOINTMENTS} turnos pendientes. Cancelá uno desde "Mis turnos" o comunicate con el consultorio para sacar otro.`,
      };
    }
    throw error;
  }

  const dateLabel = formatDateLong(date);
  const patientEmail = user.email as string;
  const patientName = user.name ?? "Paciente";

  if (previousAppointment) {
    await sendAppointmentRescheduledEmail({
      to: patientEmail,
      patientName,
      previousDateLabel: formatDateLong(previousAppointment.date),
      previousStartTime: previousAppointment.startTime,
      newDateLabel: dateLabel,
      newStartTime: slot.startTime,
      newEndTime: slot.endTime,
    });
  } else {
    await sendAppointmentConfirmedEmail({
      to: patientEmail,
      patientName,
      dateLabel,
      startTime: slot.startTime,
      endTime: slot.endTime,
    });
  }

  revalidatePath("/admin", "layout");
  redirect("/turnos/mis-turnos?confirmado=1");
}

export async function cancelAppointmentAction(formData: FormData) {
  const user = await requirePaciente();
  const appointmentId = formData.get("appointmentId") as string;

  const appointment = await prisma.appointment.findUnique({ where: { id: appointmentId } });
  if (!appointment || appointment.patientId !== user.id || appointment.status !== "CONFIRMED") {
    return;
  }

  await prisma.appointment.update({ where: { id: appointmentId }, data: { status: "CANCELLED" } });

  await sendAppointmentCancelledEmail({
    to: user.email as string,
    patientName: user.name ?? "Paciente",
    dateLabel: formatDateLong(appointment.date),
    startTime: appointment.startTime,
  });

  revalidatePath("/turnos/mis-turnos");
  revalidatePath("/admin", "layout");
}
