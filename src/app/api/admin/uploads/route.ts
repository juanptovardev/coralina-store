import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { categories, homeLayouts, products } from "@/db/schema";
import { getActor } from "@/lib/session";
import { sniffImageType } from "@/lib/image-sniff";
import { optimizeImage, ImageOptimizationError } from "@/lib/image-optimize";
import {
  deleteImage,
  isManagedImageUrl,
  listImages,
  MediaStorageError,
  saveImage,
  type StoredImage,
} from "@/lib/media-storage";
import { requestSecurityError, UPLOAD_BODY_LIMIT_BYTES } from "@/lib/request-security";
import { collectUploadNames } from "@/lib/upload-scan";

export const runtime = "nodejs";
export const maxDuration = 30;

async function actorOrError(): Promise<{ name: string } | NextResponse> {
  try {
    return await getActor();
  } catch {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
}

export async function POST(req: NextRequest) {
  const securityError = requestSecurityError(req, { maxBytes: UPLOAD_BODY_LIMIT_BYTES });
  if (securityError) return NextResponse.json({ error: securityError.error }, { status: securityError.status });
  const actor = await actorOrError();
  if (actor instanceof NextResponse) return actor;

  let file: File;
  try {
    const form = await req.formData();
    const value = form.get("file");
    if (!value || typeof value === "string") {
      return NextResponse.json({ error: "No se recibió ninguna imagen." }, { status: 400 });
    }
    file = value;
  } catch {
    return NextResponse.json({ error: "No pudimos leer el archivo enviado." }, { status: 400 });
  }

  if (file.size > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "La imagen no puede pesar más de 5 MB." }, { status: 400 });
  }

  const original = Buffer.from(await file.arrayBuffer());
  const kind = sniffImageType(original);
  if (!kind) {
    return NextResponse.json(
      { error: "Solo se aceptan imágenes JPG, PNG, WebP, AVIF o GIF reales." },
      { status: 415 },
    );
  }

  try {
    const optimized = await optimizeImage(original);
    const stored = await saveImage({
      data: optimized.data,
      width: optimized.width,
      height: optimized.height,
      originalBytes: optimized.originalBytes,
    });
    return NextResponse.json({
      ok: true,
      url: stored.url,
      name: stored.name,
      type: "image/webp",
      bytes: optimized.data.length,
      originalBytes: optimized.originalBytes,
      width: optimized.width,
      height: optimized.height,
      savedPercent: Math.round((1 - optimized.data.length / optimized.originalBytes) * 100),
    });
  } catch (error) {
    if (error instanceof ImageOptimizationError) {
      return NextResponse.json({ error: error.message }, { status: 422 });
    }
    if (error instanceof MediaStorageError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("[uploads] optimize/save failed:", error);
    return NextResponse.json({ error: "No pudimos guardar la imagen." }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const actor = await actorOrError();
  if (actor instanceof NextResponse) return actor;

  if (new URL(req.url).searchParams.get("orphans") !== "1") {
    return NextResponse.json({ ok: true, orphans: [] as StoredImage[] });
  }

  const [productImages, categoryImages, layouts, files] = await Promise.all([
    db.select({ images: products.images }).from(products),
    db.select({ imageUrl: categories.imageUrl }).from(categories),
    db.select({ banner: homeLayouts.banner, widgets: homeLayouts.widgets, sections: homeLayouts.sections }).from(homeLayouts),
    listImages(),
  ]);

  const used = new Set<string>();
  for (const row of productImages) collectUploadNames(row.images, used);
  for (const row of categoryImages) collectUploadNames(row.imageUrl, used);
  for (const layout of layouts) {
    collectUploadNames(layout.banner, used);
    collectUploadNames(layout.widgets, used);
    collectUploadNames(layout.sections, used);
  }

  return NextResponse.json({ ok: true, orphans: files.filter((file) => !used.has(file.name)) });
}

export async function DELETE(req: NextRequest) {
  const actor = await actorOrError();
  if (actor instanceof NextResponse) return actor;

  const params = new URL(req.url).searchParams;
  const legacyName = params.get("name");
  const url = params.get("url") ?? (legacyName ? `/uploads/products/${legacyName}` : null);

  if (url) {
    const result = await deleteImage(url);
    if (result === "invalid") {
      return NextResponse.json({ error: "La ruta de la imagen no es válida." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, deleted: result === "deleted" ? 1 : 0 });
  }

  if (params.get("purge") !== "1") {
    return NextResponse.json({ error: "Falta la URL de la imagen." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const rawUrls = record.urls ?? record.names;
  if (!Array.isArray(rawUrls) || rawUrls.length > 100) {
    return NextResponse.json({ error: "Se esperaba una lista de hasta 100 imágenes." }, { status: 400 });
  }
  const urls = rawUrls.map((value) =>
    typeof value === "string" && !value.startsWith("https://") && !value.startsWith("/")
      ? `/uploads/products/${value}`
      : value,
  );
  if (urls.some((value) => typeof value !== "string" || !isManagedImageUrl(value))) {
    return NextResponse.json({ error: "La lista contiene una ruta no permitida." }, { status: 400 });
  }

  let deleted = 0;
  for (const value of urls as string[]) {
    if ((await deleteImage(value)) === "deleted") deleted += 1;
  }
  return NextResponse.json({ ok: true, deleted });
}
