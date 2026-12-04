"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { LogoMark, WaveIcon, SeagullIcon, CoralIcon, StarfishIcon } from "@/components/store/svgs";

type TokenState =
  | { status: "loading" }
  | { status: "success"; role: string }
  | { status: "error"; message: string };

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [tokenState, setTokenState] = useState<TokenState>({ status: "loading" });
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [verifyLink, setVerifyLink] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const sentRef = useRef(false);

  useEffect(() => {
    if (token === "" || sentRef.current) return;
    sentRef.current = true;
    let cancelled = false;

    const confirm = async () => {
      try {
        const res = await fetch("/api/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          role?: string;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setTokenState({
            status: "error",
            message: data.error || "No pudimos confirmar tu correo.",
          });
          return;
        }
        setTokenState({ status: "success", role: data.role ?? "cliente" });
      } catch {
        if (!cancelled) {
          setTokenState({
            status: "error",
            message: "No pudimos conectar. Revisa tu conexión e intenta de nuevo.",
          });
        }
      }
    };

    void confirm();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const resend = async () => {
    setResendError(null);
    setResendNotice(null);
    setVerifyLink(null);
    if (email.trim() === "") {
      setResendError("Ingresa tu email.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend", email: email.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        notice?: string;
        verifyLink?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "No pudimos reenviar el enlace.");
      }
      setResendNotice("Si el correo está registrado, te enviamos un enlace nuevo.");
      if (data.verifyLink) setVerifyLink(data.verifyLink);
    } catch (e2) {
      setResendError((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (token !== "") {
    if (tokenState.status === "loading") {
      return (
        <div className="w-full max-w-sm">
          <h2 className="font-display text-3xl italic">Confirmando tu correo</h2>
          <p className="mt-2 text-sm text-ink/55">Estamos validando el enlace. Un momento.</p>
        </div>
      );
    }
    if (tokenState.status === "success") {
      return (
        <div className="w-full max-w-sm">
          <h2 className="font-display text-3xl italic">Correo confirmado</h2>
          <p className="mt-2 text-sm text-ink/55">
            Tu correo quedó confirmado. Ya puedes entrar.
          </p>
          <div className="mt-6 space-y-3">
            <a href="/mi-cuenta" className="btn-primary block w-full text-center">
              Ir a mi cuenta
            </a>
            <a
              href="/login"
              className="block w-full rounded-lg border border-ink/15 px-4 py-3 text-center text-sm font-medium text-ink hover:bg-ink/5"
            >
              Iniciar sesión
            </a>
          </div>
        </div>
      );
    }
    return (
      <div className="w-full max-w-sm">
        <h2 className="font-display text-3xl italic">No pudimos confirmar</h2>
        <p className="mt-2 rounded-lg bg-terracotta/10 px-3 py-2 text-xs font-medium text-terracotta">
          {tokenState.message}
        </p>
        <a href="/verify-email" className="btn-primary mt-6 block w-full text-center">
          Pedir un enlace nuevo
        </a>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void resend();
      }}
      className="w-full max-w-sm"
    >
      <h2 className="font-display text-3xl italic">Confirma tu correo</h2>
      <p className="mt-1 text-sm text-ink/55">
        Escribe el email con el que creaste tu cuenta y te enviamos un enlace nuevo de confirmación.
      </p>
      <div className="mt-6 space-y-4">
        <div>
          <label className="label" htmlFor="verify-email">
            Email
          </label>
          <input
            id="verify-email"
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@email.com"
            autoComplete="email"
            autoFocus
          />
        </div>
        {resendNotice && (
          <p className="rounded-lg bg-sea/10 px-3 py-2 text-xs font-medium text-ink/75">
            {resendNotice}
          </p>
        )}
        {verifyLink && (
          <div className="rounded-lg border border-amber-brand/60 bg-amber-brand/15 px-3 py-3">
            <a href={verifyLink} className="btn-primary block w-full text-center">
              Abrir mi enlace de confirmación
            </a>
            <p className="mt-2 text-center text-xs text-ink/60">Modo sin correo configurado.</p>
          </div>
        )}
        {resendError && (
          <p className="rounded-lg bg-terracotta/10 px-3 py-2 text-xs font-medium text-terracotta">
            {resendError}
          </p>
        )}
        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy ? "Enviando…" : "Enviar enlace"}
        </button>
      </div>
      <p className="mt-6 text-center text-sm text-ink/55">
        ¿Ya confirmaste?{" "}
        <a href="/login" className="font-medium text-ink underline-offset-2 hover:underline">
          Inicia sesión
        </a>
      </p>
    </form>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="flex min-h-screen bg-linen">
      {/* Panel de marca */}
      <div className="relative hidden w-[46%] flex-col justify-between overflow-hidden bg-ink p-10 text-linen lg:flex">
        <div className="absolute inset-0 bg-gradient-to-b from-terracotta/25 via-transparent to-sea/25" />
        <div className="relative flex items-center gap-3">
          <LogoMark className="h-11 w-11" />
          <div>
            <p className="font-display text-2xl italic font-semibold">Coralina</p>
            <p className="text-[0.65rem] uppercase tracking-[0.3em] text-linen/60">Cuenta de cliente</p>
          </div>
        </div>
        <div className="relative">
          <WaveIcon className="h-10 w-10 text-amber-brand float-slow" />
          <h1 className="mt-4 font-display text-4xl italic leading-tight">
            Un paso más
            <br />
            y tu cuenta queda lista.
          </h1>
          <p className="mt-4 max-w-sm text-sm font-light text-linen/70">
            Confirma tu correo para proteger tu cuenta y activar el acceso a tus pedidos.
          </p>
        </div>
        <div className="relative flex items-center gap-5 text-linen/40">
          <SeagullIcon className="h-6 w-6" />
          <CoralIcon className="h-6 w-6" />
          <StarfishIcon className="h-6 w-6" />
          <span className="text-xs">© 2026 Coralina</span>
        </div>
      </div>

      {/* Contenido */}
      <div className="flex flex-1 items-center justify-center p-6">
        <Suspense fallback={<p className="text-sm text-ink/55">Cargando…</p>}>
          <VerifyEmailContent />
        </Suspense>
      </div>
    </div>
  );
}
