export type RequestSecurityOptions = {
  requireJson?: boolean;
  maxBytes?: number;
};

export type RequestSecurityError = {
  status: 403 | 413 | 415;
  error: string;
};

export const JSON_BODY_LIMIT_BYTES = 64 * 1024;
export const UPLOAD_BODY_LIMIT_BYTES = 5 * 1024 * 1024 + 256 * 1024;

export function isUnsafeMethod(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

/** Bloquea escrituras cross-site sin abrir CORS. Requests CLI sin Origin siguen válidas. */
export function isCrossSiteWrite(req: Request): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const requestHost = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
      .split(",")[0]
      .trim();
    return !requestHost || originHost !== requestHost;
  } catch {
    return true;
  }
}

export function requestSecurityError(
  req: Request,
  opts: RequestSecurityOptions = {},
): RequestSecurityError | null {
  if (isCrossSiteWrite(req)) {
    return { status: 403, error: "Solicitud de origen no permitido." };
  }

  const maxBytes = opts.maxBytes ?? JSON_BODY_LIMIT_BYTES;
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { status: 413, error: "La solicitud supera el tamaño permitido." };
  }

  if (opts.requireJson) {
    const contentType = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (contentType !== "application/json" && !contentType.endsWith("+json")) {
      return { status: 415, error: "Se esperaba un cuerpo application/json." };
    }
  }
  return null;
}
