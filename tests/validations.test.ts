import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AdminCreatePatientSchema,
  BlockedDateSchema,
  ForgotPasswordSchema,
  LoginSchema,
  PublicBookAppointmentSchema,
  RegisterSchema,
  ResetPasswordSchema,
  WorkingHoursSchema,
} from "../src/lib/validations";

const validRegister = {
  name: "María Pérez",
  email: "maria@gmail.com",
  phone: "3811234567",
  dni: "30123456",
  password: "clave1234",
  privacyAccepted: "on",
};

const validBooking = {
  date: "2026-11-22",
  startTime: "09:00",
  name: "Ana Gómez",
  dni: "30.123.456",
  phone: "3865734258",
  email: "",
  privacyAccepted: "on",
};

describe("reserva sin cuenta", () => {
  it("el email es opcional y se guarda en minúsculas", () => {
    assert.equal(PublicBookAppointmentSchema.parse(validBooking).email, undefined);
    assert.equal(PublicBookAppointmentSchema.parse({ ...validBooking, email: " Ana@Gmail.com " }).email, "ana@gmail.com");
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, email: "mal" }).success, false);
  });

  it("el DNI se guarda solo con números", () => {
    assert.equal(PublicBookAppointmentSchema.parse(validBooking).dni, "30123456");
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, dni: "abc" }).success, false);
  });

  it("pide nombre, celular y aceptar la política de privacidad", () => {
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, name: "" }).success, false);
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, phone: "12" }).success, false);
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, privacyAccepted: undefined }).success, false);
  });
});

describe("emails", () => {
  it("se pasan a minúsculas y se recortan en registro, login y recuperación", () => {
    const register = RegisterSchema.parse({ ...validRegister, email: "  Maria.Perez@Gmail.COM " });
    assert.equal(register.email, "maria.perez@gmail.com");
    assert.equal(LoginSchema.parse({ email: "Maria@Gmail.com", password: "x" }).email, "maria@gmail.com");
    assert.equal(ForgotPasswordSchema.parse({ email: " MARIA@gmail.com" }).email, "maria@gmail.com");
  });

  it("rechazan un email inválido", () => {
    assert.equal(RegisterSchema.safeParse({ ...validRegister, email: "no-es-email" }).success, false);
    assert.equal(LoginSchema.safeParse({ email: "", password: "x" }).success, false);
  });

  it("el alta de paciente permite email vacío y normaliza el que viene", () => {
    const base = { name: "Ana Gil", dni: "123456", phone: "381123" };
    assert.equal(AdminCreatePatientSchema.parse({ ...base, email: "" }).email, undefined);
    assert.equal(AdminCreatePatientSchema.parse({ ...base, email: "Ana@X.com" }).email, "ana@x.com");
    assert.equal(AdminCreatePatientSchema.safeParse({ ...base, email: "mal" }).success, false);
  });
});

describe("registro", () => {
  it("acepta datos válidos y limpia puntos del DNI", () => {
    assert.equal(RegisterSchema.parse({ ...validRegister, dni: "30.123.456" }).dni, "30123456");
  });

  it("rechaza DNI con letras o de largo inválido", () => {
    assert.equal(RegisterSchema.safeParse({ ...validRegister, dni: "12" }).success, false);
    assert.equal(RegisterSchema.safeParse({ ...validRegister, dni: "ABC12345" }).success, false);
  });

  it("exige contraseña de 8+ caracteres con letra y número", () => {
    for (const password of ["corta1", "sololetras", "12345678"]) {
      assert.equal(RegisterSchema.safeParse({ ...validRegister, password }).success, false, password);
    }
  });

  it("exige aceptar la política de privacidad", () => {
    const withoutConsent: Record<string, string> = { ...validRegister };
    delete withoutConsent.privacyAccepted;
    assert.equal(RegisterSchema.safeParse(withoutConsent).success, false);
  });
});

describe("restablecer contraseña", () => {
  it("las contraseñas tienen que coincidir", () => {
    assert.equal(ResetPasswordSchema.safeParse({ token: "t", password: "clave1234", confirmPassword: "clave9999" }).success, false);
    assert.equal(ResetPasswordSchema.safeParse({ token: "t", password: "clave1234", confirmPassword: "clave1234" }).success, true);
  });
});

describe("turnos y horarios", () => {
  it("rechaza fechas que no existen", () => {
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, date: "2026-02-30" }).success, false);
    assert.equal(PublicBookAppointmentSchema.safeParse({ ...validBooking, startTime: "25:00" }).success, false);
    assert.equal(PublicBookAppointmentSchema.safeParse(validBooking).success, true);
  });

  it("el horario de inicio tiene que ser anterior al de fin", () => {
    const base = { dayOfWeek: 1, slotDurationMinutes: 30 };
    assert.equal(WorkingHoursSchema.safeParse({ ...base, startTime: "13:00", endTime: "09:00" }).success, false);
    assert.equal(WorkingHoursSchema.safeParse({ ...base, startTime: "09:00", endTime: "13:00" }).success, true);
  });

  it("un bloqueo parcial necesita inicio y fin; el de día completo no", () => {
    assert.equal(BlockedDateSchema.safeParse({ date: "2026-12-01", fullDay: false, startTime: "", endTime: "" }).success, false);
    assert.equal(BlockedDateSchema.safeParse({ date: "2026-12-01", fullDay: true, startTime: "", endTime: "" }).success, true);
    assert.equal(BlockedDateSchema.safeParse({ date: "2026-12-01", fullDay: false, startTime: "10:00", endTime: "12:00" }).success, true);
  });
});
