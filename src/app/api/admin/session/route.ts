import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getActor, actorForRole, type Actor } from "@/lib/session";
import { clientIp, rateLimit, RATE_LIMIT_ERROR, RATE_LIMIT_RETRY_AFTER } from "@/lib/rate-limit";
import { checkLoginThrottle, registerLoginFailure, clearLoginThrottle } from "@/lib/login-throttle";
import { decodeRole, encodeRole } from "@/lib/session-sign";
import { findUserByEmail, checkEmailLogin, touchLastLogin } from "@/lib/users";
import { getTotp } from "@/lib/totp-store";
import { getEmailStatus } from "@/lib/email-status-store";
import { verifyTotp } from "@/lib/totp";
import { encodeSessionIdentity } from "@/lib/session-role";
import { recordAudit } from "@/lib/audit";
export async function GET() {
  // Sin cookie de rol VÁLIDA devolvemos role:null. getActor() es fail-closed
  // (lanza ForbiddenError), así que no sirve para detectar sesión ausente.
  const raw = (await cookies()).get("coralina_role")?.value;
  const role = await decodeRole(raw);
  // Allowlist del rol (no truthiness): un cookie basura no debe verse como sesión.
  // Este guard debe quedarse: getActor() lanzaría ForbiddenError (500 sin capturar)
  // si el rol no es válido, en vez de devolver { role: null }.
  if (role !== "admin" && role !== "asesor" && role !== "cliente") return NextResponse.json({ role: null });
  // getActor() sigue estricto admin|asesor (defensa en profundidad de /api/admin/*):
  // el cliente solo necesita confirmar que su sesión (T2) es válida.
  if (role === "cliente") return NextResponse.json({ role: "cliente" });
  // Una sesión revocada (versión desfasada) no es una sesión: se responde sin actor.
  try {
    return NextResponse.json(await getActor());
  } catch {
    return NextResponse.json({ role: null });
  }
}

