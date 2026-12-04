// Test unitario de la firma de sesion (HMAC con expiracion y version).
// Correr: bun qa/session-sign.test.ts
import { signRole, verifyRole, encodeRole, decodeRole } from "../src/lib/session-sign";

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

console.log("session-sign");

const ENV = process.env as Record<string, string>;
const savedNodeEnv = ENV.NODE_ENV;
const savedSecret = ENV.CORALINA_SESSION_SECRET;
const savedAdminPass = ENV.CORALINA_ADMIN_PASSWORD;
ENV.NODE_ENV = "development";
delete ENV.CORALINA_SESSION_SECRET;
delete ENV.CORALINA_ADMIN_PASSWORD;

// El token lleva la version de sesion para poder revocarlo.
const signed = await signRole("admin", 3);
const parts = signed.split(".");
ok("signRole produce <role>.<version>.<exp>.<hmac>", parts.length === 4 && parts[0] === "admin");
ok("la version es un entero", /^\d+$/.test(parts[1] ?? ""));
ok("la expiracion es un unix en segundos", /^\d{10}$/.test(parts[2] ?? ""));
ok("la firma son 64 hex", /^[0-9a-f]{64}$/.test(parts[3] ?? ""));

const payload = await verifyRole(signed);
ok("verifyRole devuelve el rol", payload?.role === "admin");
ok("verifyRole devuelve la version", payload?.version === 3);
ok("verifyRole devuelve la expiracion", typeof payload?.expires === "number");

const last = signed.at(-1) ?? "0";
ok(
  "verifyRole rechaza firma alterada",
  (await verifyRole(signed.slice(0, -1) + (last === "0" ? "1" : "0"))) === null,
);
ok(
  "verifyRole rechaza rol forjado",
  (await verifyRole("hacker." + parts[1] + "." + parts[2] + "." + parts[3])) === null,
);
ok("verifyRole rechaza sin separador", (await verifyRole("admin")) === null);
ok("verifyRole rechaza vacio/undefined", (await verifyRole(undefined)) === null);
ok("verifyRole rechaza basura", (await verifyRole("a.b.c.d")) === null);

// La expiracion se respeta: un token con expiracion pasada no vale.
const expired = "admin." + (parts[1] ?? "0") + "." + (Math.floor(Date.now() / 1000) - 10) + "." + (parts[3] ?? "");
ok("verifyRole rechaza un token expirado", (await verifyRole(expired)) === null);

// El rol determina la vida: admin y asesor 12 h, cliente 30 dias.
const ttlHours = (token: string): number => {
  const exp = Number(token.split(".")[2] ?? "0");
  return Math.round(((exp - Math.floor(Date.now() / 1000)) / 3600) * 10) / 10;
};
ok("admin dura 12 horas", Math.abs(ttlHours(await signRole("admin", 0)) - 12) < 0.2);
ok("asesor dura 12 horas", Math.abs(ttlHours(await signRole("asesor", 0)) - 12) < 0.2);
ok("cliente dura 30 dias", Math.abs(ttlHours(await signRole("cliente", 0)) - 720) < 1);

// En dev/QA (NODE_ENV != production) la cookie plana se acepta (para las suites).
ok("decodeRole dev acepta plano", (await decodeRole("admin")) === "admin");
ok("encodeRole dev no firma", (await encodeRole("asesor", 0)) === "asesor");
ok("decodeRole dev acepta firmado", (await decodeRole(signed)) === "admin");

// Prod: fail-closed (exige CORALINA_SESSION_SECRET) y solo acepta firmadas.
ENV.NODE_ENV = "production";
ENV.CORALINA_SESSION_SECRET = "test-secret";
ok("prod: decodeRole rechaza cookie plana", (await decodeRole("admin")) === null);
ok("prod: decodeRole acepta cookie firmada", (await decodeRole(await signRole("admin", 0))) === "admin");
ok(
  "prod: encodeRole firma",
  /^[0-9a-f]{64}$/.test((await encodeRole("admin", 0)).split(".")[3] ?? ""),
);
ok(
  "prod: encodeRole incluye la version",
  (await encodeRole("admin", 7)).split(".")[1] === "7",
);

// El opt-in de cookies planas ya no existe: ni siquiera con la variable puesta.
ENV.CORALINA_ALLOW_UNSIGNED = "1";
ok("prod: la variable de opt-in ya no habilita cookies planas", (await decodeRole("admin")) === null);

delete ENV.CORALINA_SESSION_SECRET;
ok("prod sin secreto: signRole truena (fail-closed)", await signRole("admin", 0).then(() => false, () => true));

if (savedNodeEnv === undefined) delete ENV.NODE_ENV;
else ENV.NODE_ENV = savedNodeEnv;
if (savedSecret === undefined) delete ENV.CORALINA_SESSION_SECRET;
else ENV.CORALINA_SESSION_SECRET = savedSecret;
if (savedAdminPass === undefined) delete ENV.CORALINA_ADMIN_PASSWORD;
else ENV.CORALINA_ADMIN_PASSWORD = savedAdminPass;

console.log(`\nPASS ${pass} · FAIL ${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
