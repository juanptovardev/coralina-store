# Estado de orquestacion (append-only)

## 2026-11-23 - Balance general

**Codigo: listo. Negocio: vacio.**

Lo desplegado funciona y esta verificado en produccion: autenticacion por cuenta,
registro de clientes, panel de cliente, gestion de cuentas, dashboard con metricas
en hora de Bogota, tienda publica con precios correctos y el anti-slop aplicado.

Lo que falta no es codigo de producto: es carga de catalogo y las decisiones de
negocio que dependen de la duena (pago con tarjeta, devoluciones, avisos, respaldos).

### Verificado al 2026-11-23

- HEAD `671741d`, `main` sincronizado con origin, arbol limpio salvo `docs/design-system/`.
- Deploys recientes: READY (`671741d`, `0c002cf`, `506edd7`). Sin fallos recientes.
- Produccion: `/` 200, `/coleccion` 200, `/login` 200, login admin 200,
  `/admin/diseno` 200 (0 apariciones de `/catalogo`), `/catalogo` 404.
- `npx tsc --noEmit` 0; `bun qa/design-links.test.ts` 35 pass / 0 fail; `npm run build` 0.
- Base en produccion: catalogo y layouts vacios. `users` = 2. `customers` = 1 (huerfano).
  `audit_log` = 32 (ruido de pruebas).

### Deuda abierta (ordenada por impacto de negocio)

| Area | Deuda | Bloquea vender |
| --- | --- | --- |
| Catalogo | 0 productos, 0 categorias, 0 layout | Si |
| Pagos | Referencia manual, Bold pendiente | Si |
| Devoluciones | No existe flujo (Ley 1480 Colombia) | Si |
| Avisos | Sin correo ni WhatsApp al cliente | No, pero duele |
| Datos | Sin migraciones versionadas en `drizzle/` | No |
| Datos | Archivo a 24 h on-request, sin cron | No |
| Datos | Export de auditoria corta en 400 filas | No |
| Ops | Uploads en filesystem efimero | Si hay fotos subidas |
| Seguridad | Rate limit y throttle en memoria | No |
| Seguridad | Sin CSP con nonce | No |
| Seguridad | Sin 2FA | No |

## 2026-11-23 - Limpieza del workspace

Hecho:

- Archivado `_archive/2026-11-23/coralina-v1-a-v5-src-2026-11-23.zip`
  (450 archivos, 20,36 MB, verificado re-extrayendo): fuente de v1 a v5,
  dumps `app_db.sql`, `coralina_v4.sql`, `coralina_v5.sql`, el zip
  `coralina-store-development-plan.zip`, capturas de `_verify`,
  y `axe-tmp.png` huerfano de uploads.
- Borradas `v1`, `v2`, `v3`, `v4`, `v5` (incluye `node_modules` duplicados), `_verify`,
  `_backups`, y el residuo del template `nextjs-postgresql-template` en la raiz
  (`src`, `node_modules`, `.next`, `package.json`, `package-lock.json`, `tsconfig.json`,
  `next.config.ts`, `next-env.d.ts`, `postcss.config.mjs`, `eslint.config.mjs`,
  `drizzle.config.json`, `.env` vacio).
- Borrados 42 PNGs de capturas viejas en la raiz, logs (`build-r32.log`, `suite-run2.log`,
  `v6-server.log`, `vd.err`, `vd.out`) y `tsconfig.tsbuildinfo`.
- Espacio liberado: ~2.330 MB.

Queda en la raiz: `v6` (unico proyecto), `_archive`, `scripts`, `.opencode`,
`.playwright-mcp`, `AGENTS.md`, `README.md`.

Restaurar cualquier version borrada:

```powershell
Expand-Archive "_archive\2026-11-23\coralina-v1-a-v5-src-2026-11-23.zip" -DestinationPath "<carpeta>"
```

## 2026-11-23 - v6 a enterprise

- Raiz de `scripts/` ordenada: one-off movidos a `scripts/oneoff/`
  (`_f4-create-user.mjs`, `_t4-migrate.mjs`).
