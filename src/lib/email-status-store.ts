// Persistencia del estado de confirmación de email y de los tokens de un solo
// uso. Las tablas se crean solas la primera vez (mismo patrón lazy que
// ensureMediaTable): no hay migration runner ni ALTER TABLE.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import {
  EMAIL_TOKEN_TTL_MS,
  generateEmailToken,
  hashEmailToken,
} from "@/lib/email-token";

let tablesReady: Promise<void> | null = null;

export function ensureEmailTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = db
      .execute(sql`
        create table if not exists user_email_status (
          user_id integer primary key references users(id) on delete cascade,
          verified boolean not null default false,
          verified_at timestamptz
        )
      `)
      .then(() =>
        db.execute(sql`
          create table if not exists email_tokens (
            id serial primary key,
            user_id integer not null references users(id) on delete cascade,
            token_hash text not null unique,
            expires_at timestamptz not null,
            created_at timestamptz not null default now()
          )
        `),
      )
      .then(() => undefined)
      .catch((error) => {
        tablesReady = null;
        throw error;
      });
  }
  return tablesReady;
}

/** true/false según la fila; null si no hay fila (cuenta previa, admin/asesor). */
export async function getEmailStatus(userId: number): Promise<boolean | null> {
  await ensureEmailTables();
  const result = await db.execute<{ verified: boolean }>(sql`
    select verified from user_email_status where user_id = ${userId} limit 1
  `);
  const row = result.rows[0];
  return row ? row.verified : null;
}

/** Marca la cuenta como confirmada y descarta sus tokens pendientes. */
export async function markEmailVerified(userId: number): Promise<void> {
  await ensureEmailTables();
  await db.execute(sql`
    insert into user_email_status (user_id, verified, verified_at)
    values (${userId}, true, now())
    on conflict (user_id) do update set verified = true, verified_at = now()
  `);
  await deleteEmailTokens(userId);
}

/**
 * Crea un token nuevo para la cuenta: guarda solo el hash, vence en 24 h y
 * reemplaza cualquier token anterior del mismo usuario. Devuelve el token plano.
 * Si la cuenta no tiene fila de estado, la crea como no verificada.
 */
export async function createEmailToken(userId: number): Promise<string> {
  await ensureEmailTables();
  const token = generateEmailToken();
  const tokenHash = hashEmailToken(token);
  const expiresAt = new Date(Date.now() + EMAIL_TOKEN_TTL_MS);
  await db.execute(sql`
    insert into user_email_status (user_id, verified)
    values (${userId}, false)
    on conflict (user_id) do nothing
  `);
  await db.execute(sql`delete from email_tokens where user_id = ${userId}`);
  await db.execute(sql`
    insert into email_tokens (user_id, token_hash, expires_at)
    values (${userId}, ${tokenHash}, ${expiresAt})
  `);
  return token;
}

/**
 * Consume un token vigente: lo borra en el mismo DELETE que devuelve el usuario
 * (evita doble uso bajo carrera) y luego marca la cuenta como confirmada.
 * Devuelve el user id o null si no existe, ya se usó o venció.
 */
export async function consumeEmailToken(token: string): Promise<number | null> {
  const value = typeof token === "string" ? token.trim() : "";
  if (value === "") return null;
  await ensureEmailTables();
  const tokenHash = hashEmailToken(value);
  const result = await db.execute<{ user_id: number }>(sql`
    delete from email_tokens
    where token_hash = ${tokenHash} and expires_at > now()
    returning user_id
  `);
  const row = result.rows[0];
  if (!row) return null;
  await markEmailVerified(row.user_id);
  return row.user_id;
}

/** Borra los tokens pendientes de una cuenta. */
export async function deleteEmailTokens(userId: number): Promise<void> {
  await ensureEmailTables();
  await db.execute(sql`delete from email_tokens where user_id = ${userId}`);
}
