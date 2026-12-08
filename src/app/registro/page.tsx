import { redirect } from "next/navigation";

// Patients book without an account now. Kept as a redirect so old links still work.
export default function RegistroPage() {
  redirect("/turnos");
}
