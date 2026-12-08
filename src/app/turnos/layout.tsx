import Link from "next/link";

export const metadata = { robots: { index: false, follow: false } };

// Public: patients book without an account, identified by their DNI.
export default function TurnosLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-zinc-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
          <Link href="/" className="font-semibold text-zinc-900">
            Consultorio de Endocrinología
          </Link>
          <Link href="/turnos" className="text-sm text-zinc-600 hover:text-zinc-900">
            Sacar turno
          </Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
