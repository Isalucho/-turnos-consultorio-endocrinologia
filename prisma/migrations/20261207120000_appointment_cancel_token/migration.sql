-- Link para cancelar un turno sin cuenta: se guarda solo el hash del token.
ALTER TABLE "Appointment" ADD COLUMN "cancelTokenHash" TEXT;

CREATE UNIQUE INDEX "Appointment_cancelTokenHash_key" ON "Appointment"("cancelTokenHash");
