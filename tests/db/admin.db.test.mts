// Admin panel logic and access control (like Utopía's AccesoTests + FlujoMesaTests), against the test database.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, beforeEach, describe, it } from "node:test";

import { dates, form, futureWeekday, openThursdayAfternoon, prisma, resetDatabase, run, sim } from "./harness.mjs";

const admin = await import("../../src/app/admin/actions");
const pacientes = await import("../../src/app/admin/pacientes/actions");
const { requestPasswordResetAction } = await import("../../src/app/olvide-contrasena/actions");
const { getDayAgenda } = await import("../../src/lib/day-agenda");

beforeEach(resetDatabase);
after(() => prisma.$disconnect());

async function patientWithAppointment(opts: { email?: string | null; date?: Date; startTime?: string } = {}) {
  const date = opts.date ?? (await openThursdayAfternoon());
  const patient = await prisma.user.create({
    data: { name: "Ana Gómez", dni: "30123456", phone: "1", email: opts.email ?? null, role: "PACIENTE" },
  });
  const appointment = await prisma.appointment.create({
    data: { patientId: patient.id, date, startTime: opts.startTime ?? "14:00", endTime: "14:15" },
  });
  return { patient, appointment, date };
}

describe("acceso: ninguna acción del admin funciona sin sesión de administración", () => {
  const actions: [string, () => Promise<unknown>][] = [
    ["agregar horario", () => admin.addWorkingHoursAction(undefined, form({}))],
    ["quitar horario", () => admin.deleteWorkingHoursAction(form({ id: "x" }))],
    ["agregar bloqueo", () => admin.addBlockedDateAction(undefined, form({}))],
    ["quitar bloqueo", () => admin.deleteBlockedDateAction(form({ id: "x" }))],
    ["cancelar turno", () => admin.adminCancelAppointmentAction(form({ id: "x" }))],
    ["marcar atendido", () => admin.markAppointmentCompletedAction(form({ id: "x" }))],
    ["cobrar", () => admin.markAppointmentPaidAction(form({ id: "x" }))],
    ["deshacer cobro", () => admin.undoPaymentAction(form({ id: "x" }))],
    ["crear paciente", () => pacientes.createPatientAction(undefined, form({}))],
    ["dar turno", () => pacientes.adminBookAppointmentAction(undefined, form({}))],
    ["nueva nota clínica", () => pacientes.addClinicalNoteAction(undefined, form({}))],
    ["editar nota clínica", () => pacientes.updateClinicalNoteAction(undefined, form({}))],
    ["borrar nota clínica", () => pacientes.deleteClinicalNoteAction(form({}))],
    ["restaurar nota clínica", () => pacientes.restoreClinicalNoteAction(form({}))],
  ];

  it("cubre todas las acciones exportadas", () => {
    const exported = [...Object.values(admin), ...Object.values(pacientes)].filter((v) => typeof v === "function");
    assert.equal(actions.length, exported.length, "si se agrega una acción nueva, hay que sumarla a esta lista");
  });

  for (const role of [null, "PACIENTE"] as const) {
    for (const [name, action] of actions) {
      it(`${name}: ${role ? "una sesión vieja de paciente" : "sin sesión"} es rechazada`, async () => {
        sim.role = role;
        const { redirectTo } = await run(action);
        assert.ok(redirectTo === "/login" || redirectTo === "/", `debería redirigir, fue ${redirectTo}`);
      });
    }
  }
});

