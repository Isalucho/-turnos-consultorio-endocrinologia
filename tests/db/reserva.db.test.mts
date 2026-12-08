import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, beforeEach, describe, it } from "node:test";

import { dates, form, futureWeekday, openThursdayAfternoon, prisma, resetDatabase, run, sim } from "./harness.mjs";

const { bookAppointmentAction, cancelByTokenAction } = await import("../../src/app/turnos/actions");
const { getAvailableSlots } = await import("../../src/lib/availability");

function booking(date: Date, overrides: Record<string, string | undefined> = {}) {
  return form({
    date: dates.formatDateISO(date),
    startTime: "14:00",
    name: "Ana Gómez",
    dni: "30123456",
    phone: "3865111111",
    email: "",
    obraSocial: "Subsidio de Salud",
    privacyAccepted: "on",
    ...overrides,
  });
}

const book = (data: FormData) => run(() => bookAppointmentAction(undefined, data));

/** Takes the raw cancel token out of the confirmation email, like a patient clicking the link. */
function tokenFromLastEmail() {
  const email = sim.emails.findLast((e) => e.kind === "confirmed");
  const match = String(email?.cancelUrl ?? "").match(/\/turnos\/cancelar\/([a-f0-9]{64})$/);
  assert.ok(match, "el mail de confirmación tiene que traer el link para cancelar");
  return match[1];
}

beforeEach(resetDatabase);
after(() => prisma.$disconnect());

