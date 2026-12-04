// Test unitario del doble factor TOTP (RFC 6238, SHA1, 6 dígitos).
// Correr: bun qa/totp.test.ts
import {
  base32Decode,
  currentCounter,
  generateSecret,
  otpauthUrl,
  totpCode,
  verifyTotp,
} from "../src/lib/totp";

export {};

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

console.log("totp");

// RFC 6238 Appendix B: la clave ASCII es "12345678901234567890" (20 bytes).
// Su base32 es GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ. (El prefijo de 16 caracteres
// "GEZDGNBVGY3TQOJQ" decodifica solo "1234567890" y NO produce el vector.)
const RFC_KEY = "12345678901234567890";
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

ok(
  "base32 decodifica el vector RFC 6238",
  base32Decode(RFC_SECRET).toString("utf8") === RFC_KEY,
);
ok(
  "base32 acepta minúsculas, espacios y relleno",
  base32Decode("gezd gnbv gy3t qojq gezd gnbv gy3t qojq==").toString("utf8") === RFC_KEY,
);
ok("base32 roundtrip de 20 bytes", base32Decode(generateSecret()).length === 20);

const secret = generateSecret();
ok(`generateSecret mide 32 caracteres (fue ${secret.length})`, secret.length === 32);
ok("generateSecret usa el alfabeto base32", /^[A-Z2-7]{32}$/.test(secret));
ok("dos secretos difieren", generateSecret() !== generateSecret());

// Determinista y vector RFC 6238 Appendix B: t=59 s (contador 1) → 287082.
ok("totpCode es determinista", totpCode(RFC_SECRET, 1) === totpCode(RFC_SECRET, 1));
ok("vector RFC 6238 (59 s) → 287082", totpCode(RFC_SECRET, 1) === "287082");
ok("currentCounter(59000) = 1", currentCounter(59000) === 1);
ok("contador 0 → 755224 (RFC 4226)", totpCode(RFC_SECRET, 0) === "755224");
// Ventana: acepta contador actual, previo y siguiente; rechaza ±2.
const now = 59000;
ok("verifyTotp acepta el código actual", verifyTotp(RFC_SECRET, "287082", now) === true);
ok("verifyTotp acepta el contador previo", verifyTotp(RFC_SECRET, "755224", now) === true);
ok("verifyTotp acepta el contador siguiente", verifyTotp(RFC_SECRET, "359152", now) === true);
ok("verifyTotp recorta espacios", verifyTotp(RFC_SECRET, " 287082 ", now) === true);
ok("verifyTotp rechaza un código incorrecto", verifyTotp(RFC_SECRET, "000000", now) === false);
ok("verifyTotp rechaza 5 dígitos", verifyTotp(RFC_SECRET, "28708", now) === false);
ok("verifyTotp rechaza 7 dígitos", verifyTotp(RFC_SECRET, "2870820", now) === false);
ok("verifyTotp rechaza letras", verifyTotp(RFC_SECRET, "28a082", now) === false);
ok("verifyTotp rechaza vacío", verifyTotp(RFC_SECRET, "", now) === false);
ok(
  "verifyTotp rechaza el contador 2 ventanas atrás",
  verifyTotp(RFC_SECRET, "755224", 119000) === false,
);
ok(
  "verifyTotp rechaza el contador 2 ventanas adelante",
  verifyTotp(RFC_SECRET, "969429", now) === false,
);
ok("verifyTotp con secreto inválido no lanza", verifyTotp("no-base32!", "287082", now) === false);

// URL otpauth.
const url = otpauthUrl("sofia@coralina.com", "Coralina", RFC_SECRET);
ok("otpauthUrl usa el esquema otpauth", url.startsWith("otpauth://totp/"));
ok("otpauthUrl incluye el secreto", url.includes(`secret=${RFC_SECRET}`));
ok("otpauthUrl incluye el issuer", url.includes("issuer=Coralina"));
ok(
  "otpauthUrl incluye digits, period y algorithm",
  url.includes("digits=6") && url.includes("period=30") && url.includes("algorithm=SHA1"),
);
ok("otpauthUrl codifica la cuenta", url.includes(encodeURIComponent("sofia@coralina.com")));

console.log(`\nPASS ${pass} · FAIL ${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
