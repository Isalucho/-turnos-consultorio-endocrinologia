import { redirect } from "next/navigation";

// Patients no longer have accounts (they cancel from the email link or by phone).
// Kept as a redirect so old links and bookmarks still work.
export default function MisTurnosPage() {
  redirect("/turnos");
}
