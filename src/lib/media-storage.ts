import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { del as blobDelete, list as blobList, put as blobPut } from "@vercel/blob";

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads", "products");
const LOCAL_PREFIX = "/uploads/products/";
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

export type StoredImage = { url: string; name: string };
export type DeleteImageResult = "deleted" | "not_found" | "invalid";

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

/** Guarda el WebP ya validado. En producción se usa Blob si hay token; local sirve para desarrollo. */
export async function saveImage(data: Buffer): Promise<StoredImage> {
  const name = `${randomUUID()}.webp`;
  if (blobStorageEnabled()) {
    const blob = await blobPut(`products/${name}`, data, {
      access: "public",
      contentType: "image/webp",
      addRandomSuffix: false,
    });
    return { url: blob.url, name };
  }
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, name), data);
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

  try {
    const files = await fs.readdir(UPLOAD_DIR);
    return files
      .filter((file) => !file.startsWith("."))
      .map((name) => ({ url: `${LOCAL_PREFIX}${name}`, name }));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function deleteImage(value: string): Promise<DeleteImageResult> {
  const url = value.trim();
  if (!isManagedImageUrl(url)) return "invalid";

  if (url.startsWith(LOCAL_PREFIX)) {
    try {
      await fs.unlink(path.join(UPLOAD_DIR, path.basename(url)));
      return "deleted";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "not_found";
      throw error;
    }
  }

  await blobDelete(url);
  return "deleted";
}