describe("horarios de atención", () => {
  it("no se pueden cargar franjas superpuestas el mismo día", async () => {
    const add = (startTime: string, endTime: string) =>
      admin.addWorkingHoursAction(undefined, form({ dayOfWeek: "4", startTime, endTime, slotDurationMinutes: "15" }));
    assert.equal(await add("14:00", "18:00"), undefined);
    assert.match((await add("17:00", "19:00"))?.message ?? "", /se superpone/);
    assert.equal(await add("18:00", "20:00"), undefined, "una franja pegada no se superpone");
    assert.equal(await prisma.workingHours.count(), 2);
  });

  it("no se puede quitar una franja que tiene turnos confirmados a futuro", async () => {
    const { appointment } = await patientWithAppointment();
    const range = await prisma.workingHours.findFirstOrThrow();
    const { redirectTo } = await run(() => admin.deleteWorkingHoursAction(form({ id: range.id })));
    assert.match(decodeURIComponent(redirectTo ?? ""), /No se puede quitar esta franja: hay 1 turno/);
    assert.equal(await prisma.workingHours.count(), 1);

    await prisma.appointment.update({ where: { id: appointment.id }, data: { status: "CANCELLED" } });
    await run(() => admin.deleteWorkingHoursAction(form({ id: range.id })));
    assert.equal(await prisma.workingHours.count(), 0, "sin turnos activos ya se puede quitar");
  });
});

describe("bloqueos", () => {
  it("no se puede bloquear un horario con turnos ni una fecha pasada", async () => {
    const { date } = await patientWithAppointment();
    const block = (values: Record<string, string>) => admin.addBlockedDateAction(undefined, form(values));
    const iso = dates.formatDateISO(date);

    assert.match((await block({ date: iso, fullDay: "on" }))?.message ?? "", /se superpone con 1 turno.*14:00 \(Ana Gómez\)/);
    assert.match((await block({ date: iso, startTime: "13:00", endTime: "14:10" }))?.message ?? "", /se superpone/);
    assert.equal(await block({ date: iso, startTime: "14:15", endTime: "15:00" }), undefined, "después del turno sí");

    const past = dates.formatDateISO(dates.addDays(dates.todayDateOnly(), -1));
    assert.match((await block({ date: past, fullDay: "on" }))?.message ?? "", /fechas pasadas/);
  });

  it("la agenda del día muestra turnos, bloqueos y libres", async () => {
    const { date } = await patientWithAppointment();
    await prisma.blockedDate.create({ data: { date, startTime: "14:30", endTime: "14:45", reason: "Trámite" } });
    const agenda = await getDayAgenda(date);
    assert.deepEqual(
      agenda.entries.map((e) => `${e.startTime}:${e.kind}`),
      ["14:00:booked", "14:15:free", "14:30:blocked", "14:45:free"],
    );
  });
});

