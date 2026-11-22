"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";

import { hashPasswordResetToken } from "@/lib/password-reset";
import { prisma } from "@/lib/prisma";
import { ResetPasswordSchema } from "@/lib/validations";

export type ResetPasswordState =
  | { errors?: Partial<Record<"password" | "confirmPassword", string[]>>; message?: string }
  | undefined;

export async function resetPasswordAction(
  _state: ResetPasswordState,
  formData: FormData,
): Promise<ResetPasswordState> {
  const validated = ResetPasswordSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!validated.success) {
    return { errors: validated.error.flatten().fieldErrors };
  }

  const { token, password } = validated.data;
  const tokenHash = hashPasswordResetToken(token);

  const resetToken = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!resetToken || resetToken.usedAt || resetToken.expiresAt < new Date()) {
    return { message: "Este link venció o ya fue usado. Pedí uno nuevo." };
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const done = await prisma.$transaction(async (tx) => {
    // Se "reclama" el token con una condición en el UPDATE: si dos pedidos llegan a la vez, solo uno lo consigue.
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: resetToken.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) return false;

    await tx.user.update({ where: { id: resetToken.userId }, data: { passwordHash } });
    // Los demás links pendientes de esta cuenta dejan de servir.
    await tx.passwordResetToken.updateMany({
      where: { userId: resetToken.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    return true;
  });

  if (!done) {
    return { message: "Este link venció o ya fue usado. Pedí uno nuevo." };
  }

  redirect("/login?restablecida=1");
}
