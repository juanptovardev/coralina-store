// Firma y expiración de cookies con HMAC-SHA256, compatible con Node y Edge.
// El token lleva la versión de sesión: si la fila users sube su session_version,
// las cookies ya emitidas dejan de validar (revocación inmediata).
// Producción nunca acepta valores planos, aunque CORALINA_ALLOW_UNSIGNED=1 exista.

const encoder = new TextEncoder();
const ADMIN_SESSION_SECONDS = 12 * 60 * 60;
const CLIENT_SESSION_SECONDS = 30 * 24 * 60 * 60;

export type SessionPayload = { role: string; version: number; expires: number };

function getSecret(): string {
  const secret = process.env.CORALINA_SESSION_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CORALINA_SESSION_SECRET requerido en producción.");
  }
  return process.env.CORALINA_ADMIN_PASSWORD ?? "coralina-dev-secret";
}

async function hmac(value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Devuelve `<valor>.<version>.<expiración unix>.<hmac>`. */
export async function signRole(role: string, version: number): Promise<string> {
  const ttl = role === "admin" || role === "asesor" ? ADMIN_SESSION_SECONDS : CLIENT_SESSION_SECONDS;
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const payload = `${role}.${version}.${expires}`;
  return `${payload}.${await hmac(payload)}`;
}

/**
 * Verifica firma y expiración. Devuelve el payload o null.
 * El valor puede contener puntos (un email), así que se parte desde el final.
 */
export async function verifyRole(token: string | undefined | null): Promise<SessionPayload | null> {
  if (!token) return null;
  const signatureIndex = token.lastIndexOf(".");
  const expiresIndex = token.lastIndexOf(".", signatureIndex - 1);
  const versionIndex = token.lastIndexOf(".", expiresIndex - 1);
  if (signatureIndex <= 0 || expiresIndex <= 0 || versionIndex <= 0) return null;

  const role = token.slice(0, versionIndex);
  const version = Number(token.slice(versionIndex + 1, expiresIndex));
  const expires = Number(token.slice(expiresIndex + 1, signatureIndex));
  const signature = token.slice(signatureIndex + 1);
  if (role.length === 0) return null;
  if (!Number.isInteger(version) || version < 0) return null;
  if (!Number.isInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return null;

  const expected = await hmac(`${role}.${version}.${expires}`);
  return signature === expected ? { role, version, expires } : null;
}

/** En producción solo acepta tokens firmados y vigentes; en desarrollo acepta texto plano. */
export async function decodeSession(raw: string | undefined | null): Promise<SessionPayload | null> {
  if (!raw) return null;
  const payload = await verifyRole(raw);
  if (payload) return payload;
  if (process.env.NODE_ENV === "production") return null;
  // En desarrollo se acepta texto plano (rol o email sin firmar): la versión es 0.
  return { role: raw, version: 0, expires: 0 };
}

/** Solo el rol del token. Lo usa el middleware, que no necesita la versión. */
export async function decodeRole(raw: string | undefined | null): Promise<string | null> {
  const payload = await decodeSession(raw);
  return payload ? payload.role : null;
}

/** Firma en producción, plano en desarrollo. */
export async function encodeRole(role: string, version: number): Promise<string> {
  return process.env.NODE_ENV === "production" ? signRole(role, version) : role;
}