- `npm test` descubre `qa/*.test.ts` con `scripts/test-all.mjs` (17 archivos, antes 10).
- `npm run verify` = typecheck + test + build.
- `.env.example` completo con las 11 variables que el codigo lee.
- `README.md` reescrito, `SECURITY.md`, `CHANGELOG.md`, `.editorconfig`, `.nvmrc`.
- `docs/engineering/`, `docs/adr/`, `tools/verifications/` creados.
- Logs y `tsconfig.tsbuildinfo` sueltos dentro de `v6` borrados.

## 2026-11-24 - Media pipeline y endurecimiento de endpoints

- Pipeline de imagenes: `src/app/api/admin/uploads/route.ts` valida magic bytes, limita a
  5 MB y convierte a WebP en el servidor (`src/lib/image-optimize.ts`: corrige EXIF,
  limita pixeles, maximo 2200 px, calidad 82). El navegador ya no decide el formato final.
- Almacenamiento: `src/lib/media-storage.ts` usa Vercel Blob si existe
  `BLOB_READ_WRITE_TOKEN` y el disco local solo como respaldo de desarrollo. Sin Blob en
  produccion las imagenes se pierden en cada redespliegue. **Falta crear el Blob store
  y setear la variable en Vercel.**
- Sesiones: el token ahora es `<rol>.<expiracion>.<hmac>` (admin y asesor 12 h, cliente
  30 dias). Produccion nunca acepta cookies sin firmar y revalida cuenta activa y rol
  contra la base en cada peticion. Cambiar la clave no invalida al instante las sesiones
  ya emitidas (deuda declarada).
- Escrituras protegidas: `src/lib/request-security.ts` exige origen valido y
  `application/json` en toda escritura, rechaza `Sec-Fetch-Site: cross-site` y corta por
  `Content-Length`. CORS sigue sin abrirse en ningun endpoint.
- Formularios: el checkout valida tipos y longitudes antes de tocar la base
  (`src/lib/validate-checkout.ts`), no sobrescribe la ficha de un cliente existente y la
  clave de idempotencia queda ligada al correo del cliente.
- Registro: un correo que ya tiene historial de invitado exige validacion humana antes
  de crear la cuenta, para no exponer datos de otra persona.
- `GET /api/admin/users` queda restringido a admin.
- Pruebas: 21 archivos en `qa/`, 65 asserts nuevos de seguridad (request-security 12,
  session-sign 21, validate-checkout 23, media-storage 9).
- Almacenamiento de media: Vercel Blob activo en produccion (store `coralina-media`,
  `BLOB_READ_WRITE_TOKEN` ya presente en el env) y respaldo durable en la tabla
  `media_assets` de Postgres cuando el token no existe. Verificado en produccion: un JPG
  de 2.529.620 B subio por el panel y quedo como WebP de 221.118 B (91 % de ahorro),
  2200 x 1228 px, servido por CDN con cache publico.

## 2026-12-04 - Deuda de seguridad cerrada

- Sesiones revocables: `users.session_version` viaja en el token y se compara en cada
  peticion; reset de clave, cambio de rol y activacion o desactivacion incrementan la
  version. Verificado en produccion: con la cookie vieja la API responde 401 y el panel
  redirige a /login.
- Rate limit compartido en Postgres (`rate_limits`) con cache de 1 s y caida a memoria
  avisada. Verificado: 45 peticiones seguidas al carrito dieron 30 permitidas y 15 con 429.
- 2FA TOTP para admin y asesor, enrolado desde Personas con secreto, URL `otpauth` y
  confirmacion por codigo. Sin codigo el login responde `totp_required`.
- Verificacion de correo: el registro responde 202, no emite sesion y envia un enlace de
  un solo uso (24 h). `/verify-email` confirma y emite la sesion; sin `RESEND_API_KEY` el
  enlace se devuelve para uso manual.
- CSP con nonce por respuesta; los scripts propios cargan por `'self'` y todo script inline
  exige nonce. Se probo `'strict-dynamic'` y se descarto porque bloqueaba los chunks de las
  paginas estaticas. El CSP de `next.config.ts` se elimino
  para no duplicar cabeceras. Verificado con navegador real: la tienda y el panel cargan
  sin errores de consola.
- Riesgo aceptado: `npm audit` deja 6 avisos transitivos (5 moderados, 1 alto) que exigen
  Next 16 y drizzle-kit major. No se fuerzan para no romper la app.
- Deuda menor anotada: las rutas administrativas que llaman `getActor()` sin catch
  responden 500 (fail-closed) ante una sesion revocada, en vez de 401.
