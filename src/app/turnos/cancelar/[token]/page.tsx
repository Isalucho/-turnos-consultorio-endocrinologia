import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { hashCancelToken } from "@/lib/cancel-token";
import { formatDateLong, todayDateOnly } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { CancelTokenSchema } from "@/lib/validations";

import { CancelForm } from "./cancel-form";

// The page only shows date and time, never the patient's data: anyone holding the link (e.g. a forwarded email)
// shouldn't learn who the patient is.
export default async function CancelarTurnoPage(props: PageProps<"/turnos/cancelar/[token]">) {
  const { token } = await props.params;
  const parsed = CancelTokenSchema.safeParse(token);

  const appointment = parsed.success
    ? await prisma.appointment.findUnique({
        where: { cancelTokenHash: hashCancelToken(parsed.data) },
        select: { date: true, startTime: true, status: true },
      })
    : null;

  const canCancel =
    appointment?.status === "CONFIRMED" && appointment.date.getTime() >= todayDateOnly().getTime();

  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardHeader>
        <CardTitle>Cancelar turno</CardTitle>
        {appointment && (
          <CardDescription>
            Turno del {formatDateLong(appointment.date)} a las {appointment.startTime} hs.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="text-sm text-zinc-700">
        {!appointment && <p>El link no es válido. Si necesitás cancelar un turno, llamá al consultorio.</p>}
        {appointment?.status === "CANCELLED" && <p>Este turno ya está cancelado.</p>}
        {appointment && appointment.status !== "CANCELLED" && !canCancel && (
          <p>Este turno ya no se puede cancelar desde acá.</p>
        )}
        {canCancel && <CancelForm token={token} />}
      </CardContent>
    </Card>
  );
}
