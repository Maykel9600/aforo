# Diseño

Por qué Aforo está hecho así: qué se eligió, qué se descartó y qué cambió por el camino.

## Alcance

Reservas para una red de espacios de trabajo. Hay dos tipos, con problemas de concurrencia distintos:

| Tipo              | Ejemplo                          | Regla                                |
| ----------------- | -------------------------------- | ------------------------------------ |
| Sala exclusiva    | Sala de reuniones, 10:00 a 11:30 | Dos reservas no pueden solaparse     |
| Sesión con plazas | Taller con 20 plazas             | La suma de plazas no supera el aforo |

**Reglas de negocio**

- Cada sede tiene zona horaria, horario de apertura y cierres por mantenimiento.
- Cada sala tiene aforo, equipamiento, duración mínima y máxima, y un margen de limpieza entre reservas.
- Al liberarse un hueco, se ofrece durante 15 minutos a quien espera. Si no responde, pasa al siguiente.
- Se puede cancelar gratis hasta cierta antelación. Tres cancelaciones tardías en 30 días limitan los días de antelación con los que se puede reservar.
- La política vigente se copia en la reserva: cambiarla después no altera las ya hechas.

**Fuera de alcance:** pagos, varias empresas en una instalación, reservas recurrentes, salas combinables y aplicación móvil.

## Enfoques considerados

| Enfoque                                       | A favor                                                                             | En contra                                                                   |
| --------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **API NestJS y SPA con React/Vite (elegido)** | Capas claras, contrato OpenAPI, CSP estricta sin nonces, web servida como estáticos | Sin renderizado en servidor: peor SEO del catálogo                          |
| Next.js completo                              | Renderizado en servidor y un solo despliegue                                        | Mezcla el motor de reservas con el framework web; el worker va aparte igual |
| Next.js y API NestJS                          | SEO y capas separadas                                                               | Dos servidores Node y la sesión repartida, sin que el producto lo necesite  |

El valor está en el motor de reservas, y casi toda la aplicación requiere sesión: el SEO pesa menos que la separación.

## Decisiones de arquitectura

| Decisión                                    | Motivo                                                            | Coste aceptado              |
| ------------------------------------------- | ----------------------------------------------------------------- | --------------------------- |
| Sesión opaca en base de datos, no JWT       | Se revoca al instante; web y API comparten origen                 | Una consulta por petición   |
| pg-boss, no BullMQ                          | La tarea se encola en la misma transacción que la reserva         | Menor rendimiento máximo    |
| Valkey solo para limitar peticiones         | El límite se comparte entre réplicas                              | Un servicio más             |
| Drizzle con migraciones SQL revisadas       | Hacen falta restricciones que un ORM no expresa bien              | Más SQL a mano              |
| Motor en `packages/booking`                 | Lo usan la API y el worker                                        | Un paquete más que compilar |
| OpenAPI generado con Zod, sin decoradores   | Los esquemas que validan son los que documentan                   | Un generador propio         |
| Observabilidad en su propio archivo Compose | Cambia la configuración de la API y el worker; no basta un perfil | Un `-f` más al arrancar     |

El dominio no importa NestJS, Drizzle ni ningún driver: lo impide una [regla de lint](../eslint.config.js).

## Datos

```mermaid
erDiagram
  USERS ||--o{ AUTH_SESSIONS : abre
  USERS ||--o{ VENUE_MEMBERSHIPS : gestiona
  VENUES ||--o{ VENUE_MEMBERSHIPS : tiene
  VENUES ||--o{ OPENING_HOURS : define
  VENUES ||--o{ SPACES : contiene
  SPACES }o--o{ EQUIPMENT : incluye
  SPACES ||--o{ OCCUPANCIES : bloquea
  SPACES ||--o{ EVENTS : acoge
  EVENTS |o--|| OCCUPANCIES : reserva_sala
  OCCUPANCIES |o--o| BOOKINGS : respalda
  EVENTS ||--o{ BOOKINGS : recibe
  USERS ||--o{ BOOKINGS : realiza
  USERS ||--o{ WAITLIST_ENTRIES : espera
  USERS ||--o{ IDEMPOTENCY_KEYS : emite
```

- Los instantes se guardan en `timestamptz` y los horarios de apertura, en hora local de la sede. Las pruebas cubren los dos cambios de hora anuales.
- `audit_log` es de solo inserción: el rol de la aplicación no tiene `UPDATE` ni `DELETE`. Otro rol ejecuta las migraciones.
- Las reservas no se borran, cambian de estado.
- `spaces.layout` guarda medidas y mobiliario en JSON validado. Alimenta la escena 3D y el plano 2D.

## Concurrencia

Reservas, ofertas retenidas, eventos y mantenimiento pasan por la misma tabla. Así una sola restricción cubre todos los cruces:

```sql
ALTER TABLE occupancies ADD CONSTRAINT occupancies_no_overlap
  EXCLUDE USING gist (space_id WITH =, blocked WITH &&)
  WHERE (status = 'active');   -- blocked = tstzrange '[)' con margen de limpieza
```

