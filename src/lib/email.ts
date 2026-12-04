// Envío del correo de confirmación vía Resend. Sin dependencias nuevas: fetch
// directo. Sin RESEND_API_KEY no se envía nada y el flujo sigue (modo sin correo).

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

function escapeHtml(value: string): string {
  const replacements: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (char) => replacements[char] ?? char);
}

function buildHtml(link: string): string {
  const safeLink = escapeHtml(link);
  return `
    <div style="font-family: Arial, Helvetica, sans-serif; color: #241a10; line-height: 1.6;">
      <h1 style="font-size: 22px; margin: 0 0 12px;">Confirma tu correo</h1>
      <p style="margin: 0 0 12px;">Gracias por crear tu cuenta en Coralina.</p>
      <p style="margin: 0 0 16px;">
        <a href="${safeLink}" style="display: inline-block; padding: 10px 18px; background: #c9643c; color: #faf3e4; text-decoration: none; border-radius: 8px;">
          Confirmar mi correo
        </a>
      </p>
      <p style="margin: 0 0 12px;">El enlace vence en 24 horas y se puede usar una sola vez.</p>
      <p style="margin: 0; font-size: 12px; color: #6b6157;">
        Si no creaste esta cuenta, ignora este mensaje.
      </p>
    </div>
  `;
}

/**
 * Envía el enlace de confirmación. Nunca lanza: devuelve { sent: false, error }
 * cuando no hay proveedor o cuando Resend responde con error.
 */
export async function sendVerificationEmail(
  to: string,
  link: string,
): Promise<{ sent: boolean; error?: string }> {
  if (!emailConfigured()) return { sent: false };

  const from = process.env.RESEND_FROM ?? "Coralina <onboarding@resend.dev>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to,
        subject: "Confirma tu correo",
        html: buildHtml(link),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const suffix = detail ? `: ${detail.slice(0, 200)}` : "";
      return { sent: false, error: `Resend respondió ${res.status}${suffix}` };
    }
    return { sent: true };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : "Error de envío de correo." };
  }
}
