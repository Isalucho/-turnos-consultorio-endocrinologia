// Real email test (like Utopía's PrintTest for the ticket printers): sends one email of each kind through Resend
// with the real templates, so they can be checked in an actual inbox.
// Usage: node tests/db/run-email.mjs <address>   (uses RESEND_API_KEY and EMAIL_FROM from .env)
// The links point to made-up tokens: opening them only shows "El link no es válido".
import "dotenv/config";

const to = process.argv[2];
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error("Uso: node tests/db/run-email.mjs <email>");
  process.exit(1);
}
if (!process.env.RESEND_API_KEY) {
  console.error("Falta RESEND_API_KEY en .env");
  process.exit(1);
}

process.env.CLINIC_PHONE ??= "3865734258, 3865862170";
const site = "https://dragracieladip.com.ar";
const fakeToken = "0".repeat(64);

const email = await import("../../src/lib/email");
const { sendAppointmentConfirmedEmail, sendAppointmentCancelledEmail, sendPasswordResetEmail } =
  (email as { default?: typeof email }).default ?? email;

const base = { to, patientName: "Paciente de Prueba", dateLabel: "Jueves 1 de abril de 2027", startTime: "18:45" };

console.log(`Enviando 4 mails de prueba a ${to}...`);
await sendAppointmentConfirmedEmail({ ...base, endTime: "19:00", cancelUrl: `${site}/turnos/cancelar/${fakeToken}` });
console.log("1/4 Turno confirmado (con botón Cancelar)");
await sendAppointmentConfirmedEmail({ ...base, endTime: "19:00" });
console.log("2/4 Turno confirmado (dado por la secretaria sin link: muestra los teléfonos)");
await sendAppointmentCancelledEmail(base);
console.log("3/4 Turno cancelado");
await sendPasswordResetEmail({ to, patientName: "Administración", resetUrl: `${site}/restablecer-contrasena?token=${fakeToken}` });
console.log("4/4 Restablecer contraseña");
