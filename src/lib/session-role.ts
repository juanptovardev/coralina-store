import { cookies } from "next/headers";
import { decodeRole, decodeSession, encodeRole } from "./session-sign";

export type SessionRole = "admin" | "asesor" | "cliente";

// Identidad de la sesión: email + versión de sesión (para revocar por sessionVersion).
export type SessionIdentity = { email: string; version: number };

// Formato básico local@dominio.tld. La identidad guardada SIEMPRE viene
// normalizada (trim+lowercase) al emitirse en /api/mi-cuenta/session.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Rol de la sesión actual leído de la cookie `coralina_role` (verificada por
 * session-sign). null si no hay sesión válida. Nunca lanza (fail-closed → null).
 */
export async function getSessionRole(): Promise<SessionRole | null> {
  try {
    const raw = (await cookies()).get("coralina_role")?.value;
    const role = await decodeRole(raw);
    return role === "admin" || role === "asesor" || role === "cliente" ? role : null;
  } catch {
    return null;
  }
}

/**
 * Decodifica la cookie de identidad `coralina_identity` (firmada con el mismo
 * HMAC que el rol) y devuelve email + versión de sesión. null si falta o es inválida.
 */
export async function decodeSessionIdentity(
  raw: string | undefined | null,
): Promise<SessionIdentity | null> {
  if (!raw) return null;
  const payload = await decodeSession(raw);
  if (!payload) return null;
  const email = payload.role.trim().toLowerCase();
  if (email.length === 0 || email.length > 254 || !EMAIL_RE.test(email)) return null;
  return { email, version: payload.version };
}

/**
 * Email de la sesión. La emite /api/mi-cuenta/session SOLO tras verificar la
 * contraseña de la cuenta; así el email nunca llega por el body de las
 * acciones de /api/mi-cuenta. null si falta o es inválida (fail-closed).
 */
export async function getSessionEmail(): Promise<string | null> {
  const identity = await getSessionIdentity();
  return identity ? identity.email : null;
}

/** Identidad completa (email + versión) de la cookie de identidad. */
export async function getSessionIdentity(): Promise<SessionIdentity | null> {
  try {
    const raw = (await cookies()).get("coralina_identity")?.value;
    return await decodeSessionIdentity(raw);
  } catch {
    return null;
  }
}

/** Codifica email + versión para la cookie de identidad (firmada en prod). */
export async function encodeSessionIdentity(email: string, version: number): Promise<string> {
  return encodeRole(email.trim().toLowerCase(), version);
}
