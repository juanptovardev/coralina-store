import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers, users } from "@/db/schema";
import { clientIp, rateLimit, RATE_LIMIT_ERROR, RATE_LIMIT_RETRY_AFTER } from "@/lib/rate-limit";
import { findUserByEmail, hashPassword } from "@/lib/users";
import { encodeRole } from "@/lib/session-sign";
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
// "cliente" y queda logueado. Si el email ya tiene historial de invitado, primero
// exige validación humana para no regalar pedidos y datos de otra persona.
// Vive FUERA de /api/admin/*: se protege con origen, rate-limit, validación y unique.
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
  // Versión de sesión de la cuenta recién creada: viaja en la cookie de rol.
  let newSessionVersion = 0;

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
    // La versión de sesión sale de la fila creada: la cookie la lleva para poder revocarla.
    const inserted = await db
      .insert(users)
      .values({ email, passwordHash, name, role: "cliente" })
      .returning({ sessionVersion: users.sessionVersion });
    newSessionVersion = inserted[0]?.sessionVersion ?? 0;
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

  // Auto-login: cookie firmada (HMAC en prod) con idénticos atributos que el
  // login del panel (session/route.ts POST).
  const store = await cookies();
  store.set("coralina_role",         await encodeRole("cliente", 0), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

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
  return NextResponse.json({ ok: true, role: "cliente" });
}
