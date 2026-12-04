// Throttle de login por cuenta (email|ip). El conteo vive en el contador
// compartido (Postgres en producción), así el bloqueo vale entre instancias.

import { resolveCounter } from "./rate-limit-store";

const WINDOW_MS = 15 * 60 * 1000; // ventana deslizante de 15 min
const MAX_FAILURES = 5; // el 6º fallo dentro de la ventana bloquea

// Cada throttle usa su propia clave en el contador compartido.
const counterKey = (key: string): string => `login:${key}`;

/** Registra un fallo de login para la clave (email|ip). */
export async function registerLoginFailure(key: string): Promise<void> {
  await resolveCounter().hit(counterKey(key), WINDOW_MS);
}

/**
 * true si la clave está bloqueada (≥6 fallos en la ventana). retryAfterSeconds son
 * los segundos que faltan para que la ventana venza.
 */
export async function checkLoginThrottle(
  key: string,
): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const { count, resetAt } = await resolveCounter().peek(counterKey(key), WINDOW_MS);
  if (count <= MAX_FAILURES) return { blocked: false, retryAfterSeconds: 0 };
  return { blocked: true, retryAfterSeconds: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)) };
}

/** Limpia el throttle de la clave (login exitoso). */
export async function clearLoginThrottle(key: string): Promise<void> {
  await resolveCounter().clear(counterKey(key));
}
