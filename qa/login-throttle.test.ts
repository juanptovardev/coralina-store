// Tests del throttle de login sobre el contador compartido.
// Correr: bun qa/login-throttle.test.ts
process.env.RATE_LIMIT_STORE = "memory";

import {
  checkLoginThrottle,
  registerLoginFailure,
  clearLoginThrottle,
} from "../src/lib/login-throttle";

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

console.log("(a) 5 fallos no bloquean");
const kA = "a@coralina.com|10.0.0.1";
for (let i = 0; i < 5; i++) await registerLoginFailure(kA);
ok("5 fallos no bloquean", (await checkLoginThrottle(kA)).blocked === false);

console.log("(b) el 6to fallo bloquea con retryAfterSeconds > 0");
await registerLoginFailure(kA);
const blocked = await checkLoginThrottle(kA);
ok("el 6to fallo bloquea", blocked.blocked === true);
ok("retryAfterSeconds > 0 al bloquear", blocked.retryAfterSeconds > 0);

console.log("(c) retryAfterSeconds <= 900 (15 min)");
ok("retryAfterSeconds <= 900", blocked.retryAfterSeconds <= 900);

console.log("(d) clear() permite de nuevo");
await clearLoginThrottle(kA);
ok("tras clear() no bloquea", (await checkLoginThrottle(kA)).blocked === false);

console.log("(e) claves distintas no se afectan");
const kBlocked = "bloqueado@coralina.com|10.0.0.2";
const kClean = "limpio@coralina.com|10.0.0.3";
for (let i = 0; i < 6; i++) await registerLoginFailure(kBlocked);
ok("clave con 6 fallos bloquea", (await checkLoginThrottle(kBlocked)).blocked === true);
ok("clave distinta no se afecta", (await checkLoginThrottle(kClean)).blocked === false);

console.log(`\n${pass} pass / ${fail} fail`);
if (fail > 0) process.exitCode = 1;
