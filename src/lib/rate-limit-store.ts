// Contador compartido del rate limit. En producción vive en Postgres (tabla
// rate_limits) para que el límite valga entre instancias; en local, en memoria.
// El contador es inyectable para poder probarlo sin base de datos.

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";

export type RateCounter = {
  /** Suma uno al contador de la clave dentro de la ventana y devuelve el total. */
  hit(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>;
  /** Lee el contador sin sumarle: el intento en curso no cuenta. */
  peek(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>;
  /** Borra el contador de la clave (login exitoso). */
  clear(key: string): Promise<void>;
  /** Escribe el conteo absoluto de la clave: publica lo acumulado en local. */
  sync(key: string, windowMs: number, count: number): Promise<{ count: number; resetAt: number }>;
};

// Tope de claves en memoria: evita que un atacante con muchas IPs crezca sin fin.
const MAX_MEMORY_KEYS = 5000;
// Cache de 1 s por clave: no se escribe en base en cada petición. La ventana
// puede pasarse por un segundo como máximo (el límite exacto llega con retardo).
const CACHE_TTL_MS = 1000;

/* ------------------------------------------------------------------ */
/* Postgres                                                            */
/* ------------------------------------------------------------------ */

/** La tabla se crea sola la primera vez (patrón lazy de ensureMediaTable). */
let tableReady: Promise<void> | null = null;

function ensureRateLimitsTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(sql`
        create table if not exists rate_limits (
          key text primary key,
          window_start timestamptz not null,
          count integer not null default 0
        )
      `)
      .then(() => undefined)
      .catch((error) => {
        tableReady = null;
        throw error;
      });
  }
  return tableReady;
}

/**
 * Upsert atómico: si la ventana venció el contador vuelve a 1 y arranca otra
 * ventana; si no, el contador sube de uno en uno.
 */
async function upsert(
  key: string,
  windowMs: number,
  absolute: number | null,
): Promise<{ count: number; resetAt: number }> {
  await ensureRateLimitsTable();
  const now = new Date();
  // La ventana venció cuando now - window_start >= windowMs.
  const expired = sql`${now} - ${rateLimits.windowStart} >= (${windowMs}::double precision * interval '1 millisecond')`;
  const rows = await db
    .insert(rateLimits)
    .values({ key, windowStart: now, count: absolute ?? 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count:
          absolute === null
            ? sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`
            : sql`case when ${expired} then ${absolute} else greatest(${rateLimits.count}, ${absolute}) end`,
        windowStart: sql`case when ${expired} then ${now} else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count, windowStart: rateLimits.windowStart });
  const row = rows[0];
  if (!row) throw new Error("[rate-limit] el upsert no devolvió fila.");
  return { count: row.count, resetAt: row.windowStart.getTime() + windowMs };
}

async function readRow(key: string, windowMs: number): Promise<{ count: number; resetAt: number }> {
  await ensureRateLimitsTable();
  const rows = await db
    .select({ count: rateLimits.count, windowStart: rateLimits.windowStart })
    .from(rateLimits)
    .where(eq(rateLimits.key, key))
    .limit(1);
  const row = rows[0];
  if (!row) return { count: 0, resetAt: Date.now() + windowMs };
  return { count: row.count, resetAt: row.windowStart.getTime() + windowMs };
}

/* ------------------------------------------------------------------ */
/* Memoria                                                             */
/* ------------------------------------------------------------------ */

type MemoryEntry = { windowStart: number; count: number; windowMs: number };

