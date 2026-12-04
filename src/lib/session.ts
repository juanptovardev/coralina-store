import { cookies } from "next/headers";
import { decodeSession } from "./session-sign";
import { getSessionEmail } from "./session-role";
import { findUserByEmail } from "./users";

export type Role = "admin" | "asesor" | "cliente";

export type Actor = {
  role: Role;
  name: string;
  canHardDelete: boolean;
  canPurgeAudit: boolean;
};

const NAMES: Record<Role, string> = {
  admin: "Sofía Marín (Admin)",
  asesor: "Juan Pérez (Asesor)",
  cliente: "Cliente",
};

export async function getActor(): Promise<Actor> {
  const store = await cookies();
  const raw = store.get("coralina_role")?.value;
  // Prod: la cookie va firmada (HMAC). Dev/QA: se acepta el valor plano.
  const payload = await decodeSession(raw);
  // Sigue estricto admin|asesor: "cliente" (T2) queda fuera de getActor a propósito
  // (defensa en profundidad de /api/admin/*). El panel de cliente valida su sesión
  // con getSessionRole (session-role.ts), no con getActor.
  if (!payload || (payload.role !== "admin" && payload.role !== "asesor")) {
    throw new ForbiddenError("Sesión inválida o ausente.");
  }
  const decoded = payload.role;

  if (process.env.NODE_ENV === "production") {
    const email = await getSessionEmail();
    if (!email) throw new ForbiddenError("Sesión inválida o ausente.");
    const user = await findUserByEmail(email);
    if (!user || !user.active || user.role !== decoded) {
      throw new ForbiddenError("Sesión inválida o ausente.");
    }
    // La versión del token debe coincidir con la de la fila: si subió (cambio de
    // clave, cambio de rol o desactivación), la sesión emitida queda revocada.
    if (payload.version !== user.sessionVersion) {
      throw new ForbiddenError("Sesión inválida o ausente.");
    }
    return { ...actorForRole(user.role), name: user.name };
  }

  return actorForRole(decoded);
}

/** Actor para un rol dado (mismo criterio que getActor). Útil al emitir sesión. */
export function actorForRole(role: Role): Actor {
  return {
    role,
    name: NAMES[role],
    canHardDelete: role === "admin",
    canPurgeAudit: role === "admin",
  };
}

export class ForbiddenError extends Error {
  constructor(message = "Tu rol no permite esta acción.") {
    super(message);
  }
}
