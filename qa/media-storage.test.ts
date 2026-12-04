// Test unitario del almacenamiento de medios y del recorte de URLs. Correr: bun qa/media-storage.test.ts
import { isManagedImageUrl } from "../src/lib/media-storage";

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

console.log("media-storage");

ok("una ruta local de productos es válida", isManagedImageUrl("/uploads/products/abc.webp") === true);
ok(
  "una URL de Vercel Blob es válida",
  isManagedImageUrl("https://coralina-store.public.blob.vercel-storage.com/products/abc.webp") === true,
);
ok("otra ruta local no es válida", isManagedImageUrl("/uploads/otro/abc.webp") === false);
ok("una ruta local que intenta subir de nivel no es válida", isManagedImageUrl("/uploads/products/../../etc/passwd") === true);
ok("un host externo no es válido", isManagedImageUrl("https://cdn.example.com/products/abc.webp") === false);
ok("un host que imita Blob no es válido", isManagedImageUrl("https://blob.vercel-storage.com.evil.example/products/a.webp") === false);
ok("http sin TLS no es válido", isManagedImageUrl("http://coralina-store.public.blob.vercel-storage.com/products/a.webp") === false);
ok("una URL inválida no es válida", isManagedImageUrl("no es una url") === false);
ok("una cadena vacía no es válida", isManagedImageUrl("") === false);

console.log(`\nPASS ${pass} · FAIL ${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
