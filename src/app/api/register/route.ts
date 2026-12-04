import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, users } from "@/db/schema";
import { clientIp, rateLimit, RATE_LIMIT_ERROR, RATE_LIMIT_RETRY_AFTER } from "@/lib/rate-limit";
import { findUserByEmail, hashPassword } from "@/lib/users";
import { createEmailToken } from "@/lib/email-status-store";
import { emailConfigured, sendVerificationEmail } from "@/lib/email";
import { registrationConflict, validateRegistration, type RegisterInput } from "@/lib/validate-register";
import { requestSecurityError } from "@/lib/request-security";
import { recordAudit } from "@/lib/audit";

const DUPLICATE_ERROR = "Ya existe una cuenta con ese email.";

// ¿El fallo del insert es violación de UNIQUE sobre email (carrera entre el
// check previo y el insert)? pg classifies unique_violation como 23505.
function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "23505";
}

// Auto-registro público de clientes (T2): un email nuevo crea cuenta con rol
// "cliente" y queda PENDIENTE de confirmar el correo. Si el email ya tiene
// historial de invitado, primero exige validación humana para no regalar pedidos
// y datos de otra persona. Vive FUERA de /api/admin/*: se protege con origen,
// rate-limit, validación y unique.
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

  const parsed: unknown = await req.json().catch(() => null);
  const input = (typeof parsed === "object" && parsed !== null ? parsed : {}) as RegisterInput;
  const check = validateRegistration(input);
  if (!check.ok) {
    return NextResponse.json({ ok: false, error: check.error }, { status: 400 });
  }
  const { name, email, password } = check.data;
  let newUserId: number | null = null;

  try {
    const [existingCustomer] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.email, email))
      .limit(1);
    const conflict = registrationConflict({
      userExists: Boolean(await findUserByEmail(email)),
      customerExists: Boolean(existingCustomer),
    });
    if (conflict === "duplicate") {
      return NextResponse.json({ ok: false, error: DUPLICATE_ERROR }, { status: 409 });
    }
    if (conflict === "verify_email") {
      return NextResponse.json(
        {
          ok: false,
          error: "Este correo necesita validación antes de crear la cuenta. Escríbenos por WhatsApp al 315 000 0855.",
        },
        { status: 409 },
      );
    }
    const passwordHash = await hashPassword(password);
    // La cuenta nace pendiente de confirmación: el login la bloquea hasta que
    // consuma el enlace con token de un solo uso que se emite justo después.
    const inserted = await db
      .insert(users)
      .values({ email, passwordHash, name, role: "cliente" })
      .returning({ id: users.id });
    newUserId = inserted[0]?.id ?? null;
  } catch (e) {
    // Email duplicado en carrera (unique) → mismo 409 que el check previo.
    if (isUniqueViolation(e)) {
      return NextResponse.json({ ok: false, error: DUPLICATE_ERROR }, { status: 409 });
    }
    // Nunca 500 con stack al fronp público.
    console.error("[register] alta de cuenta falló:", e);
    return NextResponse.json(
      { ok: false, error: "No pudimos crear la cuenta. Intenta de nuevo." },
      { status: 500 },
    );
  }

  // Confirmación por email: token de un solo uso (24 h) y envío best-effort.
  // La cuenta ya existe: un fallo de token o de correo no la pierde.
  let emailSent = false;
  let verifyLink: string | undefined;
  if (newUserId !== null) {
    try {
      const token = await createEmailToken(newUserId);
      const link = `${process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"}/verify-email?token=${token}`;
      const result = await sendVerificationEmail(email, link);
      emailSent = result.sent;
      if (!result.sent && result.error) {
        console.error("[register] envío de confirmación falló:", result.error);
      }
      // Sin proveedor de correo el enlace se ofrece en la respuesta para que la
      // persona pueda confirmar igual. Con proveedor nunca se expone.
      if (!emailConfigured()) verifyLink = link;
    } catch (e) {
      console.error("[register] no se pudo crear el token de confirmación:", e);
    }
  }

  // Auditoría best-effort (actor system): la cuenta ya está creada; un fallo de
  // DB de auditoría no debe convertir un registro exitoso en error visible.
  try {
    await recordAudit({
      actor: { name: email, role: "system" },
      module: "session",
      entityType: "user",
      entityId: email,
      action: "register",
      summary: `Nueva cuenta de cliente: ${email}.`,
    });
  } catch (e) {
    console.error("[register] auditoría de registro falló:", e);
  }

  // Sin auto-login: primero hay que confirmar el correo. 202 para que el cliente
  // muestre el panel de "revisa tu correo" en vez de tratarlo como alta directa.
  return NextResponse.json(
    { ok: true, verifyPending: true, emailSent, ...(verifyLink ? { verifyLink } : {}) },
    { status: 202 },
  );
}
