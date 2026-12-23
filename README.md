# Aforo

[![CI](https://github.com/Maykel9600/aforo/actions/workflows/ci.yml/badge.svg)](https://github.com/Maykel9600/aforo/actions/workflows/ci.yml)

Reserva de salas y talleres en la que no se puede vender dos veces lo mismo: aunque 200 personas pidan la misma hora a la vez, solo una se la lleva. Aplicación completa, con API, web con salas en 3D, lista de espera, correos y observabilidad.

**TypeScript · NestJS · PostgreSQL · React · Three.js · Docker · OpenTelemetry**

![Portada: buscador y sala en 3D que cambia con la ciudad y la distribución](docs/capturas/portada.webp)

|                                                                                   |                                                                |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| ![Ficha de una sala, con visor 3D y distribuciones](docs/capturas/sala-3d.webp)   | ![Listado de salas con filtros](docs/capturas/salas.webp)      |
| **Cada sala se genera en 3D** desde sus datos: medidas, muebles y distribuciones. | **Filtros en la dirección**: cada búsqueda se puede compartir. |

> Proyecto de demostración: las sedes, las personas y las reservas son inventadas.

## Qué mirar primero

| Si te interesa | Empieza por                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Concurrencia   | [El motor](packages/booking/src/engine.ts), [la restricción en PostgreSQL](packages/db/migrations) y [las pruebas que intentan romperlo](packages/booking/test/concurrency.test.ts) |
| Seguridad      | [Modelo de amenazas](docs/amenazas.md) y [la prueba que recorre cada endpoint con cada perfil](apps/api/test/access-matrix.test.ts)                                                 |
| Frontend y 3D  | [La escena](apps/web/src/scene), [los muebles hechos con código en Blender](apps/web/media/blender/muebles.py) y [los límites de peso y velocidad](apps/web/e2e/medidas.spec.ts)    |
| Operación      | [Guía de despliegue, copias y alertas](docs/operacion.md) y [la CI](.github/workflows/ci.yml)                                                                                       |
| Decisiones     | [Diseño](docs/diseno.md): qué se descartó, por qué y qué cambió al construirlo                                                                                                      |
| API            | [OpenAPI](docs/openapi.json) y una [colección de Bruno](bruno) que se puede ejecutar                                                                                                |

**In English:** a full-stack booking platform for meeting rooms and workshops. PostgreSQL exclusion constraints, ordered locks and idempotency keys guarantee no double bookings under concurrent load. It includes role-based access, a waitlist, a React and Three.js frontend, tracing, alerts and load tests. Code identifiers are in English; docs and comments are in Spanish.

## Arranque

Requisitos: Docker con Compose y Node 24.

```sh
git clone https://github.com/Maykel9600/aforo.git && cd aforo
node scripts/init-env.mjs     # crea .env con secretos aleatorios
docker compose -f compose.yaml -f compose.dev.yaml up --build --wait
docker compose run --rm -e ALLOW_SEED=true migrate node dist/cli/seed.js
```

- Aplicación: <http://localhost:8080>
- Correos enviados: <http://localhost:8025>
- PostgreSQL: `127.0.0.1:5433`

La última orden crea los datos de ejemplo: 3 sedes, 7 salas y 28 usuarios, siempre los mismos. Con ellos puedes comprobar el sistema desde fuera:

```sh
node scripts/smoke.mjs        # servicio, web y cabeceras
node scripts/e2e-identity.mjs # registro, correo, entrada y salida
node scripts/e2e-bookings.mjs # competencia por una sala, lista de espera y avisos
node scripts/api-collection.mjs # las 17 peticiones de la colección de Bruno
```

Las cuentas `admin@example.test` y `gestion.madrid-imprenta@example.test`, entre otras, usan la contraseña `SEED_PASSWORD` de tu `.env`.

Para parar: `docker compose -f compose.yaml -f compose.dev.yaml down`. Añade `--volumes` solo si quieres borrar también los datos.

`compose.yaml` por sí solo es la configuración de producción. Los pasos para desplegar están en [docs/operacion.md](docs/operacion.md); no cargues ahí los datos de ejemplo.

## Arquitectura

```mermaid
flowchart LR
  N[Navegador] -->|HTTPS| C[Caddy: TLS, web estática, cabeceras]
  C -->|/api| A[API NestJS]
  A --> P[(PostgreSQL: datos y cola)]
  A --> V[(Valkey: límites de peticiones)]
  W[Worker: correo y ofertas] --> P
  W --> M[SMTP]
  A & W -.->|opcional| O[Prometheus · Tempo · Grafana]
```

Qué ocurre cuando dos personas quieren la misma sala:

```mermaid
sequenceDiagram
  actor A as Ana
  actor B as Bruno
  participant API
  participant BD as PostgreSQL
  A->>API: Reservar (clave a1)
  B->>API: Reservar (clave b1)
  API->>BD: Ana: clave, bloqueo de persona y sala
  API->>BD: Bruno: clave, bloqueo de persona
  Note over BD: Bruno espera la sala
  API->>BD: Ana: reserva + auditoría + correo, en una transacción
  API-->>A: 201
  Note over BD: Bruno obtiene el bloqueo y ve la sala ocupada
  API-->>B: 409 y huecos cercanos
  A->>API: Se corta la red y reintenta (clave a1)
  API-->>A: 201, la misma reserva
```

## Comprobaciones

```sh
npx pnpm@12.30.1 install     # o "pnpm", si ya lo tienes instalado
npx pnpm@12.30.1 check       # tipos, pruebas, build, lint y formato
./scripts/scan-source.sh     # secretos y dependencias
./scripts/scan-images.sh     # vulnerabilidades en las imágenes
```

Las pruebas de integración usan un PostgreSQL real en Docker. Las de navegador necesitan la aplicación arrancada con los datos de ejemplo:

```sh
cd apps/web
npx playwright install --only-shell chromium
npx playwright test
```

Recorren reservas, gestión y 3D, pasan axe en las 20 pantallas (escritorio y móvil) y miden peso, LCP y saltos de diseño con un móvil lento simulado.

> En Windows, clona en una ruta corta: algunos ejecutables de `node_modules` superan los 260 caracteres si la carpeta es muy profunda.

## Estructura

| Carpeta              | Contenido                                      |
| -------------------- | ---------------------------------------------- |
| `apps/api`           | API NestJS                                     |
| `apps/worker`        | Tareas en segundo plano                        |
| `apps/web`           | React y Vite                                   |
| `packages/booking`   | Motor de reservas, compartido por API y worker |
| `packages/contracts` | Esquemas compartidos (Zod)                     |
| `packages/db`        | Esquema, migraciones y seed                    |
| `packages/telemetry` | Métricas y trazas                              |
| `infra`              | Caddy, k6 y observabilidad                     |
| `scripts`            | Arranque, comprobaciones, carga y copias       |

## Garantías que ya ofrece la base de datos

- Dos ocupaciones activas de una sala no pueden solaparse, margen de limpieza incluido.
- Las plazas de un evento no pueden superar su aforo.
- El rol de la aplicación no puede modificar la auditoría, borrar reservas ni alterar el esquema.

Se comprueban en [integrity.test.ts](packages/db/test/integrity.test.ts), también con 200 operaciones simultáneas.

## Motor de reservas

Cómo se evita vender dos veces lo mismo, de fuera adentro:

1. **Clave de idempotencia** obligatoria: repetir una petición devuelve la misma reserva.
2. **Bloqueos en un orden fijo** (persona, evento, sala): los límites se cuentan bien y cada rechazo explica su motivo.
3. **Restricciones de PostgreSQL**: aunque fallara todo lo anterior, la base de datos rechaza el solape o el exceso de aforo.

Al liberarse un hueco, la misma transacción se lo ofrece a quien espera durante 15 minutos; nadie puede adelantarse. El worker pasa el turno cuando la oferta vence, y cualquier escritura posterior sobre esa sala o evento también lo comprueba.

[concurrency.test.ts](packages/booking/test/concurrency.test.ts) lanza cientos de operaciones aleatorias en paralelo y, tras cada tanda, comprueba [los invariantes](packages/booking/test/support/invariants.ts) directamente en la base de datos.

### Decisiones discutibles

- En un taller se ofrece el hueco al primero de la cola **cuya petición quepa**. Quien pide 3 plazas puede esperar más que quien pide 1; a cambio, no quedan plazas vacías.
- Las escrituras sobre una misma sala van de una en una. Salas distintas no se estorban.
- Un aviso puede llegar repetido si el worker cae justo después de enviarlo: se prefiere a que no llegue.
- Antes de ponerse a la cola de un bloqueo se mira si lo pedido ya está cogido. Esa mirada solo sirve para decir que no; un sí siempre pasa por los bloqueos y las restricciones.

## Web

- **Dirección como estado**: filtros, día y hora elegidos viven en la URL. Se pueden compartir, y al entrar se vuelve a la misma hora.
- **Reintentos seguros**: si se corta la red, el botón repite con la misma clave de idempotencia y no se duplica nada.
- **Horas de la sede**, no las del navegador, con aviso cuando son distintas.
- **3D con los datos de la sala**: medidas, muebles y distribuciones salen de la API. La escena se descarga al acercarse a ella, solo dibuja cuando algo cambia y baja la resolución si el equipo no llega.
- **Alternativa en plano** (SVG) sin WebGL o si la tarjeta gráfica falla. También se puede elegir.
- **CSP sin excepciones**: ni `unsafe-inline`, ni `blob:`, ni WebAssembly.

Medido en Docker local con un móvil simulado (4G lento, CPU cuatro veces más lenta). LCP es el peor de tres pasadas; CLS, el peor con las letras de Windows, Linux y Android:

| Pantalla | JavaScript inicial | LCP   | CLS   |
| -------- | ------------------ | ----- | ----- |
| Portada  | 129 kB             | 1,9 s | 0,037 |
| Salas    | 131 kB             | 2,3 s | 0,002 |
| Sala     | 137 kB             | 2,4 s | 0,002 |
| Talleres | 132 kB             | 2,3 s | 0,025 |

La aplicación se dibuja en el navegador, sin renderizado en servidor: a cambio de una puesta en marcha más simple, los buscadores y las conexiones muy lentas salen peor parados.

### Fotos y modelos

Las fotos tienen licencia CC0; autoría y origen en `apps/web/media/photos.json` y en la página de créditos. Los muebles 3D son propios. Las versiones optimizadas están en el repositorio. Para regenerarlas, desde `apps/web`:

```sh
npm run assets:photos   # necesita los originales en media/originals
npm run assets:models   # modela los muebles; necesita Blender 5.3
npm run assets:renders  # fotografía cada sala 3D; necesita la web en marcha
```

## Identidad y permisos

- La contraseña se elige desde un enlace enviado por correo, de un solo uso. Nadie puede preparar una cuenta con el correo de otra persona.
- Sesiones revocables: 256 bits aleatorios en una cookie `__Host-`, y solo su hash en la base de datos.
- Tres accesos: miembro, gestor de sus sedes y administración. Las reglas están en [policies.ts](apps/api/src/access/domain/policies.ts).
- [access-matrix.test.ts](apps/api/test/access-matrix.test.ts) prueba cada endpoint con cada perfil, y falla si se añade uno sin decidir su acceso.

Toda escritura exige la cabecera `Origin` de la aplicación, también desde `curl` o Postman.

### Riesgos conocidos

- Quien use muchas IP puede agotar los 50 intentos por hora de una cuenta y bloquear su acceso durante ese tiempo.
- No hay segundo factor.
- Si Valkey se cae, no se puede iniciar sesión hasta que vuelva: es deliberado.

La lista completa, con los controles y dónde se comprueba cada uno, está en [docs/amenazas.md](docs/amenazas.md).

## Pruebas de carga

```sh
node scripts/load.mjs          # uso normal, reservas y avalancha
node scripts/load.mjs limite   # consultas cada vez más rápidas
```

Usan k6 contra un entorno propio que se borra al terminar, con 57 salas, 1.000 usuarios y 100.000 reservas pasadas. Después comprueban en la base de datos que no hay solapes ni plazas de más, con las mismas reglas que las pruebas de concurrencia.

Durante 45 segundos llegan 300 consultas y 40 intentos de reserva por segundo. A mitad, 200 personas piden a la vez la misma sala y una plaza en el mismo taller de 20:

| Momento                        | Mediana | p95    | p99    |
| ------------------------------ | ------- | ------ | ------ |
| Consultas                      | 2 ms    | 8 ms   | 33 ms  |
| Reservas                       | 12 ms   | 36 ms  | 73 ms  |
| Primeros 5 s, recién arrancada | 12 ms   | 291 ms | 357 ms |
| Los 5 s de la avalancha        | 70 ms   | 729 ms | 1,3 s  |

**Resultado: una sala vendida, 20 plazas vendidas, ningún error** en 17.502 peticiones y ningún correo pendiente.

Solo con consultas, una API aguanta **1.000 por segundo** (p95 de 30 ms). A 1.250 empieza a quedarse atrás y a partir de 1.500 el p95 pasa de 250 ms.

Medido una vez, el 22 de diciembre de 2026, en un Ryzen 5 7600X con Docker Desktop: un núcleo para la API, otro para el worker y dos para PostgreSQL. Cliente y servidor comparten equipo, sin red real ni proxy: sirven para comparar versiones, no para prometer capacidad.

## Observabilidad

```sh
docker compose -f compose.yaml -f compose.dev.yaml -f compose.observability.yaml up --build --wait
```

- **Grafana** en <http://localhost:3000>: usuario `admin` y `GRAFANA_PASSWORD` de tu `.env`. Un panel con tráfico, latencia, errores, conexiones y colas.
- **Trazas** completas: de la petición HTTP a su SQL y al correo que envía después el worker.
- **Siete alertas** con pruebas propias (`./scripts/test-alerts.sh`) y un apartado cada una en la [guía de operación](docs/operacion.md#alertas).
- Ni métricas ni trazas llevan correos, IP ni valores de las consultas. Sin ese archivo de Compose, la aplicación funciona igual.

## API

[docs/openapi.json](docs/openapi.json) se genera desde los mismos esquemas Zod que validan las peticiones. Las pruebas fallan si falta una ruta, si el archivo no está al día o si una respuesta real no cumple lo documentado.

[bruno](bruno) recorre una reserva completa, incluidos un reintento, un conflicto y una petición desde otro sitio web. Se ejecuta con `node scripts/api-collection.mjs` o se abre con [Bruno](https://www.usebruno.com).

## Límites y siguientes pasos

- Fuera de alcance: pagos, varias empresas en una instalación, reservas recurrentes, salas combinables y aplicación móvil.
- Antes de abrirla a personas reales: segundo factor, borrado de cuenta y exportación de datos, envío de alertas y archivado continuo de la base de datos.
- Sin probar: un despliegue con dominio propio, Safari, Firefox y móviles físicos.

## Licencia

Código y modelos 3D con [licencia MIT](LICENSE). Las fotos son CC0 y la tipografía, Public Sans, usa la SIL Open Font License.
