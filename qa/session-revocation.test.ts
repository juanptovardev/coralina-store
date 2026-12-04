// Tests de revocacion de sesion: la version viaja en el token y una version
// vieja deja de servir. Correr: bun qa/session-revocation.test.ts
import { signRole, verifyRole, decodeSession } from "../src/lib/session-sign";

export {};

let pass = 0;
let fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) {
    pass++;
    console.log(`  ok - ${name}`);
  } else {
    fail++;
    console.log(`  FAIL - ${name}`);
  }
};

console.log("(a) la version viaja en el token");
const ENV = process.env as Record<string, string>;
const savedNode = ENV.NODE_ENV;
const savedSecret = ENV.CORALINA_SESSION_SECRET;
ENV.NODE_ENV = "development";
ENV.CORALINA_SESSION_SECRET = "test-secret";

const v0 = await signRole("admin", 0);
const v1 = await signRole("admin", 1);
ok("dos versiones dan tokens distintos", v0 !== v1);
ok("la version 0 se recupera del token", (await verifyRole(v0))?.version === 0);
ok("la version 1 se recupera del token", (await verifyRole(v1))?.version === 1);

console.log("(b) la firma cubre la version");
const parts = v0.split(".");
ok("el token tiene 4 partes", parts.length === 4);
ok("la version es la segunda parte", parts[1] === "0");
const swapped = `admin.1.${parts[2]}.${parts[3]}`;
ok("cambiar la version invalida la firma", (await verifyRole(swapped)) === null);

console.log("(c) la version viaja en la identidad del cliente");
const identity = await signRole("cliente@coralina.com", 4);
ok("la identidad firmada lleva la version", (await decodeSession(identity))?.version === 4);
ok("la identidad conserva el email", (await decodeSession(identity))?.role === "cliente@coralina.com");

console.log("(d) produccion es fail-closed");
ENV.NODE_ENV = "production";
const plain = await decodeSession("admin");
ok("en produccion el texto plano no vale", plain === null || plain.role !== "admin");
ok("en produccion el rol plano no pasa por decodeRole", (await decodeSession("admin")) === null);
ENV.NODE_ENV = "development";
ok("en desarrollo el texto plano vale con version 0", (await decodeSession("admin"))?.version === 0);

if (savedNode === undefined) delete ENV.NODE_ENV;
else ENV.NODE_ENV = savedNode;
if (savedSecret === undefined) delete ENV.CORALINA_SESSION_SECRET;
else ENV.CORALINA_SESSION_SECRET = savedSecret;

console.log(`\n${pass} pass / ${fail} fail`);
if (fail > 0) process.exitCode = 1;
