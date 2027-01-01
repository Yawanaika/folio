# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV COREPACK_HOME="/pnpm/corepack"
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable \
  && corepack prepare pnpm@10.30.3 --activate \
  && chmod -R a+rX /pnpm
WORKDIR /app

FROM base AS deps
ENV PNPM_STORE_DIR="/pnpm/store"
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile

FROM deps AS prod-deps
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
  pnpm prune --prod

FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm build && rm -rf /app/.next/cache

FROM base AS runner
ARG FOLIO_VERSION=0.1.0
ARG FOLIO_GIT_SHA=""
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV FOLIO_VERSION=$FOLIO_VERSION
ENV FOLIO_GIT_SHA=$FOLIO_GIT_SHA
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV DATABASE_PATH=/data/folio.db
ENV BACKUP_DIR=/backups

# Install runtime CJK fonts for sharp/librsvg (/api/og) and curl for ops scripts
RUN apt-get update && apt-get install -y --no-install-recommends \
  curl \
  fontconfig \
  fonts-noto-cjk \
  && fc-cache -f \
  && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=node:node /app/src/server/db ./src/server/db
COPY --from=builder --chown=node:node /app/src/server/storage ./src/server/storage
COPY --from=builder --chown=node:node /app/src/server/auth/password.ts ./src/server/auth/password.ts
COPY --from=builder --chown=node:node /app/scripts ./scripts
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh

RUN rm -f ./scripts/seed-demo.ts \
  && find ./src ./scripts -name '*.test.ts' -delete \
  && chmod +x ./docker-entrypoint.sh ./scripts/maintenance.sh \
  && mkdir -p /data /backups \
  && chown -R node:node /data /backups

USER node
EXPOSE 3000
VOLUME ["/data", "/backups"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
