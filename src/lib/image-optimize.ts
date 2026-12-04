import sharp from "sharp";

export const IMAGE_MAX_INPUT_BYTES = 5 * 1024 * 1024;
export const IMAGE_MAX_INPUT_PIXELS = 40_000_000;
export const IMAGE_MAX_DIMENSION = 2200;

export type OptimizedImage = {
  data: Buffer;
  width: number;
  height: number;
  originalBytes: number;
};

export class ImageOptimizationError extends Error {
  constructor(message = "No pudimos procesar la imagen. Revisa que el archivo no esté dañado.") {
    super(message);
    this.name = "ImageOptimizationError";
  }
}

/**
 * Canonicaliza cualquier imagen aceptada a WebP. La validación de magic bytes
 * ocurre antes; sharp vuelve a decodificar y limita los píxeles de entrada.
 */
export async function optimizeImage(input: Buffer): Promise<OptimizedImage> {
  try {
    const result = await sharp(input, {
      animated: true,
      limitInputPixels: IMAGE_MAX_INPUT_PIXELS,
    })
      .rotate()
      .resize({
        width: IMAGE_MAX_DIMENSION,
        height: IMAGE_MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 82, effort: 4, alphaQuality: 90 })
      .toBuffer({ resolveWithObject: true });

    return {
      data: result.data,
      width: result.info.width,
      height: result.info.height,
      originalBytes: input.length,
    };
  } catch {
    throw new ImageOptimizationError();
  }
}
