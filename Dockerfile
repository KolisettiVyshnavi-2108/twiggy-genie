# Production Dockerfile for Twiggy Genie API + MCP server
FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.0.0 --activate
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/

RUN pnpm install --frozen-lockfile --filter @twiggy/api...

# Copy source and dataset
COPY packages/shared packages/shared
COPY packages/core packages/core
COPY apps/api apps/api
COPY data/twiggy_genie_v1 data/twiggy_genie_v1

RUN pnpm --filter @twiggy/shared build \
 && pnpm --filter @twiggy/core build \
 && pnpm --filter @twiggy/api build

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "apps/api/dist/index.js"]
