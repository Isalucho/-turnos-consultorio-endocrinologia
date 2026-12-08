import "server-only";
import { createHash, randomBytes } from "crypto";

import { getSiteUrl } from "@/lib/clinic";

// Same approach as password reset tokens: the patient gets the raw token in the email link and the database
// only stores its SHA-256 hash.
export function generateCancelToken() {
  const token = randomBytes(32).toString("hex");
  return { token, tokenHash: hashCancelToken(token) };
}

export function hashCancelToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function cancelUrl(token: string) {
  return `${getSiteUrl()}/turnos/cancelar/${token}`;
}
