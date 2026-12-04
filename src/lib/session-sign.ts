// Firma y expiración de cookies con HMAC-SHA256, compatible con Node y Edge.
// Producción nunca acepta valores planos, aunque CORALINA_ALLOW_UNSIGNED=1 exista.

const encoder = new TextEncoder();
const ADMIN_SESSION_SECONDS = 12 * 60 * 60;
const CLIENT_SESSION_SECONDS = 30 * 24 * 60 * 60;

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

/** Devuelve `<valor>.<expiración unix>.<hmac>`. */
export async function signRole(role: string): Promise<string> {
  const ttl = role === "admin" || role === "asesor" ? ADMIN_SESSION_SECONDS : CLIENT_SESSION_SECONDS;
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const payload = `${role}.${expires}`;
  return `${payload}.${await hmac(payload)}`;
}

/** Verifica firma y expiración. Devuelve el valor original o null. */
export async function verifyRole(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  const signatureIndex = token.lastIndexOf(".");
  const expiresIndex = token.lastIndexOf(".", signatureIndex - 1);
  if (signatureIndex <= 0 || expiresIndex <= 0) return null;

  const role = token.slice(0, expiresIndex);
  const expires = Number(token.slice(expiresIndex + 1, signatureIndex));
  const signature = token.slice(signatureIndex + 1);
  if (!Number.isInteger(expires) || expires <= Math.floor(Date.now() / 1000)) return null;

  const expected = await hmac(`${role}.${expires}`);
  return signature === expected ? role : null;
}

/** En desarrollo se permite texto plano. En producción siempre se exige HMAC y expiración. */
export async function decodeRole(raw: string | undefined | null): Promise<string | null> {
  if (!raw) return null;
  return process.env.NODE_ENV === "production" ? verifyRole(raw) : raw;
}

export async function encodeRole(role: string): Promise<string> {
  return process.env.NODE_ENV === "production" ? signRole(role) : role;
}
