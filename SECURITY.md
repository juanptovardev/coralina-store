# Seguridad

## Como reportar

Escribe a la persona duena del proyecto con:

- que componente se ve afectado (ruta, API, pantalla),
- que ocurre (pasos para reproducir),
- impacto esperado,
- version o commit si lo conoces.

No abras issues publicos con un detalle explotable.

## Que proteger

- **Secretos**: `CORALINA_SESSION_SECRET`, `CORALINA_ADMIN_PASSWORD`,
  `DATABASE_URL` y las credenciales de Neon. Nunca en git, nunca en el cliente.
- **Cuentas del equipo**: `admin@coralina-store.com` y
  `asesor@coralina-store.com`. Cambiar clave de inmediato si se comparten.
- **Datos de clientes**: correo, telefono, direccion. No se usan para pruebas.

## Modelo de sesion

- Cookie de sesion con rol firmado por HMAC usando `CORALINA_SESSION_SECRET`.
- El token es `<rol>.<expiracion unix>.<hmac>`. Admin y asesor duran 12 horas, cliente 30 dias.
- Sin secreto, produccion no autentica (fail-closed): 401. No existe bandera para aceptar cookies sin firmar.
- En produccion, cada peticion revalida contra la tabla de usuarios: cuenta activa y rol igual al del token.
- El rol se lee de la cuenta en la base y se refleja en la cookie firmada al login.
- La identidad del cliente en `/mi-cuenta` va en una cookie firmada aparte.
- Logout limpia las cookies.

## Controles que ya existen

- Reautenticacion con clave de admin + `timingSafeEqual` para acciones destructivas.
- Rate limit global por IP (y throttle por email en login).
- Magic bytes en uploads de imagen y conversion a WebP en el servidor.
- Origen y tipo de contenido obligatorios en toda escritura (`src/lib/request-security.ts`): se rechaza `Sec-Fetch-Site: cross-site` y se exige `application/json`. CORS no se abre en ningun endpoint.
- Validacion de tipos y longitudes en el checkout antes de tocar la base.
- Un checkout anonimo nunca sobrescribe la ficha de un cliente existente.
- Guards de admin en las rutas de mutacion de usuarios: no auto-borrado,
  no borrar el ultimo admin, no borrar cuentas con pedidos.
- Idempotencia en el endpoint publico de pedidos, ligada al correo del cliente.

## Limites conocidos

- Rate limit y login throttle comparten contador en Postgres; si la base no responde, el
  sistema degrada a memoria por instancia y lo registra en consola (fail-open acotado).
- CSP con nonce por respuesta y `strict-dynamic`; no hay reporte de violaciones (no se
  envia a un colector externo).
- Cambiar la clave invalida las sesiones al instante porque el token lleva la version de
  sesion; no existe tabla de sesiones individuales revocables una por una.
- Verificacion de correo obligatoria para cuentas nuevas; las cuentas anteriores sin fila
  de estado se consideran verificadas. Si la consulta de estado falla, el login continua.
- 2FA TOTP disponible para admin y asesor; es opcional y se gestiona desde Personas.
- Sin WAF propio (se depende de Vercel).
- `npm audit` reporta 6 avisos (5 moderados, 1 alto) en dependencias transitivas de
  `drizzle-kit` y `next`. Corregirlos exige cambios major (Next 16 y drizzle-kit) que
  romperian la app; se revisan en una ronda aparte.

Estos limites estan anotados en el README y en `docs/engineering/ESTADO_ORQUESTACION.md`.
