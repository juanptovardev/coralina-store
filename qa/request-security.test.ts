// Test unitario de las guardas de request (origen, content-type y tamaño). Correr: bun qa/request-security.test.ts
import { isCrossSiteWrite, requestSecurityError } from "../src/lib/request-security";

export {};

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) {
    pass++;
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name);
  }
}

console.log("request-security");

function request(init: { method?: string; url?: string; headers?: Record<string, string> }): Request {
  return new Request(init.url ?? "https://coralina-store.vercel.app/api/store", {
    method: init.method ?? "POST",
    headers: init.headers ?? {},
  });
}

const sameOrigin = request({ headers: { host: "coralina-store.vercel.app" } });
ok("sin Origin no se bloquea (CLI o SSR)", isCrossSiteWrite(sameOrigin) === false);

ok(
  "Origin del mismo host pasa",
  isCrossSiteWrite(request({ headers: { host: "coralina-store.vercel.app", origin: "https://coralina-store.vercel.app" } })) === false,
);
ok(
  "Origin de otro host se bloquea",
  isCrossSiteWrite(request({ headers: { host: "coralina-store.vercel.app", origin: "https://evil.example" } })) === true,
);
ok(
  "Sec-Fetch-Site: cross-site se bloquea",
  isCrossSiteWrite(request({ headers: { host: "coralina-store.vercel.app", "sec-fetch-site": "cross-site" } })) === true,
);
ok(
  "Sec-Fetch-Site: same-origin se permite",
  isCrossSiteWrite(request({ headers: { host: "coralina-store.vercel.app", "sec-fetch-site": "same-origin" } })) === false,
);
ok(
  "x-forwarded-host manda sobre host",
  isCrossSiteWrite(
    request({ headers: { host: "interno.vercel.app", "x-forwarded-host": "coralina-store.vercel.app", origin: "https://coralina-store.vercel.app" } }),
  ) === false,
);

const jsonOk = requestSecurityError(request({ headers: { host: "coralina-store.vercel.app", "content-type": "application/json" } }), {
  requireJson: true,
});
ok("application/json pasa", jsonOk === null);

const jsonCharset = requestSecurityError(
  request({ headers: { host: "coralina-store.vercel.app", "content-type": "application/json; charset=utf-8" } }),
  { requireJson: true },
);
ok("application/json con charset pasa", jsonCharset === null);

const plain = requestSecurityError(request({ headers: { host: "coralina-store.vercel.app", "content-type": "text/plain" } }), {
  requireJson: true,
});
ok("text/plain se rechaza con 415", plain?.status === 415);

const vendor = requestSecurityError(
  request({ headers: { host: "coralina-store.vercel.app", "content-type": "application/merge-patch+json" } }),
  { requireJson: true },
);
ok("application/*+json pasa", vendor === null);

const tooBig = requestSecurityError(
  request({ headers: { host: "coralina-store.vercel.app", "content-type": "application/json", "content-length": "999999" } }),
  { requireJson: true, maxBytes: 1024 },
);
ok("content-length grande se rechaza con 413", tooBig?.status === 413);

const crossSite = requestSecurityError(
  request({ headers: { host: "coralina-store.vercel.app", "content-type": "application/json", "sec-fetch-site": "cross-site" } }),
  { requireJson: true },
);
ok("escritura cross-site se rechaza con 403", crossSite?.status === 403);

console.log(`\nPASS ${pass} · FAIL ${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
