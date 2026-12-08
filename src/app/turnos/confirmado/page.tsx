import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clinic } from "@/lib/clinic";
import { formatDateLong, parseDateOnly } from "@/lib/dates";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export default async function TurnoConfirmadoPage(props: PageProps<"/turnos/confirmado">) {
  const searchParams = await props.searchParams;
  const fecha = typeof searchParams.fecha === "string" && ISO_DATE_RE.test(searchParams.fecha) ? searchParams.fecha : null;
  const hora = typeof searchParams.hora === "string" && TIME_RE.test(searchParams.hora) ? searchParams.hora : null;
  const emailSent = searchParams.email === "1";

  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardHeader>
        <CardTitle>¡Turno confirmado!</CardTitle>
        <CardDescription>
          {fecha && hora ? `Te esperamos el ${formatDateLong(parseDateOnly(fecha))} a las ${hora} hs.` : "Tu turno quedó registrado."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm text-zinc-700">
        {emailSent ? (
          <p>Te mandamos un email con los detalles y un link por si necesitás cancelarlo.</p>
        ) : (
          <p>
            Anotá el día y el horario. Si necesitás cancelarlo o cambiarlo, comunicate con el consultorio
            {clinic.phones.length > 0 && (
              <>
                {" al "}
                {clinic.phones.map((phone, i) => (
                  <span key={phone}>
                    {i > 0 && " / "}
                    <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="font-medium underline">
                      {phone}
                    </a>
                  </span>
                ))}
              </>
            )}
            .
          </p>
        )}
        <Link href="/" className={buttonVariants({ variant: "outline", className: "self-start" })}>
          Volver al inicio
        </Link>
      </CardContent>
    </Card>
  );
}
