// Rate limiter para los POST públicos de la tienda. El conteo vive en un
// contador compartido (Postgres en producción), así el límite vale entre
// instancias y no en un Map por proceso.

import { resolveCounter } from "./rate-limit-store";

const IS_PROD = process.env.NODE_ENV === "production";
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
// Opt-in explícito para eximir loopback en producción (solo para QA local).
const ALLOW_LOCAL = process.env.RATE_LIMIT_ALLOW_LOCAL === "1";

// Clamps: valores inválidos/negativos no deben desactivar el limitador.
const WINDOW_MS = Math.max(1000, Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000);
const MAX_REQUESTS = Math.max(1, Number(process.env.RATE_LIMIT_MAX) || 30);

// Validación de forma: solo aceptamos un header de proxy si PARECE una IP.
// (Aun así, TRUST_PROXY=1 asume que el proxy SOBREESCRIBE x-real-ip/x-forwarded-for;
//  con un proxy mal configurado los headers siguen siendo falsificables.)
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const isIp = (v: string) => IPV4.test(v) || v.includes(":"); // IPv4 o IPv6 (mínimo)

if (IS_PROD && !TRUST_PROXY) {
  console.warn(
    "[rate-limit] TRUST_PROXY!=1 en producción: todas las peticiones comparten el bucket 'unknown' (30/min global).",
  );
}

export function clientIp(req: Request): string {
  // Los headers de proxy solo se confían con TRUST_PROXY=1 (p.ej. tras Vercel, que
  // sobreescribe x-real-ip). Sin proxy confiable son falsificables por el cliente.
  if (TRUST_PROXY) {
    const real = req.headers.get("x-real-ip")?.trim();
    if (real && isIp(real)) return real;
    const fwd = req.headers.get("x-forwarded-for");
    if (fwd) {
      const parts = fwd.split(",").map((s) => s.trim()).filter(Boolean);
      // El proxy añade el cliente real a la derecha; la izquierda la controla el cliente.
      const right = parts[parts.length - 1];
      if (right && isIp(right)) return right;
    }
  }
  // Sin identidad fiable: en producción "unknown" SE LIMITA (fail-closed); en dev,
  // "local" queda exento para QA/smoke local.
  return IS_PROD ? "unknown" : "local";
}

/** true = permitido, false = excedió el límite (429). */
export async function rateLimit(ip: string): Promise<boolean> {
  // Loopback exento solo en dev (QA/smoke local) o con opt-in explícito
  // RATE_LIMIT_ALLOW_LOCAL=1. En producción sin opt-in NO se exime (fail-closed):
  // así un `x-real-ip: 127.0.0.1` falsificado no evade el límite.
  if ((!IS_PROD || ALLOW_LOCAL) && (ip === "127.0.0.1" || ip === "::1" || ip === "local")) return true;
  const { count } = await resolveCounter().hit(`ip:${ip}`, WINDOW_MS);
  return count <= MAX_REQUESTS;
}

export const RATE_LIMIT_ERROR = "Demasiadas solicitudes. Intenta de nuevo más tarde.";
export const RATE_LIMIT_RETRY_AFTER = String(Math.ceil(WINDOW_MS / 1000));
