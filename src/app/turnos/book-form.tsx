"use client";

import Link from "next/link";
import { useActionState } from "react";

import { bookAppointmentAction, type BookState } from "./actions";
import { ObraSocialField } from "@/components/obra-social-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { TimeSlot } from "@/lib/availability";

const initialState: BookState = undefined;

type Props = {
  date: string;
  slots: TimeSlot[];
};

function FieldError({ errors }: { errors?: string[] }) {
  return errors?.[0] ? <p className="text-sm text-red-600">{errors[0]}</p> : null;
}

export function BookForm({ date, slots }: Props) {
  const [state, formAction, pending] = useActionState(bookAppointmentAction, initialState);
  const v = state?.values ?? {};

  if (slots.length === 0) {
    return <p className="text-sm text-zinc-500">No hay horarios disponibles ese día. Probá con otra fecha.</p>;
  }

  return (
    // The key remounts the form after each failed attempt so the defaultValues below are applied again.
    <form key={state?.attempt ?? 0} action={formAction} className="flex flex-col gap-5">
      <input type="hidden" name="date" value={date} />

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {slots.map((slot) => (
          <label key={slot.startTime} className="cursor-pointer">
            <input
              type="radio"
              name="startTime"
              value={slot.startTime}
              defaultChecked={v.startTime === slot.startTime}
              required
              className="peer sr-only"
            />
            <span className="flex items-center justify-center rounded-md border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-700 peer-checked:border-emerald-600 peer-checked:bg-emerald-50 peer-checked:font-medium peer-checked:text-emerald-700 hover:border-zinc-300">
              {slot.startTime}
            </span>
          </label>
        ))}
      </div>

      <div className="flex flex-col gap-4 border-t pt-5">
        <h2 className="font-medium text-zinc-900">Tus datos</h2>

        <div className="flex flex-col gap-2">
          <Label htmlFor="name">Nombre y apellido</Label>
          <Input id="name" name="name" autoComplete="name" defaultValue={v.name} required />
          <FieldError errors={state?.errors?.name} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="dni">DNI</Label>
            <Input id="dni" name="dni" inputMode="numeric" placeholder="Solo números" defaultValue={v.dni} required />
            <FieldError errors={state?.errors?.dni} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="phone">Celular</Label>
            <Input id="phone" name="phone" type="tel" autoComplete="tel" placeholder="3865 123456" defaultValue={v.phone} required />
            <FieldError errors={state?.errors?.phone} />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="email">Email (opcional)</Label>
          <Input id="email" name="email" type="email" autoComplete="email" defaultValue={v.email} />
          <p className="text-xs text-zinc-500">Si lo completás, te mandamos la confirmación y un link para cancelar.</p>
          <FieldError errors={state?.errors?.email} />
        </div>

        <ObraSocialField defaultValue={v.obraSocial} />

        <div className="flex flex-col gap-2">
          <Label htmlFor="reason">Motivo de la consulta (opcional)</Label>
          <Textarea id="reason" name="reason" maxLength={300} defaultValue={v.reason} />
        </div>

        <div className="flex flex-col gap-2">
          <label className="flex items-start gap-2 text-sm text-zinc-700">
            <input
              type="checkbox"
              name="privacyAccepted"
              defaultChecked={v.privacyAccepted === "on"}
              required
              className="mt-0.5 size-4 shrink-0"
            />
            <span>
              Leí y acepto la{" "}
              <Link href="/privacidad" target="_blank" className="font-medium text-emerald-700 hover:underline">
                política de privacidad
              </Link>
              , incluyendo el tratamiento de mis datos de salud para la atención médica.
            </span>
          </label>
          <FieldError errors={state?.errors?.privacyAccepted} />
        </div>
      </div>

      {state?.message && <p className="text-sm text-red-600">{state.message}</p>}

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Confirmando..." : "Confirmar turno"}
      </Button>
    </form>
  );
}
