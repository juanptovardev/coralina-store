// Tests unitarios del token de confirmación de email. Correr: bun qa/email-token.test.ts
import { createHash } from "node:crypto";
import {
  EMAIL_TOKEN_TTL_MS,
  generateEmailToken,
  hashEmailToken,
  isTokenExpired,
} from "../src/lib/email-token";

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) {
    pass++;
    console.log("  ok " + name);
  } else {
    fail++;
    console.log("  FAIL " + name);
  }
}

console.log("email-token");

const token = generateEmailToken();
ok("generateEmailToken produce 64 hex", /^[0-9a-f]{64}$/.test(token));
ok("dos tokens difieren", generateEmailToken() !== generateEmailToken());

const hash = hashEmailToken(token);
ok("hash determinista y de 64 hex", /^[0-9a-f]{64}$/.test(hash) && hashEmailToken(token) === hash);
ok("hash diferente para otro token", hashEmailToken(generateEmailToken()) !== hash);
ok(
  "hash es sha256 del token",
  hash === createHash("sha256").update(token).digest("hex"),
);

const now = Date.parse("2026-06-01T12:00:00Z");
ok("TTL es de 24 horas", EMAIL_TOKEN_TTL_MS === 24 * 60 * 60 * 1000);
ok("fecha pasada está vencida", isTokenExpired(new Date(now - 1000), now) === true);
ok("fecha futura no está vencida", isTokenExpired(new Date(now + 1000), now) === false);
ok("string ISO en el pasado está vencida", isTokenExpired("2026-06-01T11:59:00Z", now) === true);
ok("string ISO en el futuro no está vencida", isTokenExpired("2026-06-01T12:01:00Z", now) === false);
ok("fecha inválida se trata como vencida", isTokenExpired("no-es-fecha", now) === true);

console.log(`\nPASS ${pass} · FAIL ${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
