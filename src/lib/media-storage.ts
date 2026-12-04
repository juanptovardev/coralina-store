import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { del as blobDelete, list as blobList, put as blobPut } from "@vercel/blob";
import { db } from "@/db";
import { mediaAssets } from "@/db/schema";

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads", "products");
const LOCAL_PREFIX = "/uploads/products/";
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

export type StoredImage = { url: string; name: string };
export type DeleteImageResult = "deleted" | "not_found" | "invalid";

export class MediaStorageError extends Error {
  constructor(message = "El almacenamiento de imágenes no está disponible.") {
    super(message);
    this.name = "MediaStorageError";
  }
}

export function blobStorageEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function isManagedImageUrl(value: string): boolean {
  if (value.startsWith(LOCAL_PREFIX)) {
    const base = path.basename(value);
    return Boolean(base && base !== "." && base !== "..");
  }
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname.endsWith(BLOB_HOST_SUFFIX) &&
      url.pathname.startsWith("/products/") &&
      path.posix.basename(url.pathname) !== ""
    );
  } catch {
    return false;
  }
}

/**
 * La tabla se crea sola la primera vez: evita depender de una migración manual
 * en el servidor y deja las imágenes listas para usar tras el primer deploy.
 */
let tableReady: Promise<void> | null = null;

export function ensureMediaTable(): Promise<void> {
  if (!tableReady) {
    tableReady = db
      .execute(sql`
        create table if not exists media_assets (
          id serial primary key,
          name text not null unique,
          mime text not null default 'image/webp',
          bytes bytea not null,
          width integer not null default 0,
          height integer not null default 0,
          original_bytes integer not null default 0,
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

export type SaveImageInput = {
  data: Buffer;
  width?: number;
  height?: number;
  originalBytes?: number;
};

/** Guarda el WebP ya validado. Blob si hay token; Postgres si no (durable en serverless). */
export async function saveImage(input: SaveImageInput): Promise<StoredImage> {
  const { data } = input;
  const name = `${randomUUID()}.webp`;

  if (blobStorageEnabled()) {
    const blob = await blobPut(`products/${name}`, data, {
      access: "public",
      contentType: "image/webp",
      addRandomSuffix: false,
    });
    return { url: blob.url, name };
  }

  await ensureMediaTable();
  await db.insert(mediaAssets).values({
    name,
    mime: "image/webp",
    bytes: data,
    width: input.width ?? 0,
    height: input.height ?? 0,
    originalBytes: input.originalBytes ?? data.length,
  });
  return { url: `${LOCAL_PREFIX}${name}`, name };
}

export async function listImages(): Promise<StoredImage[]> {
  if (blobStorageEnabled()) {
    const images: StoredImage[] = [];
    let cursor: string | undefined;
    do {
      const page = await blobList({ prefix: "products/", cursor, limit: 1000 });
      for (const blob of page.blobs) {
        images.push({ url: blob.url, name: path.posix.basename(blob.pathname) });
      }
      cursor = page.cursor;
    } while (cursor);
    return images;
  }

  const names = new Set<string>();
  try {
    await ensureMediaTable();
    const rows = await db.select({ name: mediaAssets.name }).from(mediaAssets);
    for (const row of rows) names.add(row.name);
  } catch {
    // Sin tabla todavía no hay imágenes guardadas.
  }
  try {
    for (const file of await fs.readdir(UPLOAD_DIR)) {
      if (!file.startsWith(".")) names.add(file);
    }
  } catch {
    // Sin carpeta local.
  }
  return [...names].map((name) => ({ url: `${LOCAL_PREFIX}${name}`, name }));
}

export async function deleteImage(value: string): Promise<DeleteImageResult> {
  const url = value.trim();
  if (!isManagedImageUrl(url)) return "invalid";

  if (url.startsWith(LOCAL_PREFIX)) {
    const name = path.basename(url);
    let removed = false;
    try {
      await ensureMediaTable();
      const deleted = await db
        .delete(mediaAssets)
        .where(and(eq(mediaAssets.name, name)))
        .returning({ id: mediaAssets.id });
      removed = deleted.length > 0;
    } catch {
      // Sin tabla no había nada guardado en base.
    }
    try {
      await fs.unlink(path.join(UPLOAD_DIR, name));
      removed = true;
    } catch {
      // El archivo local puede no existir.
    }
    return removed ? "deleted" : "not_found";
  }

  await blobDelete(url);
  return "deleted";
}

export async function readImage(name: string): Promise<{ data: Buffer; mime: string } | null> {
  const base = path.basename(name);
  if (!base || base === "." || base === "..") return null;
  try {
    await ensureMediaTable();
    const [row] = await db
      .select({ bytes: mediaAssets.bytes, mime: mediaAssets.mime })
      .from(mediaAssets)
      .where(eq(mediaAssets.name, base))
      .limit(1);
    if (row) return { data: Buffer.from(row.bytes), mime: row.mime };
  } catch {
    // Sin tabla no hay imágenes en base.
  }
  return null;
}
