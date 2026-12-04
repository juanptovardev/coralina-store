# Changelog

Formato basado en Keep a Changelog. Versionado semantico una vez exista release publico.

## 0.8.0 - 2026-12-04 (sin release publico)

### Added

- Sesiones revocables por version: cambiar clave, rol o estado invalida al instante las
  sesiones emitidas (`users.session_version`).
- Rate limit compartido en Postgres (`rate_limits`), con cache de 1 s y caida a memoria
  avisada si la base falla. El limite de 30 por minuto ahora es real entre instancias.
- Segundo factor TOTP para admin y asesor, con enrolado y desactivacion desde Personas.
- Verificacion de correo con token de un solo uso (hash SHA-256, 24 h) y pagina
  `/verify-email`; envio por Resend si existe `RESEND_API_KEY`.
- CSP con nonce por respuesta y `strict-dynamic`; el CSP deja de permitir scripts inline
  sin nonce.

### Changed

- El registro ya no inicia sesion: responde 202 y exige confirmar el correo.
- `rateLimit()` y `checkLoginThrottle()` son asincronas y escriben en el contador compartido.

### Fixed

- Tres llamadas al limitador sin `await` que lo dejaban inactivo.
- Una sesion revocada devolvia 500 en las APIs administrativas y en el layout del panel;
  ahora responde 401 y redirige a /login.

## 0.7.0 - 2026-11-24 (sin release publico)

### Added

- Conversion a WebP en el servidor para toda imagen que sube el admin: se corrige el
  EXIF, se limitan los pixeles, se reescala a maximo 2200 px y se guarda en calidad 82.
  El endpoint responde tamano final, original y porcentaje de ahorro.
- Vercel Blob como almacenamiento de imagenes (`BLOB_READ_WRITE_TOKEN`, ya configurado en
  produccion con el store `coralina-media`) y, cuando esa variable no existe, la tabla
  `media_assets` de Postgres, para que las fotos no se pierdan en cada redespliegue.
- Guardas de seguridad en las escrituras: origen valido, `application/json` obligatorio,
  `Sec-Fetch-Site: cross-site` rechazado y corte por `Content-Length`.
- Validacion de tipos y longitudes del checkout antes de tocar la base.
- 65 pruebas nuevas de seguridad en `qa/` (request-security, session-sign,
  validate-checkout, media-storage).

### Changed

- La sesion ahora caduca: token `<rol>.<expiracion>.<hmac>`, 12 horas para admin y
  asesor, 30 dias para cliente. En produccion se revalida la cuenta activa y su rol en
  cada peticion y no existe forma de aceptar cookies sin firmar.
- Un checkout anonimo ya no sobrescribe la ficha de un cliente existente.
- La clave de idempotencia del pedido queda ligada al correo del cliente.
- Registrar un correo que ya tiene historial de invitado exige validacion humana.
- `GET /api/admin/users` queda restringido a admin.

### Removed

- La bandera `CORALINA_ALLOW_UNSIGNED` dejo de existir.

### Fixed

- El recorte de imagenes huerfanas ahora reconoce referencias en Vercel Blob.

## 0.6.0 - 2026-11-23 (sin release publico)

### Added

- Registro publico de clientes (`/register`, `POST /api/register`) con rol `cliente`.
- Panel de cliente `/mi-cuenta`: perfil, mis pedidos con detalle, cambiar clave,
  repetir pedido al carrito.
- Gestion de cuentas en admin (`/admin/usuarios` = "Cuentas"): listar, crear, editar,
  resetear clave, activar/desactivar, eliminar, con guards (no auto-borrado, ultimo admin,
  cuentas con pedidos).
- Identidad de sesion firmada para los self-guards del panel de cuentas.
- Cortes de dia y de mes en hora de Bogota en las metricas del dashboard.
- `docs/design-system/` (direccion, memoria del agente, guia de contenido visual,
  `tokens.css`, ejemplo de home).
- `docs/plantilla-carga-catalogo.md` en lenguaje llano y plantillas CSV en `docs/hoja-carga/`.
- `docs/engineering/`, `docs/adr/`, `tools/verifications/`, `SECURITY.md`, `CHANGELOG.md`.
- `scripts/test-all.mjs`: descubre y corre todos los `qa/*.test.ts`.
- `scripts/oneoff/`: scripts one-off fuera de la raiz del proyecto.

### Changed

- Login solo con correo y clave. El rol se toma de la cuenta. Se elimino el selector de rol (T1).
- Precios en COP correctos (antes se mostraban 100x por formatear centimos como CLP).
- Umbral de envio gratis unico: `FREE_SHIPPING_CENTS` ($250.000 COP).
- `resolveHref` es el unico traductor de destinos (tienda y preview del editor).
- Checklist de publicacion valida destinos reales con limite de ruta (no acepta `/coleccion-mal`).
- Footer de la tienda en Colombia, sin enlaces sociales muertos.
- Pase anti-slop de dashboard y tienda: sin datos inventados, sin ratings falsos,
  sin em dash en el copy visible, CTAs especificos.
- `npm test` ahora corre los 17 archivos `qa/*.test.ts`, no 10.
- `npm run verify`: typecheck + test + build en un comando.

### Removed

- Selector de rol y clave de admin compartida en el login.
- Ratings y testimonios fabricados en la home y el banner.
- Promo "Combo Marea" en los anuncios (no existia en la base).
- Newsletter que prometia 10% OFF sin backend.
- Rutas de `/catalogo` en el codigo: la ruta real es `/coleccion`.
- Versiones v1 a v5 del proyecto y material residual del workspace.

### Fixed

- Error boundary de `/admin` con base vacia (`getActiveLayout()` sobre 0 filas).
- Mojibake en textos del admin.
- Login bloquea usuarios desactivados.
- Botones por defecto del home apuntaban a `/catalogo` (404).
