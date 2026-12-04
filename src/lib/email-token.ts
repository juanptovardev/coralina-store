// Token de confirmación de email: generación y hash puros (sin DB, sin IO de
// red). El token plano viaja solo en el enlace; en la base se guarda su sha256.

import { createHash, randomBytes } from "node:crypto";

/** Los enlaces de confirmación viven 24 horas. */
export const EMAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/** 32 bytes aleatorios en hex (64 caracteres). */
export function generateEmailToken(): string {
  return randomBytes(32).toString("hex");
}

/** Hash determinista del token: sha256 en hex (64 caracteres). */
export function hashEmailToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** true si la fecha ya pasó (o no es parseable: fail-safe). */
export function isTokenExpired(expiresAt: Date | string, now = Date.now()): boolean {
  const time = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  if (!Number.isFinite(time)) return true;
  return time <= now;
}
