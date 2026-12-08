"use client";

import type { AppointmentStatus } from "@prisma/client";
import Link from "next/link";
import { useActionState } from "react";

import { cancelByTokenAction, type CancelState } from "../../actions";
import { Button, buttonVariants } from "@/components/ui/button";

const initialState: CancelState = undefined;

type Props = { token: string; status: AppointmentStatus; canCancel: boolean };

// The page always renders this component (whatever the status) so that, when the action revalidates the page and
// the status comes back as CANCELLED, React keeps this component's state and the success message stays on screen.
export function CancelForm({ token, status, canCancel }: Props) {
  const [state, formAction, pending] = useActionState(cancelByTokenAction, initialState);

  if (state?.cancelled) {
    return (
      <div className="flex flex-col gap-4">
        <p>Listo, el turno quedó cancelado. ¡Gracias por avisar!</p>
        <Link href="/turnos" className={buttonVariants({ variant: "outline", className: "self-start" })}>
          Sacar otro turno
        </Link>
      </div>
    );
  }

  if (status === "CANCELLED") return <p>Este turno ya está cancelado.</p>;
  if (!canCancel) return <p>Este turno ya no se puede cancelar desde acá.</p>;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <p>¿Seguro que querés cancelar este turno? El horario va a quedar libre para otra persona.</p>
      {state?.message && <p className="text-red-600">{state.message}</p>}
      <Button type="submit" variant="destructive" disabled={pending} className="self-start">
        {pending ? "Cancelando..." : "Sí, cancelar turno"}
      </Button>
    </form>
  );
}
