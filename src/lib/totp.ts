// TOTP (RFC 6238) con node:crypto, sin dependencias.
// Base32 RFC 4648 para el secreto, HMAC-SHA1, 6 dígitos y ventana de 30 s.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PERIOD_SECONDS = 30;
const DIGITS = 6;

/** 20 bytes aleatorios en base32 RFC 4648 (mayúsculas, sin padding). */
export function generateSecret(): string {
  const bytes = randomBytes(20);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Decodifica base32 aceptando minúsculas, espacios y "=" de relleno. */
export function base32Decode(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error("Secreto base32 inválido.");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Código TOTP de 6 dígitos para un contador (pasos de 30 s desde epoch). */
export function totpCode(secret: string, counter: number): string {
  const key = base32Decode(secret);
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(Math.max(0, Math.floor(counter))));
  const digest = createHmac("sha1", key).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(DIGITS, "0");
}

/** Contador TOTP actual: floor(ms / 30000). */
export function currentCounter(now = Date.now()): number {
  return Math.floor(now / (PERIOD_SECONDS * 1000));
}

/**
 * true si el código matchea la ventana del contador ±window.
 * Rechaza cualquier cosa que no sean exactamente 6 dígitos; nunca lanza.
 */
export function verifyTotp(secret: string, code: string, now = Date.now(), window = 1): boolean {
  const candidate = code.trim();
  if (!/^\d{6}$/.test(candidate)) return false;
  try {
    const counter = currentCounter(now);
    const provided = Buffer.from(candidate, "utf8");
    for (let offset = -window; offset <= window; offset++) {
      const value = counter + offset;
      if (value < 0) continue;
      const expected = Buffer.from(totpCode(secret, value), "utf8");
      if (expected.length === provided.length && timingSafeEqual(expected, provided)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** URL otpauth para registrar el secreto en una app de autenticación. */
export function otpauthUrl(account: string, issuer: string, secret: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&digits=${DIGITS}&period=${PERIOD_SECONDS}&algorithm=SHA1`;
}
