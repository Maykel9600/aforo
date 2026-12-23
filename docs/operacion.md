# Operación

Los procedimientos de copia, recuperación, rotación y reintento se han ensayado en un entorno desechable. El despliegue con dominio y certificado **no** se ha probado: hace falta un servidor.

En los ejemplos, `docker compose` usa solo `compose.yaml`. Si arrancaste con más archivos, repite los mismos `-f`.

## Desplegar

Un servidor con Docker basta. El dominio debe apuntar a él, con los puertos 80 y 443 abiertos.

1. `node scripts/init-env.mjs` crea `.env` con secretos aleatorios.
2. En `.env`, cambia:

   | Variable                  | Valor                                                                   |
   | ------------------------- | ----------------------------------------------------------------------- |
   | `SITE_ADDRESS`            | `reservas.tudominio.com`; Caddy pide y renueva el certificado           |
   | `PUBLIC_ORIGIN`           | `https://reservas.tudominio.com`, sin barra final                       |
   | `HTTP_PORT`, `HTTPS_PORT` | `80` y `443`                                                            |
   | `SMTP_URL`, `MAIL_FROM`   | Los de tu proveedor de correo. Sin correo nadie puede elegir contraseña |
   | `SEED_PASSWORD`           | Vacía                                                                   |

3. `docker compose up --build --wait`. Las migraciones terminan antes de que arranque la API.
4. `BASE_URL=https://reservas.tudominio.com node scripts/smoke.mjs` lo comprueba desde fuera.

**Primera persona con administración.** Que se registre como cualquiera, y después:

```sh
docker compose exec db psql -U aforo_owner aforo -c "UPDATE users SET role = 'admin' WHERE lower(email) = 'persona@tudominio.com'"
```

**Actualizar.** Haz una copia, cambia a la versión nueva y repite el paso 3. Hay unos segundos de corte. Las migraciones solo avanzan: para volver atrás, despliega la versión anterior y, si no es compatible con el esquema nuevo, recupera la copia.

**Más de una API.** Sesiones, límites y colas ya están fuera del proceso, así que admite réplicas. Cada una abre hasta 10 conexiones a PostgreSQL, además de las de la cola; el máximo inicial del servidor es 100.

## Copias de seguridad

```sh
node scripts/backup.mjs          # las deja en backups/
```

Hace la copia, la restaura en una base vacía y compara todas las tablas. Si no coinciden, termina con error. Prográmala a diario y llévala fuera del servidor: contiene datos personales.

### Recuperar en un servidor vacío

Con el código y el `.env` en su sitio. No lo hagas sobre una base con datos.

```sh
docker compose up --wait db
docker compose cp backups/aforo-FECHA.dump db:/tmp/aforo.dump
docker compose exec db createuser -U aforo_owner aforo_app
docker compose exec db pg_restore -U aforo_owner -d aforo --exit-on-error --single-transaction /tmp/aforo.dump
docker compose exec db rm /tmp/aforo.dump
docker compose up --build --wait
```

Se pierde lo ocurrido desde la última copia. Si no es aceptable, hace falta archivado continuo (WAL), que aquí no está montado.

## Rotar claves

| Clave               | Cómo                                                                                                   | Efecto                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| `APP_DB_PASSWORD`   | Cámbiala en `.env` y `docker compose up --wait`; la migración actualiza el rol                         | Reinicio de API y worker                           |
| `CACHE_PASSWORD`    | Igual                                                                                                  | Además, los contadores de límites empiezan de cero |
| `POSTGRES_PASSWORD` | Primero `ALTER ROLE aforo_owner PASSWORD '…'` con `psql`; después, `.env` y `docker compose up --wait` | Solo afecta a las migraciones                      |

Usa valores hexadecimales (`openssl rand -hex 24`): van dentro de una URL.

Para cerrar **todas las sesiones**, si sospechas de un robo:

```sh
docker compose exec db psql -U aforo_owner aforo -c "UPDATE auth_sessions SET revoked_at = now() WHERE revoked_at IS NULL"
```

## Observabilidad

```sh
docker compose -f compose.yaml -f compose.dev.yaml -f compose.observability.yaml up --build --wait
```

Grafana queda en <http://localhost:3000>, solo desde el propio equipo; usuario `admin` y `GRAFANA_PASSWORD` de `.env`. Cada línea del registro lleva `traceId`: búscalo en Grafana, en Explore → Tempo, para ver la petición, su SQL y el correo que provocó.

Con mucho tráfico, baja `TRACE_SAMPLE_RATIO` (por ejemplo, `0.1`).

Las alertas se ven en Prometheus y Grafana, pero **no se envían a nadie**: falta conectar Alertmanager o las notificaciones de Grafana a tu correo o chat.

## Alertas

### ServicioCaido

La API o el worker no responden. `docker compose ps` y `docker compose logs --tail 100 api worker`. Si el proceso termina, Docker lo reinicia; si lo hace sin parar, la causa suele estar en la primera línea del registro (configuración o base de datos). Sin worker se puede reservar, pero no salen correos ni avanza la lista de espera.

### ErroresInternos

Más del 1 % de las respuestas son 5xx. Un `503` con código `unavailable` indica que falta la base de datos o Valkey; mira `/api/health/ready`. Un `500` es un fallo del código: busca `"level":50` en el registro y sigue su `traceId`.

### ApiLenta

El 5 % de las peticiones tarda más de 0,5 s. En Grafana, compara rutas y mira si hay peticiones esperando conexión. Es normal durante unos segundos tras arrancar o cuando mucha gente pide lo mismo a la vez.

### ConexionesAgotadas

Hay peticiones esperando una conexión. Busca qué las retiene:

```sh
docker compose exec db psql -U aforo_owner aforo -c "SELECT pid, state, wait_event_type, now() - xact_start AS lleva, left(query, 80) AS consulta FROM pg_stat_activity WHERE datname = 'aforo' AND xact_start IS NOT NULL ORDER BY xact_start"
```

### LimiteDePeticionesSinContador

Valkey no responde. **Nadie puede iniciar sesión**, a propósito: sin contador no se podrían frenar los ataques. Las sesiones abiertas y las reservas siguen. `docker compose restart cache`; no guarda nada que se pueda perder.

### TareasFallidas

Una tarea agotó sus cinco reintentos, casi siempre por el correo. Consulta el motivo:

```sh
docker compose exec db psql -U aforo_owner aforo -c "SELECT id, name, created_on, output->>'message' AS error FROM pgboss.job WHERE state = 'failed'"
```

Resuelto el problema, reinténtalas. Ojo: puede llegar un aviso que ya no interese.

```sh
docker compose exec db psql -U aforo_owner aforo -c "UPDATE pgboss.job SET state = 'retry', retry_limit = retry_limit + 1, completed_on = NULL, start_after = now() WHERE state = 'failed'"
```

### ColaAtascada

Hay tareas esperando más de 3 minutos. Importa porque una oferta vence en 15. Comprueba que el worker está en marcha y que el servidor de correo responde. Las ofertas salen antes que los demás avisos.

## Desarrollo

Si después de cambiar dependencias las pruebas fallan con errores raros de inyección (`can't resolve dependencies`), borra la caché de Vitest con `npx vitest --clearCache` dentro del paquete.