Una reserva de sala ocurre en una transacción:

1. Se inserta `(user_id, idempotency_key)`. Si ya existe con el mismo contenido, se devuelve la respuesta guardada; con otro, `422`.
2. Se bloquean la persona y después la sala, siempre en ese orden para evitar interbloqueos.
3. Se liberan las retenciones caducadas. Una restricción no puede depender de `now()`, así que no puede ignorarlas sola.
4. Se validan horario, duración y límites de la persona.
5. Se insertan ocupación, reserva, auditoría y tarea de correo.

El bloqueo permite responder de forma ordenada; **la restricción es la garantía**, aunque el código falle. Por eso [integrity.test.ts](../packages/db/test/integrity.test.ts) lanza 200 operaciones a la vez directamente contra la base de datos, sin pasar por el motor.

En los talleres, una actualización condicional suma las plazas y un `CHECK` la respalda. La cancelación y la oferta a quien espera van en la misma transacción. El worker caduca las ofertas, y toda escritura sobre esa sala o taller también lo comprueba, por si el worker está parado.

## Seguridad

Tiene su propio documento: [modelo de amenazas](amenazas.md).

## Web

### Color y movimiento

Cada sede tiene un color (ladrillo, verde y mar) que tiñe la cabecera, sus salas y sus talleres. El amarillo queda para la acción principal.

Solo se animan `transform` y `opacity`, salvo el cambio de color de fondo, y todo se puede interrumpir. Con `prefers-reduced-motion` desaparecen los recorridos.

### Salas en 3D

La sala **se genera desde `spaces.layout`**, no desde un modelo cerrado: cambiar el mobiliario en la base de datos cambia la escena.

- Los muebles se modelan con un [guion de Blender](../apps/web/media/blender/muebles.py): una sola paleta de color y la oclusión ambiental guardada en los vértices. Con las texturas, pesan 299 kB.
- Las sillas se dibujan instanciadas y solo cuando algo cambia. La resolución baja si el equipo no llega, y sin tarjeta gráfica las animaciones no van a cámara lenta: avanzan el tiempo real, con menos fotogramas.
- La portada solo carga la escena en pantallas anchas con ratón. El resto ve imágenes de las mismas salas.
- El plano SVG usa los mismos datos. Es la alternativa sin WebGL y la versión que se maneja con teclado.

**Presupuestos**, comprobados por las pruebas de navegador: JavaScript inicial menor de 200 kB, LCP menor de 2,5 s y CLS menor de 0,05 con un móvil lento simulado; escena menor de 2,5 MB y 100 llamadas de dibujo.

## Lo que cambió al construirlo

- **Modelos sin comprimir con Meshopt ni Draco.** Descomprimirlos exige WebAssembly y abrir la CSP. Se cuantizan y se sirven como `.gltf` con sus archivos sueltos.
- **Respuestas de acceso de al menos 250 ms.** Una diferencia de 1,6 ms revelaba qué cuentas existen.
- **La contraseña se elige desde un enlace por correo**, no al registrarse. Así nadie prepara una cuenta con el correo de otra persona.
- **Una conexión aparte para encolar tareas.** Con el pool compartido, 60 reservas simultáneas tras un reinicio lo agotaban y algunas fallaban.
- **Valkey caído retrasaba a PostgreSQL.** Las búsquedas de DNS del servicio ausente ocupaban los cuatro hilos de Node. Ahora se espera más entre intentos y se mantienen dos conexiones abiertas a la base de datos.
- **Tres problemas que descubrió la prueba de carga:** el worker enviaba un correo cada dos segundos, y las ofertas habrían llegado vencidas; en una avalancha, quien llegaba tarde ocupaba una conexión solo para oír que no; y quedarse sin conexiones daba un `500` en vez de un `503` que invita a reintentar.
- **La letra provisional ocupa lo mismo que la definitiva.** En Windows el cambio de tipografía no se notaba; la CI, en Linux, midió un salto de 0,23 en la portada. Ahora Arial y Roboto se ajustan con `size-adjust`, y las pruebas limitan el salto a 0,05.
- **Caddy se compila en el Dockerfile** con dos dependencias parcheadas: el binario oficial de la 2.11.9 tenía 8 avisos de severidad alta.

## Versiones fijadas a propósito

- **TypeScript 6.0.3**: `typescript-eslint` 8.77 no admite la rama 7.
- **PostgreSQL 18.7**: la 19.0 es la primera versión de su rama.
- **three 0.187.0**: la 0.188.0 se publicó un día antes de fijar versiones.
- **nodemailer 10.6.4**: el 22 de diciembre de 2026 salieron cinco versiones en menos de tres horas. Conviene revisar qué pasó antes de actualizar.
- `pnpm-workspace.yaml` exceptúa del periodo mínimo de antigüedad algunos paquetes recién publicados. Hay que vaciar esa lista al actualizarlos.
