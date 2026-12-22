# syntax=docker/dockerfile:1
# Portable multi-stage container for apps/gateway (Node.js 22, non-root runtime).
# Build from monorepo root:
#   docker build -f apps/gateway/Dockerfile -t afaq-gateway .
FROM node:22-slim AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.28.2 --activate

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/gateway/package.json apps/gateway/

RUN pnpm install --frozen-lockfile --filter @afaq/shared --filter @afaq/gateway

COPY packages/shared packages/shared
COPY apps/gateway apps/gateway

RUN pnpm --filter @afaq/shared build && pnpm --filter @afaq/gateway build
RUN pnpm --filter @afaq/gateway deploy --prod --legacy /prod/gateway

FROM node:22-slim AS runner

ENV NODE_ENV=production
ENV GATEWAY_HOST=0.0.0.0
ENV LOG_LEVEL=info

WORKDIR /app
COPY --from=builder --chown=node:node /prod/gateway ./

USER node
EXPOSE 4000

CMD ["node", "dist/index.js"]
