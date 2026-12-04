import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { findUserByEmail, ensureSessionVersionColumn } from "@/lib/users";
import { consumeEmailToken, createEmailToken, getEmailStatus } from "@/lib/email-status-store";
import { emailConfigured, sendVerificationEmail } from "@/lib/email";
import { clientIp, rateLimit, RATE_LIMIT_ERROR, RATE_LIMIT_RETRY_AFTER } from "@/lib/rate-limit";
import { requestSecurityError } from "@/lib/request-security";
import { encodeRole } from "@/lib/session-sign";
import { encodeSessionIdentity } from "@/lib/session-role";

const INVALID_TOKEN_ERROR = "El enlace no es válido o ya venció.";
const RESEND_NOTICE = "Si el correo está registrado, te enviamos un enlace nuevo.";

function buildVerifyLink(token: string): string {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  return `${siteUrl}/verify-email?token=${token}`;
}

/**
 * Confirma el correo con un token de un solo uso y deja la sesión iniciada.
 * También atiende el reenvío del enlace: con `{ email }` y `?resend=1` o
 * `{ action: "resend", email }`. El reenvío responde 202 siempre para no
 * revelar si el correo existe.
 */
export async function POST(req: Request) {
  const securityError = requestSecurityError(req, { requireJson: true });
  if (securityError) {
    return NextResponse.json({ ok: false, error: securityError.error }, { status: securityError.status });
  }
  const ip = clientIp(req);
  if (!(await rateLimit(ip))) {
    return NextResponse.json(
      { ok: false, error: RATE_LIMIT_ERROR },
      { status: 429, headers: { "Retry-After": RATE_LIMIT_RETRY_AFTER } },
    );
  }

  const url = new URL(req.url);
  const body = (await req.json().catch(() => null)) as
    | { token?: unknown; email?: unknown; action?: unknown }
    | null;
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const wantsResend =
    email !== "" && (url.searchParams.get("resend") === "1" || body?.action === "resend");

  if (wantsResend) {
    let emailSent = false;
    let verifyLink: string | undefined;
    try {
      const user = await findUserByEmail(email);
      if (user) {
        const verified = await getEmailStatus(user.id);
        // Solo cuentas pendientes: las ya confirmadas y las previas (null) no reciben.
        if (verified === false) {
          const newToken = await createEmailToken(user.id);
          const link = buildVerifyLink(newToken);
          const result = await sendVerificationEmail(user.email, link);
          emailSent = result.sent;
          if (!result.sent && result.error) {
            console.error("[verify-email] reenvío falló:", result.error);
          }
          // Sin proveedor configurado el enlace se devuelve para poder confirmar.
          if (!emailConfigured()) verifyLink = link;
        }
      }
    } catch (e) {
      console.error("[verify-email] no se pudo procesar el reenvío:", e);
    }
    return NextResponse.json(
      { ok: true, notice: RESEND_NOTICE, emailSent, ...(verifyLink ? { verifyLink } : {}) },
      { status: 202 },
    );
  }

  if (token === "") {
    return NextResponse.json({ ok: false, error: INVALID_TOKEN_ERROR }, { status: 400 });
  }

  let userId: number | null = null;
  try {
    userId = await consumeEmailToken(token);
  } catch (e) {
    console.error("[verify-email] consumo de token falló:", e);
    return NextResponse.json(
      { ok: false, error: "No pudimos confirmar tu correo. Intenta de nuevo." },
      { status: 500 },
    );
  }
  if (userId === null) {
    return NextResponse.json({ ok: false, error: INVALID_TOKEN_ERROR }, { status: 400 });
  }

  await ensureSessionVersionColumn();
  let user: { email: string; role: "admin" | "asesor" | "cliente"; sessionVersion: number } | undefined;
  try {
    const rows = await db
      .select({
        email: users.email,
        role: users.role,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    user = rows[0];
  } catch (e) {
    console.error("[verify-email] lookup del usuario falló:", e);
    return NextResponse.json(
      { ok: false, error: "No pudimos confirmar tu correo. Intenta de nuevo." },
      { status: 500 },
    );
  }
  if (!user) {
    return NextResponse.json({ ok: false, error: INVALID_TOKEN_ERROR }, { status: 400 });
  }

  // Misma sesión que emite el login: rol + identidad firmadas con la versión.
  const cookieAttrs = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
  const store = await cookies();
  store.set("coralina_role", await encodeRole(user.role, user.sessionVersion), cookieAttrs);
  store.set(
    "coralina_identity",
    await encodeSessionIdentity(user.email, user.sessionVersion),
    cookieAttrs,
  );

  return NextResponse.json({ ok: true, role: user.role });
}