export async function POST(req: Request) {
  // Boundary sensible (credencial): limita el brute-force aunque esté exento del gate admin.
  const ip = clientIp(req);
  if (!(await rateLimit(ip))) {
    return NextResponse.json(
      { ok: false, error: RATE_LIMIT_ERROR },
      { status: 429, headers: { "Retry-After": RATE_LIMIT_RETRY_AFTER } },
    );
  }
  const body = (await req.json().catch(() => null)) as
    | { email?: string; password?: string; totp?: string }
    | null;
  // El rol NUNCA viene del body. Sin email no hay sesión: mismo 401 que la clave
  // inválida para no filtrar qué falló.
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email === "") {
    return NextResponse.json({ ok: false, error: "Credenciales inválidas." }, { status: 401 });
  }

  // Throttle por cuenta (email|ip): 6+ fallos en 15 min → 429 antes de tocar scrypt.
  const throttleKey = `${email}|${ip}`;
  const throttle = await checkLoginThrottle(throttleKey);
  if (throttle.blocked) {
    return NextResponse.json(
      { ok: false, error: RATE_LIMIT_ERROR },
      { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } },
    );
  }

  // Login contra la tabla users (hash scrypt). Mismo 401 para email desconocido,
  // clave incorrecta o error de DB (fail-closed): checkEmailLogin quema scrypt en
  // todos los caminos, así que el timing tampoco filtra cuál falló.
  let user: Awaited<ReturnType<typeof findUserByEmail>> = null;
  try {
    user = await findUserByEmail(email);
  } catch (e) {
    // DB caída → user queda null; checkEmailLogin quema scrypt igual
    // (timing uniforme) y deniega. Nunca 500 con stack.
    console.error("[session] lookup de usuario falló:", e);
  }
  if (!(await checkEmailLogin(user, body?.password ?? ""))) {
    await registerLoginFailure(throttleKey);
    return NextResponse.json({ ok: false, error: "Credenciales inválidas." }, { status: 401 });
  }

  // Cuenta desactivada (T4): mismo 401 genérico, sin filtrar que existe pero está off.
  if (!user!.active) {
    return NextResponse.json({ ok: false, error: "Credenciales inválidas." }, { status: 401 });
  }

  // Correo sin confirmar: solo se evalúa con la clave ya correcta, así que no
  // revela si el email existe. Admin/asesor no tienen fila (null) y pasan.
  try {
    const verified = await getEmailStatus(user!.id);
    if (verified === false) {
      return NextResponse.json(
        { ok: false, code: "email_unverified", error: "Confirma tu correo antes de entrar." },
        { status: 403 },
      );
    }
  } catch (e) {
    // La tabla de confirmación es auxiliar: un fallo no debe tumbar el login.
    console.error("[session] estado de email no disponible:", e);
  }

  // Doble factor (TOTP): solo se pide después de validar la clave, así que un
  // código faltante/incorrecto no revela si el email existe. Los fallos cuentan
  // en el mismo throttle que la credencial.
  let totpRecord: Awaited<ReturnType<typeof getTotp>> = null;
  try {
    totpRecord = await getTotp(user!.id);
  } catch (e) {
    // DB caída: fail-closed con el mismo 401 genérico, sin stack.
    console.error("[session] lookup de TOTP falló:", e);
    await registerLoginFailure(throttleKey);
    return NextResponse.json({ ok: false, error: "Credenciales inválidas." }, { status: 401 });
  }
  if (totpRecord?.enabled) {
    const code = typeof body?.totp === "string" ? body.totp : "";
    if (code.trim() === "") {
      await registerLoginFailure(throttleKey);
      return NextResponse.json(
        { ok: false, code: "totp_required", error: "Credenciales inválidas." },
        { status: 401 },
      );
    }
    if (!verifyTotp(totpRecord.secret, code)) {
      await registerLoginFailure(throttleKey);
      return NextResponse.json(
        { ok: false, code: "totp_invalid", error: "Credenciales inválidas." },
        { status: 401 },
      );
    }
  }

  // El rol se deriva SIEMPRE de la fila users (nunca del body ni por clave compartida).
  const role = user!.role;
  const actor: Actor = actorForRole(role);
  await clearLoginThrottle(throttleKey);

  const store = await cookies();
  // En producción se firma la cookie (HMAC) para que no sea falsificable.
  // La versión viaja en el token: si sube en la fila, esta cookie deja de validar.
  const value = await encodeRole(role, user!.sessionVersion);
  const cookieAttrs = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  };
  store.set("coralina_role", value, cookieAttrs);
  // Identidad firmada del actor (email): la usa /api/admin/users para los guards
  // de "no puedo quitarme/borrarme a mí mismo". Mismos atributos que el rol.
  store.set("coralina_identity", await encodeSessionIdentity(user!.email, user!.sessionVersion), cookieAttrs);

  // Best-effort: registrar el último login. No rompe el login si la DB falla.
  await touchLastLogin(user!.id);

  // Auditoría best-effort: la cookie ya está emitida; un fallo de DB de auditoría
  // no debe convertir un login exitoso en error visible.
  try {
    await recordAudit({
      actor,
      module: "session",
      entityType: "session",
      entityId: actor.role,
      action: "login",
      summary: `${actor.name} inició sesión.`,
    });
  } catch (e) {
    console.error("[session] auditoría de login falló:", e);
  }
  return NextResponse.json({ ok: true, role });
}

export async function DELETE() {
  const store = await cookies();
  // Si hay sesión válida se audita el logout; si no (cookie basura/expirada),
  // se limpia igual y no se registra nada.
  let actor: Actor | null = null;
  try {
    actor = await getActor();
  } catch {
    actor = null;
  }
  const cleared = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };
  store.set("coralina_role", "", cleared);
  // La identidad firmada (email) se limpia con el mismo alcance que el rol.
  store.set("coralina_identity", "", cleared);
  if (actor) {
    try {
      await recordAudit({
        actor,
        module: "session",
        entityType: "session",
        entityId: actor.role,
        action: "logout",
        summary: `${actor.name} cerró sesión.`,
      });
    } catch (e) {
      console.error("[session] auditoría de logout falló:", e);
    }
  }
  return NextResponse.json({ ok: true });
}
