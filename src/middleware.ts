import { NextResponse, type NextRequest } from "next/server";
import { decodeRole } from "@/lib/session-sign";
import {
  isUnsafeMethod,
  requestSecurityError,
  UPLOAD_BODY_LIMIT_BYTES,
} from "@/lib/request-security";

const PUBLIC_PREFIX = "/api/admin/session";
const UPLOAD_PREFIX = "/api/admin/uploads";

/**
 * CSP con nonce por respuesta. Next inyecta el nonce en sus propios scripts
 * cuando la peticion trae este header, y strict-dynamic permite las cargas
 * que esos scripts hagan. Estilos siguen con unsafe-inline porque Next los
 * inyecta en linea y no aceptan nonce en este flujo.
 */
function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https://images.pexels.com https://*.public.blob.vercel-storage.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isAdminApi = pathname === "/api/admin" || pathname.startsWith("/api/admin/");
  const nonce = crypto.randomUUID().replace(/-/g, "");

  if (isAdminApi && isUnsafeMethod(req.method)) {
    const isUpload = pathname === UPLOAD_PREFIX || pathname.startsWith(`${UPLOAD_PREFIX}/`);
    const securityError = requestSecurityError(req, {
      requireJson: req.method !== "DELETE" && !isUpload,
      maxBytes: isUpload ? UPLOAD_BODY_LIMIT_BYTES : undefined,
    });
    if (securityError) {
      const denied = NextResponse.json(
        { ok: false, error: securityError.error },
        { status: securityError.status },
      );
      denied.headers.set("content-security-policy", buildCsp(nonce));
      return denied;
    }
  }

  if (isAdminApi && !(pathname === PUBLIC_PREFIX || pathname.startsWith(`${PUBLIC_PREFIX}/`))) {
    const raw = req.cookies.get("coralina_role")?.value;
    const role = await decodeRole(raw);
    if (role !== "admin" && role !== "asesor") {
      const denied = NextResponse.json({ error: "No autenticado." }, { status: 401 });
      denied.headers.set("content-security-policy", buildCsp(nonce));
      return denied;
    }
  }

  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|brand/|uploads/).*)"],
};
