# Modelo de amenazas

Qué se protege, de quién y cómo se comprueba. Cubre la aplicación y su despliegue con Compose. No es una auditoría externa: nadie ajeno al proyecto lo ha revisado.

## Qué se protege

| Activo                                   | Por qué importa                                         |
| ---------------------------------------- | ------------------------------------------------------- |
| Reservas y plazas                        | Vender dos veces lo mismo rompe el servicio             |
| Correos, nombres y dónde estará cada uno | Datos personales; una reserva dice lugar y hora         |
| Sesiones y contraseñas                   | Dan acceso a todo lo anterior                           |
| Registro de auditoría                    | Permite saber qué pasó, también si falla quien gestiona |

## Fronteras de confianza

```mermaid
flowchart LR
  subgraph Internet
    N[Navegador]
    X[Atacante]
  end
  subgraph edge["Red edge"]
    C[Caddy]
  end
  subgraph backend["Red backend, sin salida a Internet"]
    A[API]
    P[(PostgreSQL)]
    V[(Valkey)]
  end
  W[Worker]
  S[Servidor SMTP]
  N -->|"1. HTTPS"| C
  X -->|"1. HTTPS"| C
  C -->|"2. HTTP interno"| A
  A -->|"3. rol sin DDL"| P
  A --> V
  W -->|"3. rol sin DDL"| P
  W -->|"4. SMTP"| S
```

1. Todo lo que llega de fuera es hostil: cuerpo, parámetros, cabeceras y cookies.
2. La API solo acepta la IP de cliente que añade Caddy, el último salto.
3. Un fallo en la API o el worker no debe permitir borrar reservas, cambiar el esquema ni reescribir la auditoría.
4. El correo sale de nuestro control: por eso los enlaces caducan y sirven una vez.

## Quién puede atacar

- **Anónimo**: prueba contraseñas, busca qué cuentas existen, satura.
- **Miembro**: intenta ver o cancelar reservas ajenas, acaparar huecos o darse permisos.
- **Gestor de una sede**: intenta actuar sobre otra.
- **Otra web** abierta en el mismo navegador.
- **Una dependencia comprometida**.

## Amenazas y controles

| #   | Amenaza                                          | Control                                                                                                                                              | Dónde se comprueba                                          |
| --- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | Reservar dos veces lo mismo, a propósito o no    | Restricción de exclusión y `CHECK` en PostgreSQL; bloqueos en orden fijo; clave de idempotencia                                                      | `concurrency.test.ts`, `integrity.test.ts`, prueba de carga |
| 2   | Ver o cancelar una reserva ajena (IDOR)          | Autorización en la capa de aplicación; lo ajeno responde `404`, igual que lo inexistente                                                             | `access-matrix.test.ts`: cada ruta con cinco perfiles       |
| 3   | Darse permisos                                   | Denegación por defecto; esquemas estrictos que rechazan campos de más; nadie cambia su propio rol                                                    | `access-matrix.test.ts`, pruebas de usuarios                |
| 4   | Probar contraseñas                               | Argon2id; límites por IP, por cuenta y por ambas; si falta el contador, no se entra                                                                  | Pruebas de identidad                                        |
| 5   | Averiguar qué cuentas existen                    | Mismas respuestas y mismo tiempo mínimo exista o no la cuenta                                                                                        | Pruebas de identidad                                        |
| 6   | Robar una sesión                                 | 256 bits aleatorios; solo su hash en la base de datos; cookie `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`; se puede revocar                      | Pruebas de identidad, colección de Bruno                    |
| 7   | Usar la sesión desde otra web (CSRF)             | `Origin` obligatorio y exacto en toda escritura; solo JSON; sin CORS                                                                                 | Pruebas de identidad, colección de Bruno                    |
| 8   | Inyectar código en la página (XSS)               | React escapa el texto; CSP sin `unsafe-inline` ni orígenes ajenos                                                                                    | `smoke.mjs`, pruebas de navegador                           |
| 9   | Inyección SQL                                    | Consultas parametrizadas                                                                                                                             | CodeQL en CI                                                |
| 10  | Acaparar huecos                                  | 10 reservas y 5 esperas activas por persona; 30 intentos por minuto; cancelar tarde a menudo reduce la antelación                                    | Pruebas del motor                                           |
| 11  | Colarse en la lista de espera                    | El hueco liberado se retiene en la misma transacción que lo libera                                                                                   | `concurrency.test.ts`                                       |
| 12  | Borrar huellas                                   | El rol de la aplicación no puede modificar ni borrar la auditoría                                                                                    | `integrity.test.ts`                                         |
| 13  | Datos personales en registros, métricas o trazas | Registro con campos permitidos y rutas sin parámetros; métricas con la plantilla de la ruta; SQL sin valores                                         | `telemetry.test.ts`                                         |
| 14  | Saturar las métricas con rutas inventadas        | Lo desconocido cae en una sola serie                                                                                                                 | `telemetry.test.ts`                                         |
| 15  | Dependencia o imagen comprometida                | Versiones exactas; imágenes por digest; acciones por commit; paquetes con antigüedad mínima; scripts de instalación bloqueados                       | `scan-source.sh`, `scan-images.sh`                          |
| 16  | Salir de un contenedor                           | Contenedores sin escalada de privilegios y, salvo el de PostgreSQL, sin capacidades y de solo lectura; base de datos y Valkey sin puertos publicados | `compose.yaml`, Trivy                                       |

## Riesgos que se aceptan

| Riesgo                                                                                       | Por qué, y qué haría falta                                                                    |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Sin segundo factor                                                                           | Una contraseña robada basta. Lo siguiente sería añadir passkeys, empezando por administración |
| Quien use muchas IP puede agotar los 50 intentos por hora de una cuenta y bloquear su acceso | Es el precio de frenar ataques repartidos. Las sesiones ya abiertas siguen funcionando        |
| Sin protección frente a una saturación masiva                                                | Corresponde a la red: un CDN o el proveedor                                                   |
| Quien administra la base de datos puede reescribir la auditoría                              | Para evitarlo habría que enviarla a un sistema aparte                                         |
| Datos y copias sin cifrar en disco                                                           | Hay que activar el cifrado del disco del servidor y guardar las copias en un destino cifrado  |
| Tráfico interno sin TLS                                                                      | Vale en una sola máquina; con varias, haría falta                                             |
| No hay borrado de cuenta ni exportación de datos desde la aplicación                         | Imprescindible antes de abrirla a personas reales en la UE                                    |
