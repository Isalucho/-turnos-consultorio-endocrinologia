// Business rules that don't need the database (like Utopía's CatalogoTests / VentaTests).
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { currentMinutesOfDay, formatDateISO, todayDateOnly } from "../src/lib/dates";
import { OBRA_SOCIAL_OTRA, OBRAS_SOCIALES } from "../src/lib/obras-sociales";
import {
  BlockedDateSchema,
  CancelTokenSchema,
  ClinicalNoteSchema,
  PublicBookAppointmentSchema,
} from "../src/lib/validations";

const validBooking = {
  date: "2027-04-01",
  startTime: "18:45",
  name: "Ana Gómez",
  dni: "30123456",
  phone: "3865734258",
  email: "",
  privacyAccepted: "on",
};

const parse = (overrides: Record<string, unknown>) =>
  PublicBookAppointmentSchema.safeParse({ ...validBooking, ...overrides });

describe("zona horaria del consultorio", () => {
  afterEach(() => mock.timers.reset());

  it("a las 23:30 de Argentina sigue siendo el mismo día aunque en UTC ya sea mañana", () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-08T02:30:00Z") });
    assert.equal(formatDateISO(todayDateOnly()), "2026-12-07");
    assert.equal(currentMinutesOfDay(), 23 * 60 + 30);
  });

  it("a las 00:10 de Argentina ya es el día siguiente", () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-08T03:10:00Z") });
    assert.equal(formatDateISO(todayDateOnly()), "2026-12-08");
    assert.equal(currentMinutesOfDay(), 10);
  });

  it("el 31 de diciembre a la noche no salta de año antes de tiempo", () => {
    mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T02:59:00Z") });
    assert.equal(formatDateISO(todayDateOnly()), "2026-12-31");
  });
});

describe("reserva sin cuenta: datos del paciente", () => {
  it("el DNI acepta puntos y espacios y se guarda solo con números", () => {
    assert.equal(PublicBookAppointmentSchema.parse({ ...validBooking, dni: " 30.123.456 " }).dni, "30123456");
    assert.equal(PublicBookAppointmentSchema.parse({ ...validBooking, dni: "30 123 456" }).dni, "30123456");
  });

  it("rechaza DNIs demasiado cortos, largos o con letras", () => {
    for (const dni of ["12345", "1234567890", "30A23456", "-30123456", ""]) {
      assert.equal(parse({ dni }).success, false, `debería rechazar "${dni}"`);
    }
  });

  it("el nombre se recorta y no puede ser solo espacios ni larguísimo", () => {
    assert.equal(PublicBookAppointmentSchema.parse({ ...validBooking, name: "  Ana Gómez  " }).name, "Ana Gómez");
    assert.equal(parse({ name: "   " }).success, false);
    assert.equal(parse({ name: "x".repeat(121) }).success, false);
  });

  it("el motivo tiene un máximo de 300 caracteres y es opcional", () => {
    assert.equal(parse({ reason: "x".repeat(300) }).success, true);
    assert.equal(parse({ reason: "x".repeat(301) }).success, false);
    assert.equal(PublicBookAppointmentSchema.parse(validBooking).reason, undefined);
  });

  it("solo una casilla de privacidad marcada vale como aceptación", () => {
    for (const privacyAccepted of [undefined, "", "off", "true", "ON"]) {
      assert.equal(parse({ privacyAccepted }).success, false, `debería rechazar ${String(privacyAccepted)}`);
    }
  });

  it("un email vacío o con espacios queda como sin email", () => {
    assert.equal(PublicBookAppointmentSchema.parse({ ...validBooking, email: "   " }).email, undefined);
  });

  it("rechaza fechas y horarios con formato inválido aunque parezcan reales", () => {
    for (const date of ["01/04/2027", "2027-4-1", "2027-04-31", "2027-13-01", "mañana"]) {
      assert.equal(parse({ date }).success, false, `fecha "${date}"`);
    }
    for (const startTime of ["9:00", "24:00", "18:60", "18.45", ""]) {
      assert.equal(parse({ startTime }).success, false, `horario "${startTime}"`);
    }
  });
});

describe("link de cancelación", () => {
  it("solo acepta tokens de 64 caracteres hexadecimales en minúscula", () => {
    assert.equal(CancelTokenSchema.safeParse("a".repeat(64)).success, true);
    for (const token of ["a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), "../".repeat(21) + "a", ""]) {
      assert.equal(CancelTokenSchema.safeParse(token).success, false, `token "${token.slice(0, 10)}..."`);
    }
  });
});

describe("bloqueos de agenda", () => {
  it("un bloqueo parcial necesita inicio y fin, y el inicio antes que el fin", () => {
    const base = { date: "2027-04-01", fullDay: false, reason: "" };
    assert.equal(BlockedDateSchema.safeParse({ ...base, startTime: "", endTime: "" }).success, false);
    assert.equal(BlockedDateSchema.safeParse({ ...base, startTime: "16:00", endTime: "15:00" }).success, false);
    assert.equal(BlockedDateSchema.safeParse({ ...base, startTime: "15:00", endTime: "16:00" }).success, true);
  });

  it("un bloqueo de día completo no necesita horarios", () => {
    assert.equal(BlockedDateSchema.safeParse({ date: "2027-04-01", fullDay: true, startTime: "", endTime: "" }).success, true);
  });
});

describe("historia clínica", () => {
  it("el peso tiene que ser positivo y razonable, y vacío es válido", () => {
    const base = { date: "2027-04-01" };
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, weightKg: "72.5" }).success, true);
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, weightKg: "" }).data?.weightKg, undefined);
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, weightKg: "0" }).success, false);
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, weightKg: "501" }).success, false);
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, weightKg: "abc" }).success, false);
  });

  it("los textos largos tienen un tope", () => {
    const base = { date: "2027-04-01" };
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, diagnosis: "x".repeat(2001) }).success, false);
    assert.equal(ClinicalNoteSchema.safeParse({ ...base, notes: "x".repeat(5001) }).success, false);
  });
});

describe("obras sociales", () => {
  it("Subsidio de Salud está y IOMA ya no", () => {
    assert.ok((OBRAS_SOCIALES as readonly string[]).includes("Subsidio de Salud"));
    assert.ok(!(OBRAS_SOCIALES as readonly string[]).includes("IOMA"));
  });

  it("no hay opciones repetidas y 'Otra' se ofrece aparte", () => {
    assert.equal(new Set(OBRAS_SOCIALES).size, OBRAS_SOCIALES.length);
    assert.ok(!(OBRAS_SOCIALES as readonly string[]).includes(OBRA_SOCIAL_OTRA));
  });
});

describe("datos públicos del consultorio", () => {
  it("los teléfonos se separan por coma, se recortan y se ignoran los vacíos", async () => {
    process.env.CLINIC_PHONE = " 3865734258 ,3865862170,, ";
    process.env.SITE_URL = "https://dragracieladip.com.ar///";
    const { clinic, getSiteUrl } = await import(`../src/lib/clinic.ts?phones=${Date.now()}`);
    assert.deepEqual(clinic.phones, ["3865734258", "3865862170"]);
    assert.equal(getSiteUrl(), "https://dragracieladip.com.ar");
  });
});
