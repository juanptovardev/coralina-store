import { NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { readImage } from "@/lib/media-storage";

/**
 * Sirve imágenes subidas por el panel.
 * Primero busca en la tabla media_assets (Postgres, durable) y, si no está,
 * cae al disco local (desarrollo). next.config reescribe
 * /uploads/products/:name hacia aquí.
 */

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads", "products");

const TYPES = new Map([
  [".jpg", "image/jpeg"],
  [".png", "image/png"],
  [".webp", "image/webp"],
  [".avif", "image/avif"],
  [".gif", "image/gif"],
]);

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const base = path.basename(name);
  if (!base || base === "." || base === "..") return new NextResponse("Not found", { status: 404 });

  const stored = await readImage(base);
  if (stored) {
    return new NextResponse(new Uint8Array(stored.data), {
      headers: {
        "content-type": stored.mime,
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }

  const target = path.join(UPLOAD_DIR, base);
  if (!target.startsWith(UPLOAD_DIR)) return new NextResponse("Not found", { status: 404 });

  const type = TYPES.get(path.extname(base).toLowerCase());
  if (!type) return new NextResponse("Not found", { status: 404 });

  try {
    const data = await fs.readFile(target);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "content-type": type,
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