describe("turnos desde el panel", () => {
  it("cancelar avisa por mail solo si el paciente tiene email, y un turno ya cancelado no se vuelve a tocar", async () => {
    const { appointment } = await patientWithAppointment({ email: "ana@mail.com" });
    await admin.adminCancelAppointmentAction(form({ id: appointment.id }));
    await admin.adminCancelAppointmentAction(form({ id: appointment.id }));
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status, "CANCELLED");
    assert.equal(sim.emails.filter((e) => e.kind === "cancelled").length, 1);
  });

  it("sin email no se intenta mandar nada", async () => {
    const { appointment } = await patientWithAppointment({ email: null });
    await admin.adminCancelAppointmentAction(form({ id: appointment.id }));
    assert.equal(sim.emails.length, 0);
  });

  it("marcar atendido no revive un turno cancelado", async () => {
    const { appointment } = await patientWithAppointment();
    await admin.adminCancelAppointmentAction(form({ id: appointment.id }));
    await admin.markAppointmentCompletedAction(form({ id: appointment.id }));
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status, "CANCELLED");
  });

  it("cobrar se registra una sola vez y se puede deshacer; un turno cancelado no se cobra", async () => {
    const { appointment } = await patientWithAppointment();
    const pay = (method: string) =>
      admin.markAppointmentPaidAction(form({ id: appointment.id, method, consultType: "PRIMERA" }));

    await pay("EFECTIVO");
    await pay("TRANSFERENCIA");
    let a = await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } });
    assert.equal(a.paymentStatus, "PAID");
    assert.equal(a.paymentMethod, "EFECTIVO", "el segundo cobro no pisa el primero");

    await admin.undoPaymentAction(form({ id: appointment.id }));
    a = await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } });
    assert.equal(a.paymentStatus, "PENDING");
    assert.equal(a.paymentMethod, null);

    await admin.adminCancelAppointmentAction(form({ id: appointment.id }));
    await pay("EFECTIVO");
    assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).paymentStatus, "PENDING");
  });

  it("un medio de pago inválido se rechaza con un mensaje", async () => {
    const { appointment } = await patientWithAppointment();
    const { redirectTo } = await run(() =>
      admin.markAppointmentPaidAction(form({ id: appointment.id, method: "BITCOIN", consultType: "PRIMERA" })),
    );
    assert.match(redirectTo ?? "", /pagoError=/);
  });

  it("la secretaria da un turno con link para cancelar en el mail, y no en un horario ocupado", async () => {
    const { patient, date } = await patientWithAppointment({ email: "ana@mail.com" });
    const give = (startTime: string) =>
      run(() =>
        pacientes.adminBookAppointmentAction(
          undefined,
          form({ patientId: patient.id, date: dates.formatDateISO(date), startTime, notify: "on" }),
        ),
      );

    assert.match((await give("14:00")).state?.message ?? "", /ya no está disponible/);
    const ok = await give("14:15");
    assert.match(ok.redirectTo ?? "", /turno=ok/);

    const email = sim.emails.find((e) => e.kind === "confirmed");
    const token = String(email?.cancelUrl).split("/").pop()!;
    const created = await prisma.appointment.findFirstOrThrow({ where: { startTime: "14:15" } });
    assert.equal(created.cancelTokenHash, createHash("sha256").update(token).digest("hex"));
  });

  it("la secretaria puede dar más de 2 turnos al mismo paciente (el límite es solo para la web)", async () => {
    const { patient, date } = await patientWithAppointment();
    for (const startTime of ["14:15", "14:30"]) {
      await run(() =>
        pacientes.adminBookAppointmentAction(
          undefined,
          form({ patientId: patient.id, date: dates.formatDateISO(date), startTime }),
        ),
      );
    }
    assert.equal(await prisma.appointment.count({ where: { patientId: patient.id } }), 3);
  });

  it("no da turnos en fechas pasadas", async () => {
    const { patient } = await patientWithAppointment();
    const past = dates.formatDateISO(dates.addDays(dates.todayDateOnly(), -7));
    const { state } = await run(() =>
      pacientes.adminBookAppointmentAction(undefined, form({ patientId: patient.id, date: past, startTime: "14:00" })),
    );
    assert.match(state?.message ?? "", /fechas pasadas/);
  });
});

