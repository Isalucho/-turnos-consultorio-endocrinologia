import type { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { prisma } from "@/lib/prisma";
import { clearHits, getRequestIp, isLimited, loginKeys, loginRules, recordHit } from "@/lib/rate-limit";

export const { handlers, signIn, signOut, auth } = NextAuth({
  // 12 horas en vez de los 30 días por defecto: la sesión es un JWT que no se puede revocar desde el servidor
  // (ni al cambiar la contraseña), y la cuenta admin ve historias clínicas. Una sesión corta limita el daño.
  session: { strategy: "jwt", maxAge: 60 * 60 * 12 },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Contraseña", type: "password" },
      },
      authorize: async (credentials, request) => {
        // Se normaliza acá también porque este endpoint se puede llamar sin pasar por loginAction.
        const email = (credentials?.email as string | undefined)?.trim().toLowerCase();
        const password = credentials?.password as string | undefined;
        if (!email || !password) return null;

        const ip = getRequestIp(request);
        const keys = loginKeys(email, ip);
        if (await isLimited(loginRules(email, ip))) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        const isValid = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
        // Only the admin logs in: patients book without an account, so an old patient password no longer opens anything.
        if (!user || !isValid || user.role !== "ADMIN") {
          await recordHit([keys.byEmail, keys.byIp]);
          return null;
        }

        await clearHits(keys.byEmail);

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.role = user.role;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
      }
      return session;
    },
  },
});
