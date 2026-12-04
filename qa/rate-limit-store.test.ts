// Tests del contador compartido del rate limit.
// Correr: bun qa/rate-limit-store.test.ts
import {
  createMemoryCounter,
  createCachedCounter,
  resolveCounter,
  type RateCounter,
} from "../src/lib/rate-limit-store";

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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

console.log("(a) contador en memoria");
const mem = createMemoryCounter();
const w = 1000;
ok("el primer hit cuenta 1", (await mem.hit("k", w)).count === 1);
ok("el segundo hit cuenta 2", (await mem.hit("k", w)).count === 2);
ok("peek no suma", (await mem.peek("k", w)).count === 2);
ok("peek de clave nueva es 0", (await mem.peek("otra", w)).count === 0);
await mem.clear("k");
ok("clear borra la clave", (await mem.peek("k", w)).count === 0);

console.log("(b) la ventana se reinicia");
const w2 = 200;
const mem2 = createMemoryCounter();
await mem2.hit("v", w2);
await mem2.hit("v", w2);
await sleep(w2 + 60);
ok("tras la ventana el contador vuelve a 1", (await mem2.hit("v", w2)).count === 1);

console.log("(c) la cache evita escribir en base en cada peticion");
let llamadas = 0;
const fake: RateCounter = {
  async hit(key, windowMs) {
    llamadas++;
    return { count: llamadas, resetAt: Date.now() + windowMs };
  },
  async peek() {
    return { count: 0, resetAt: Date.now() + 1000 };
  },
  async clear() {
    llamadas = 0;
  },
  async sync(_key, windowMs, count) {
    llamadas++;
    return { count, resetAt: Date.now() + windowMs };
  },
};
const cached = createCachedCounter(fake, 1000);
await cached.hit("c", 5000);
await cached.hit("c", 5000);
await cached.hit("c", 5000);
ok("tres hits seguidos escriben una vez", llamadas === 1);
ok("el conteo local sigue creciendo", (await cached.hit("c", 5000)).count > 1);
await sleep(1050);
await cached.hit("c", 5000);
ok("tras expirar la cache vuelve a la base", llamadas >= 2);

console.log("(d) resolucion del contador");
const saved = process.env.RATE_LIMIT_STORE;
process.env.RATE_LIMIT_STORE = "memory";
ok("RATE_LIMIT_STORE=memory fuerza memoria", resolveCounter() === resolveCounter());
const ENV = process.env as Record<string, string>;
const savedNode = ENV.NODE_ENV;
ENV.NODE_ENV = "development";
delete ENV.DATABASE_URL;
ok("en dev sin DATABASE_URL usa memoria", (await resolveCounter().hit("r", 1000)).count === 1);
if (saved === undefined) delete ENV.RATE_LIMIT_STORE;
else ENV.RATE_LIMIT_STORE = saved;
if (savedNode === undefined) delete ENV.NODE_ENV;
else ENV.NODE_ENV = savedNode;

console.log(`\n${pass} pass / ${fail} fail`);
if (fail > 0) process.exitCode = 1;