describe("reserva sin cuenta", () => {
  it("un DNI nuevo crea al paciente, reserva el horario y lo saca de los disponibles", async () => {
    const date = await openThursdayAfternoon();
    const { redirectTo } = await book(booking(date));

    assert.match(redirectTo ?? "", /^\/turnos\/confirmado\?fecha=\d{4}-\d{2}-\d{2}&hora=14%3A00$/);
    const patient = await prisma.user.findFirstOrThrow({ where: { dni: "30123456" } });
    assert.equal(patient.role, "PACIENTE");
    assert.equal(patient.email, null);
    assert.equal(patient.passwordHash, null);
    assert.equal(patient.obraSocial, "Subsidio de Salud");
    assert.ok(patient.privacyAcceptedAt);

    const appointment = await prisma.appointment.findFirstOrThrow({ where: { patientId: patient.id } });
    assert.equal(appointment.status, "CONFIRMED");
    assert.equal(appointment.consultType, "PRIMERA");
    assert.equal(appointment.endTime, "14:15");
    assert.ok(appointment.cancelTokenHash, "guarda el hash del link para cancelar");

    const free = (await getAvailableSlots(date)).map((s) => s.startTime);
    assert.deepEqual(free, ["14:15", "14:30", "14:45"]);
    assert.equal(sim.emails.length, 0, "sin email no se manda nada");
  });

  it("con email manda la confirmación con un link que funciona, y en la base solo queda el hash", async () => {
    const date = await openThursdayAfternoon();
    const { redirectTo } = await book(booking(date, { email: " Ana@Gmail.COM " }));
    assert.match(redirectTo ?? "", /&email=1$/);

    const email = sim.emails[0];
    assert.equal(email.kind, "confirmed");
    assert.equal(email.to, "ana@gmail.com");
    const token = tokenFromLastEmail();

    const appointment = await prisma.appointment.findFirstOrThrow();
    assert.notEqual(appointment.cancelTokenHash, token, "el token en claro no se guarda");
    assert.equal(appointment.cancelTokenHash, createHash("sha256").update(token).digest("hex"));
  });

  it("un DNI que ya existe usa ese paciente y no le pisa los datos", async () => {
    const date = await openThursdayAfternoon();
    const original = await prisma.user.create({
      data: { name: "Ana Gómez", dni: "30123456", phone: "3865111111", email: "ana@real.com", role: "PACIENTE" },
    });

    await book(booking(date, { name: "Otra Persona", phone: "1100000000", email: "intruso@mail.com" }));

    const after = await prisma.user.findUniqueOrThrow({ where: { id: original.id } });
    assert.equal(after.name, "Ana Gómez");
    assert.equal(after.phone, "3865111111");
    assert.equal(after.email, "ana@real.com");
    assert.equal(await prisma.user.count(), 1);
    assert.equal(await prisma.appointment.count({ where: { patientId: original.id } }), 1);
  });

  it("el DNI se reconoce aunque lo escriban con puntos", async () => {
    const date = await openThursdayAfternoon();
    await book(booking(date, { dni: "30123456" }));
    await book(booking(date, { dni: "30.123.456", startTime: "14:15" }));
    assert.equal(await prisma.user.count(), 1);
    assert.equal(await prisma.appointment.count(), 2);
  });

  it("la segunda consulta del mismo paciente queda como control", async () => {
    const date = await openThursdayAfternoon();
    await book(booking(date));
    await book(booking(date, { startTime: "14:15" }));
    const types = (await prisma.appointment.findMany({ orderBy: { startTime: "asc" } })).map((a) => a.consultType);
    assert.deepEqual(types, ["PRIMERA", "CONTROL"]);
  });

  it("un mismo DNI no puede tener más de 2 turnos pendientes", async () => {
    const date = await openThursdayAfternoon();
    await book(booking(date, { startTime: "14:00" }));
    await book(booking(date, { startTime: "14:15" }));
    const { state } = await book(booking(date, { startTime: "14:30" }));

    assert.match(state?.message ?? "", /Ya hay 2 turnos pendientes con este DNI/);
    assert.equal(await prisma.appointment.count(), 2);
  });

  it("un horario ocupado no se puede volver a reservar", async () => {
    const date = await openThursdayAfternoon();
    await book(booking(date));
    const { state } = await book(booking(date, { dni: "40111222", name: "Beto Paz" }));
    assert.match(state?.message ?? "", /ya no está disponible/);
    assert.equal(await prisma.appointment.count(), 1);
  });

  it("dos personas que confirman el mismo horario a la vez: entra una sola", async () => {
    const date = await openThursdayAfternoon();
    const results = await Promise.all(
      ["40000001", "40000002", "40000003", "40000004"].map((dni, i) =>
        book(booking(date, { dni, name: `Paciente ${i}` })),
      ),
    );
    const ok = results.filter((r) => r.redirectTo).length;
    assert.equal(ok, 1, "solo una reserva puede ganar el horario");
    assert.equal(await prisma.appointment.count({ where: { status: "CONFIRMED" } }), 1);
    for (const r of results.filter((r) => !r.redirectTo)) assert.ok(r.state?.message, "los demás reciben un mensaje");
  });

  it("no se puede reservar un día sin atención, un día bloqueado ni más allá de 120 días", async () => {
    await openThursdayAfternoon();
    const friday = futureWeekday(5);
    assert.match((await book(booking(friday))).state?.message ?? "", /ya no está disponible/);

    const blocked = futureWeekday(4, 14);
    await prisma.blockedDate.create({ data: { date: blocked, reason: "Congreso" } });
    assert.match((await book(booking(blocked))).state?.message ?? "", /ya no está disponible/);

    const partial = futureWeekday(4, 21);
    await prisma.blockedDate.create({ data: { date: partial, startTime: "14:10", endTime: "14:20" } });
    const freePartial = (await getAvailableSlots(partial)).map((s) => s.startTime);
    assert.deepEqual(freePartial, ["14:30", "14:45"], "un bloqueo parcial saca los horarios que toca");

    const tooFar = futureWeekday(4, 125);
    assert.match((await book(booking(tooFar))).state?.message ?? "", /120 días/);
    assert.equal(await prisma.appointment.count(), 0);
  });

  it("un día pasado no ofrece horarios", async () => {
    await openThursdayAfternoon();
    const past = dates.addDays(futureWeekday(4), -14);
    assert.deepEqual(await getAvailableSlots(past), []);
  });

  it("si faltan datos devuelve los errores y lo que escribió el paciente", async () => {
    const date = await openThursdayAfternoon();
    const { state } = await book(booking(date, { dni: "abc", privacyAccepted: undefined }));
    assert.ok(state?.errors?.dni);
    assert.ok(state?.errors?.privacyAccepted);
    assert.equal(state?.values?.name, "Ana Gómez");
    assert.equal(state?.values?.dni, "abc");
    assert.equal(state?.values?.startTime, "14:00");
    assert.equal(await prisma.user.count(), 0);
  });

  it("si el email ya es de otro paciente, se reserva igual sin pisar ese email", async () => {
    const date = await openThursdayAfternoon();
    await prisma.user.create({
      data: { name: "Dueña del mail", dni: "20111222", phone: "1", email: "compartido@mail.com", role: "PACIENTE" },
    });
    const { redirectTo } = await book(booking(date, { email: "compartido@mail.com" }));
    assert.ok(redirectTo);
    const nuevo = await prisma.user.findFirstOrThrow({ where: { dni: "30123456" } });
    assert.equal(nuevo.email, null);
  });

  it("muchas reservas desde la misma conexión se frenan", async () => {
    await prisma.workingHours.create({
      data: { dayOfWeek: 4, startTime: "08:00", endTime: "20:00", slotDurationMinutes: 15 },
    });
    const date = futureWeekday(4);
    const messages: (string | undefined)[] = [];
    for (let i = 0; i < 11; i++) {
      const hour = `${String(8 + Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`;
      const result = await book(booking(date, { dni: `5000000${i}`, startTime: hour }));
      messages.push(result.state?.message);
    }
    assert.equal(await prisma.appointment.count(), 10);
    assert.match(messages[10] ?? "", /Demasiados turnos pedidos desde esta conexión/);
  });
});

