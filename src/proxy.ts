import { NextResponse } from "next/server";

import { auth } from "@/auth";

export default auth((req) => {
  const { nextUrl } = req;
  const session = req.auth;
  const isLoggedIn = !!session?.user;
  const role = session?.user?.role;

  // /turnos is public now (booking without an account): only /admin needs a session.
  if (nextUrl.pathname.startsWith("/admin") && (!isLoggedIn || role !== "ADMIN")) {
    return NextResponse.redirect(new URL("/login", nextUrl));
  }

  // /login no redirige automáticamente a un usuario ya logueado: muestra un aviso con opción de cerrar sesión
  // (ver src/app/login/page.tsx).
});

export const config = {
  matcher: ["/admin/:path*", "/login"],
};
