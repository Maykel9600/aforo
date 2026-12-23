# syntax=docker/dockerfile:1
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS node

FROM node AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 CI=1 TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --offline && pnpm build
RUN pnpm --filter @aforo/api deploy --prod /out/api \
  && pnpm --filter @aforo/worker deploy --prod /out/worker \
  && pnpm --filter @aforo/db deploy --prod /out/db \
  && find apps/web/dist -name '*.map' -delete

FROM node AS runtime
ENV NODE_ENV=production
# En ejecución no hacen falta gestores de paquetes: menos superficie y menos CVE.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn*
WORKDIR /app
USER node

FROM runtime AS migrate
COPY --from=build /out/db ./
CMD ["node", "dist/cli/migrate.js"]

FROM runtime AS worker
COPY --from=build /out/worker ./
CMD ["node", "--enable-source-maps", "dist/main.js"]

FROM runtime AS api
COPY --from=build /out/api ./
EXPOSE 3000
CMD ["node", "--enable-source-maps", "dist/main.js"]

# El binario oficial de Caddy 2.11.9 lleva Go y dependencias con CVE ya corregidos.
# Se compila la misma versión con ellas al día; volver al oficial cuando las incluya.
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS caddy
WORKDIR /src
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
COPY infra/caddy/ ./
RUN go mod download
RUN go build -trimpath -ldflags='-s -w' -o /caddy .

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
USER root
RUN apk upgrade --no-cache
COPY --from=caddy /caddy /usr/bin/caddy
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
RUN chown -R 1000:1000 /data /config
USER 1000:1000