export function createMemoryCounter(): RateCounter {
  const entries = new Map<string, MemoryEntry>();

  // Purga perezosa: descarta las claves cuya ventana ya venció.
  const purge = (now: number): void => {
    for (const [key, entry] of entries) {
      if (now - entry.windowStart >= entry.windowMs) entries.delete(key);
    }
    while (entries.size > MAX_MEMORY_KEYS) {
      const oldest = entries.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  };

  const current = (key: string, windowMs: number, now: number): MemoryEntry | null => {
    const entry = entries.get(key);
    if (!entry) return null;
    if (now - entry.windowStart >= windowMs) return null;
    return entry;
  };

  return {
    async hit(key, windowMs) {
      const now = Date.now();
      const entry = current(key, windowMs, now);
      if (!entry) {
        entries.set(key, { windowStart: now, count: 1, windowMs });
        purge(now);
        return { count: 1, resetAt: now + windowMs };
      }
      entry.count += 1;
      return { count: entry.count, resetAt: entry.windowStart + windowMs };
    },
    async peek(key, windowMs) {
      const now = Date.now();
      const entry = current(key, windowMs, now);
      if (!entry) return { count: 0, resetAt: now + windowMs };
      return { count: entry.count, resetAt: entry.windowStart + windowMs };
    },
    async clear(key) {
      entries.delete(key);
    },
    async sync(key, windowMs, count) {
      const now = Date.now();
      const entry = current(key, windowMs, now);
      if (!entry) {
        entries.set(key, { windowStart: now, count, windowMs });
        purge(now);
        return { count, resetAt: now + windowMs };
      }
      entry.count = Math.max(entry.count, count);
      return { count: entry.count, resetAt: entry.windowStart + windowMs };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Cache por clave (evita escribir en base en cada petición)           */
/* ------------------------------------------------------------------ */

export function createCachedCounter(inner: RateCounter, ttlMs = CACHE_TTL_MS): RateCounter {
  const cache = new Map<string, { count: number; resetAt: number; expiresAt: number }>();
  const now = (): number => Date.now();

  const store = (key: string, count: number, resetAt: number): void => {
    cache.set(key, { count, resetAt, expiresAt: now() + ttlMs });
    while (cache.size > MAX_MEMORY_KEYS) {
      const oldest = cache.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };

  return {
    async hit(key, windowMs) {
      const t = now();
      const entry = cache.get(key);
      if (entry && t < entry.expiresAt) {
        // Cache viva: se decide en local y no se escribe en base.
        if (t >= entry.resetAt) {
          entry.count = 1;
          entry.resetAt = t + windowMs;
        } else {
          entry.count += 1;
        }
        return { count: entry.count, resetAt: entry.resetAt };
      }
      if (!entry) {
        const res = await inner.hit(key, windowMs);
        store(key, res.count, res.resetAt);
        return res;
      }
      // Cache vencida: se publica el conteo local en la base y se sigue.
      const desired = t < entry.resetAt ? entry.count + 1 : 1;
      const res = await inner.sync(key, windowMs, desired);
      store(key, res.count, res.resetAt);
      return res;
    },
    async peek(key, windowMs) {
      const t = now();
      const entry = cache.get(key);
      const res = await inner.peek(key, windowMs);
      const local = entry && t < entry.resetAt ? entry.count : 0;
      const count = Math.max(res.count, local);
      store(key, count, res.resetAt);
      return { count, resetAt: res.resetAt };
    },
    async clear(key) {
      cache.delete(key);
      await inner.clear(key);
    },
    async sync(key, windowMs, count) {
      const res = await inner.sync(key, windowMs, count);
      store(key, res.count, res.resetAt);
      return res;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Postgres con respaldo en memoria                                    */
/* ------------------------------------------------------------------ */

/** Si la base falla, el límite sigue vivo en memoria y se avisa una vez por clave. */
function withMemoryFallback(inner: RateCounter): RateCounter {
  const fallback = createMemoryCounter();
  const warned = new Set<string>();
  const guard = async <T>(
    key: string,
    run: () => Promise<T>,
    fallbackRun: () => Promise<T>,
  ): Promise<T> => {
    try {
      return await run();
    } catch (e) {
      if (!warned.has(key)) {
        warned.add(key);
        console.error("[rate-limit] contador Postgres no disponible, uso memoria para", key, e);
      }
      return fallbackRun();
    }
  };
  return {
    hit: (key, windowMs) =>
      guard(key, () => inner.hit(key, windowMs), () => fallback.hit(key, windowMs)),
    peek: (key, windowMs) =>
      guard(key, () => inner.peek(key, windowMs), () => fallback.peek(key, windowMs)),
    clear: (key) => guard(key, () => inner.clear(key), () => fallback.clear(key)),
    sync: (key, windowMs, count) =>
      guard(key, () => inner.sync(key, windowMs, count), () => fallback.sync(key, windowMs, count)),
  };
}

/** Contador compartido en Postgres: el mismo límite para todas las instancias. */
export function createPostgresCounter(): RateCounter {
  const inner: RateCounter = {
    hit: (key, windowMs) => upsert(key, windowMs, null),
    peek: (key, windowMs) => readRow(key, windowMs),
    clear: async (key) => {
      await ensureRateLimitsTable();
      await db.delete(rateLimits).where(eq(rateLimits.key, key));
    },
    sync: (key, windowMs, count) => upsert(key, windowMs, count),
  };
  return createCachedCounter(withMemoryFallback(inner));
}

/* ------------------------------------------------------------------ */
/* Resolución                                                          */
/* ------------------------------------------------------------------ */

let memoryCounter: RateCounter | null = null;
let postgresCounter: RateCounter | null = null;

function getMemoryCounter(): RateCounter {
  if (!memoryCounter) memoryCounter = createMemoryCounter();
  return memoryCounter;
}

function getPostgresCounter(): RateCounter {
  if (!postgresCounter) postgresCounter = createPostgresCounter();
  return postgresCounter;
}

/**
 * Postgres si RATE_LIMIT_STORE=postgres, o si es producción y hay DATABASE_URL.
 * RATE_LIMIT_STORE=memory fuerza el contador en memoria (QA local).
 */
export function resolveCounter(): RateCounter {
  const mode = process.env.RATE_LIMIT_STORE;
  if (mode === "memory") return getMemoryCounter();
  if (mode === "postgres") return getPostgresCounter();
  if (process.env.NODE_ENV === "production" && process.env.DATABASE_URL) {
    return getPostgresCounter();
  }
  return getMemoryCounter();
}