describe("pacientes e historia clínica", () => {
  it("no se puede crear un paciente con un DNI o email que ya existen", async () => {
    await patientWithAppointment({ email: "ana@mail.com" });
    const create = (values: Record<string, string>) => run(() => pacientes.createPatientAction(undefined, form(values)));

    const sameDni = await create({ name: "Otra", dni: "30.123.456", phone: "123456" });
    assert.match(sameDni.state?.errors?.dni?.[0] ?? "", /Ya existe un paciente con este DNI/);

    const sameEmail = await create({ name: "Otra", dni: "40111222", phone: "123456", email: "ANA@mail.com" });
    assert.match(sameEmail.state?.errors?.email?.[0] ?? "", /email/);

    const ok = await create({ name: "Beto Paz", dni: "40111222", phone: "123456", email: "" });
    assert.match(ok.redirectTo ?? "", /nuevo=1/);
  });

  it("editar una nota guarda la versión anterior; borrar y restaurar no pierden nada", async () => {
    const { patient } = await patientWithAppointment();
    await pacientes.addClinicalNoteAction(
      undefined,
      form({ patientId: patient.id, date: "2026-12-01", weightKg: "80", diagnosis: "Hipotiroidismo" }),
    );
    const note = await prisma.clinicalNote.findFirstOrThrow();

    await run(() =>
      pacientes.updateClinicalNoteAction(
        undefined,
        form({ noteId: note.id, patientId: patient.id, date: "2026-12-01", weightKg: "78", diagnosis: "Hipotiroidismo" }),
      ),
    );
    const revisions = await prisma.clinicalNoteRevision.findMany({ where: { noteId: note.id } });
    assert.equal(revisions.length, 1);
    assert.equal((revisions[0].snapshot as { weightKg: number }).weightKg, 80);
    assert.equal((await prisma.clinicalNote.findUniqueOrThrow({ where: { id: note.id } })).weightKg, 78);

    await pacientes.deleteClinicalNoteAction(form({ id: note.id, patientId: patient.id }));
    assert.ok((await prisma.clinicalNote.findUniqueOrThrow({ where: { id: note.id } })).deletedAt);
    await pacientes.restoreClinicalNoteAction(form({ id: note.id, patientId: patient.id }));
    assert.equal((await prisma.clinicalNote.findUniqueOrThrow({ where: { id: note.id } })).deletedAt, null);
  });

  it("una nota no se puede editar desde la ficha de otro paciente", async () => {
    const { patient } = await patientWithAppointment();
    const other = await prisma.user.create({ data: { name: "Otro", dni: "40111222", phone: "1", role: "PACIENTE" } });
    // The real form always sends weightKg (empty when not filled in).
    await pacientes.addClinicalNoteAction(
      undefined,
      form({ patientId: patient.id, date: "2026-12-01", weightKg: "", notes: "real" }),
    );
    const note = await prisma.clinicalNote.findFirstOrThrow();

    const { state } = await run(() =>
      pacientes.updateClinicalNoteAction(
        undefined,
        form({ noteId: note.id, patientId: other.id, date: "2026-12-01", weightKg: "", notes: "pisada" }),
      ),
    );
    assert.match(state?.message ?? "", /No se encontró el registro/);
    assert.equal((await prisma.clinicalNote.findUniqueOrThrow({ where: { id: note.id } })).notes, "real");
  });
});

describe("recuperar contraseña", () => {
  it("solo manda el mail al administrador, y la respuesta es igual para todos", async () => {
    await prisma.user.create({ data: { name: "Admin", dni: "-", phone: "-", email: "admin@consultorio.com", role: "ADMIN" } });
    await prisma.user.create({ data: { name: "Ana", dni: "30123456", phone: "1", email: "ana@mail.com", role: "PACIENTE" } });

    const forAdmin = await requestPasswordResetAction(undefined, form({ email: "Admin@Consultorio.com" }));
    const forPatient = await requestPasswordResetAction(undefined, form({ email: "ana@mail.com" }));
    const forNobody = await requestPasswordResetAction(undefined, form({ email: "nadie@mail.com" }));

    assert.deepEqual(forAdmin, { sent: true });
    assert.deepEqual(forPatient, forAdmin);
    assert.deepEqual(forNobody, forAdmin);
    assert.deepEqual(sim.emails.map((e) => e.to), ["admin@consultorio.com"]);
    assert.equal(await prisma.passwordResetToken.count(), 1);
  });

  it("muchos pedidos para el mismo email no llenan su casilla", async () => {
    await prisma.user.create({ data: { name: "Admin", dni: "-", phone: "-", email: "admin@consultorio.com", role: "ADMIN" } });
    for (let i = 0; i < 6; i++) {
      sim.ip = `10.9.9.${i}`;
      await requestPasswordResetAction(undefined, form({ email: "admin@consultorio.com" }));
    }
    assert.equal(sim.emails.length, 3);
  });
});

describe("agenda", () => {
  it("un turno fuera de la grilla (porque cambiaron los horarios) igual se ve en la agenda", async () => {
    const { date } = await patientWithAppointment({ startTime: "14:07" });
    const agenda = await getDayAgenda(date);
    assert.ok(agenda.entries.some((e) => e.kind === "booked" && e.startTime === "14:07"));
  });

  it("los días sin franja configurada se informan", async () => {
    await openThursdayAfternoon();
    const agenda = await getDayAgenda(futureWeekday(1));
    assert.equal(agenda.hasWorkingHours, false);
  });
});
