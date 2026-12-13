# syntax=docker/dockerfile:1
# Imagens de produção do Open Stream (ADR 0027). Alvos:
#   server  API (porta 4000) e CLI (migrations, funções)
#   worker  fila de tarefas, outbox e conversão de vídeo (FFmpeg), saúde na porta 4100
#   web     site (porta 3000)        admin  painel (porta 3001)
# Os front-ends recebem NEXT_PUBLIC_API_URL no build (o endereço vai no JavaScript do navegador).

ARG NODE_IMAGE=node:22-trixie-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# Dependências: só os manifestos, para o cache valer enquanto o lockfile não muda.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY packages/api-client/package.json packages/api-client/
COPY packages/ui/package.json packages/ui/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS source
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps

# ---------- Servidor ----------
FROM source AS server-build
RUN pnpm --filter @openstream/server build \
 && pnpm --filter @openstream/server deploy --prod /out \
 && rm -rf /out/dist && cp -r apps/server/dist /out/dist

FROM ${NODE_IMAGE} AS server
ENV NODE_ENV=production
WORKDIR /app
COPY --from=server-build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||4000)+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--import", "./dist/telemetry.js", "dist/main.api.js"]

FROM ${NODE_IMAGE} AS worker
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=server-build --chown=node:node /out ./
USER node
EXPOSE 4100
HEALTHCHECK --interval=10s --timeout=3s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WORKER_HEALTH_PORT||4100)+'/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--import", "./dist/telemetry.js", "dist/main.worker.js"]

# ---------- Front-ends (Next.js standalone) ----------
FROM source AS web-build
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} NEXT_OUTPUT=standalone
RUN test -n "$NEXT_PUBLIC_API_URL" || (echo "Informe --build-arg NEXT_PUBLIC_API_URL" && exit 1)
RUN pnpm --filter @openstream/web build

FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=web-build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:3000/offline').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

FROM source AS admin-build
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} NEXT_OUTPUT=standalone
RUN test -n "$NEXT_PUBLIC_API_URL" || (echo "Informe --build-arg NEXT_PUBLIC_API_URL" && exit 1)
RUN pnpm --filter @openstream/admin build

FROM ${NODE_IMAGE} AS admin
ENV NODE_ENV=production PORT=3001 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=admin-build --chown=node:node /repo/apps/admin/.next/standalone ./
COPY --from=admin-build --chown=node:node /repo/apps/admin/.next/static ./apps/admin/.next/static
USER node
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=3s --retries=6 \
  CMD node -e "fetch('http://127.0.0.1:3001/entrar').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/admin/server.js"]
