// Persistencia del doble factor por usuario. La tabla se crea sola la primera
// vez (mismo patrón lazy que ensureMediaTable): no hay migration runner.

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { userTotp } from "@/db/schema";

let tableReady: Promise<void> | null = null;

export function ensureTotpTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(sql`
        create table if not exists user_totp (
          user_id integer primary key references users(id) on delete cascade,
          secret text not null,
          enabled boolean not null default false,
          created_at timestamptz not null default now()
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

export type TotpRecord = typeof userTotp.$inferSelect;

export async function getTotp(userId: number): Promise<TotpRecord | null> {
  await ensureTotpTable();
  const rows = await db.select().from(userTotp).where(eq(userTotp.userId, userId)).limit(1);
  return rows[0] ?? null;
}

/** Guarda un secreto nuevo y lo deja desactivado hasta que se confirme con un código. */
export async function upsertTotp(userId: number, secret: string): Promise<void> {
  await ensureTotpTable();
  await db
    .insert(userTotp)
    .values({ userId, secret, enabled: false })
    .onConflictDoUpdate({ target: userTotp.userId, set: { secret, enabled: false } });
}

export async function setTotpEnabled(userId: number, enabled: boolean): Promise<void> {
  await ensureTotpTable();
  await db.update(userTotp).set({ enabled }).where(eq(userTotp.userId, userId));
}

export async function deleteTotp(userId: number): Promise<void> {
  await ensureTotpTable();
  await db.delete(userTotp).where(eq(userTotp.userId, userId));
}
