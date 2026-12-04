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

- Rate limit y login throttle en memoria: por instancia, no distribuidos.
- Sin CSP con nonce.
- Cambiar la clave de un usuario no invalida al instante las sesiones ya emitidas.
- Sin verificacion de correo: el registro exige intervencion humana si el correo ya tiene historial de invitado.
- Sin 2FA.
- Sin WAF propio (se depende de Vercel).

Estos limites estan anotados en el README y en `docs/engineering/ESTADO_ORQUESTACION.md`.