describe("reservas simultáneas del mismo paciente", () => {
  it("el mismo DNI pidiendo 3 horarios en el mismo instante no supera el límite de 2", async () => {
    const date = await openThursdayAfternoon();
    await prisma.user.create({ data: { name: "Ana Gómez", dni: "30123456", phone: "1", role: "PACIENTE" } });
    await Promise.all(["14:00", "14:15", "14:30"].map((startTime) => book(booking(date, { startTime }))));
    assert.equal(await prisma.appointment.count({ where: { status: "CONFIRMED" } }), 2);
  });

  it("un DNI nuevo que reserva dos horarios en el mismo instante queda como un solo paciente y ambas reservas entran", async () => {
    const date = await openThursdayAfternoon();
    const results = await Promise.all(["14:00", "14:15"].map((startTime) => book(booking(date, { startTime }))));
    assert.equal(await prisma.user.count(), 1);
    assert.equal(
      results.filter((r) => r.redirectTo).length,
      2,
      `las dos deberían entrar; mensajes: ${results.map((r) => r.state?.message).join(" | ")}`,
    );
  });
});

describe("cancelar con el link", () => {
  it("cancela el turno, libera el horario y no se puede usar dos veces", async () => {
    const date = await openThursdayAfternoon();
    await book(booking(date, { email: "ana@gmail.com" }));
    const token = tokenFromLastEmail();

    const first = await cancelByTokenAction(undefined, form({ token }));
    assert.deepEqual(first, { cancelled: true });
    assert.equal((await prisma.appointment.findFirstOrThrow()).status, "CANCELLED");
    assert.ok((await getAvailableSlots(date)).some((s) => s.startTime === "14:00"));
    const cancelled = sim.emails.filter((e) => e.kind === "cancelled");
    assert.equal(cancelled.length, 1, "el paciente dejó su email al reservar, así que se le avisa la cancelación");
    assert.equal(cancelled[0].to, "ana@gmail.com");

    const second = await cancelByTokenAction(undefined, form({ token }));
    assert.match(second?.message ?? "", /ya no se puede cancelar/);
  });

  it("dos clics a la vez cancelan una sola vez", async () => {
    const date = await openThursdayAfternoon();
    await prisma.user.create({
      data: { name: "Ana Gómez", dni: "30123456", phone: "1", email: "ana@real.com", role: "PACIENTE" },
    });
    await book(booking(date, { email: "ana@real.com" }));
    const token = tokenFromLastEmail();
    sim.emails = [];

    await Promise.all([cancelByTokenAction(undefined, form({ token })), cancelByTokenAction(undefined, form({ token }))]);
    assert.equal(sim.emails.filter((e) => e.kind === "cancelled").length, 1, "un solo mail de cancelación");
  });

  it("un token inventado o mal formado no cancela nada", async () => {
    const date = await openThursdayAfternoon();
    await book(booking(date));
    for (const token of ["a".repeat(64), "no-es-un-token", ""]) {
      const result = await cancelByTokenAction(undefined, form({ token }));
      assert.ok(result?.message, `token "${token.slice(0, 8)}" debería dar un mensaje`);
    }
    assert.equal((await prisma.appointment.findFirstOrThrow()).status, "CONFIRMED");
  });

  it("un turno de un día que ya pasó no se cancela por el link", async () => {
    const patient = await prisma.user.create({ data: { name: "X", dni: "1234567", phone: "1", role: "PACIENTE" } });
    const token = "b".repeat(64);
    await prisma.appointment.create({
      data: {
        patientId: patient.id,
        date: dates.addDays(dates.todayDateOnly(), -3),
        startTime: "14:00",
        endTime: "14:15",
        cancelTokenHash: createHash("sha256").update(token).digest("hex"),
      },
    });
    const result = await cancelByTokenAction(undefined, form({ token }));
    assert.match(result?.message ?? "", /ya no se puede cancelar/);
    assert.equal((await prisma.appointment.findFirstOrThrow()).status, "CONFIRMED");
  });
});
