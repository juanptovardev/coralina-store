import { NextResponse, type NextRequest } from "next/server";
import { decodeRole } from "@/lib/session-sign";
import {
  isUnsafeMethod,
  requestSecurityError,
  UPLOAD_BODY_LIMIT_BYTES,
} from "@/lib/request-security";

const PUBLIC_PREFIX = "/api/admin/session";
const UPLOAD_PREFIX = "/api/admin/uploads";

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (isUnsafeMethod(req.method)) {
    const isUpload = pathname === UPLOAD_PREFIX || pathname.startsWith(`${UPLOAD_PREFIX}/`);
    const securityError = requestSecurityError(req, {
      requireJson: req.method !== "DELETE" && !isUpload,
      maxBytes: isUpload ? UPLOAD_BODY_LIMIT_BYTES : undefined,
    });
    if (securityError) {
      return NextResponse.json({ ok: false, error: securityError.error }, { status: securityError.status });
    }
  }

  if (pathname === PUBLIC_PREFIX || pathname.startsWith(`${PUBLIC_PREFIX}/`)) {
    return NextResponse.next();
  }

  const raw = req.cookies.get("coralina_role")?.value;
  const role = await decodeRole(raw);
  if (role !== "admin" && role !== "asesor") {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: "/api/admin/:path*",
};
