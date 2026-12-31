FROM node:24-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-validation/package.json packages/shared-validation/
COPY packages/api-client/package.json packages/api-client/
COPY apps/api/package.json apps/api/

RUN pnpm install --no-frozen-lockfile

COPY packages/ packages/
COPY apps/api/ apps/api/

RUN pnpm --filter @restora/shared-types build \
 && pnpm --filter @restora/shared-validation build \
 && pnpm --filter @restora/api prisma:generate \
 && pnpm --filter @restora/api build \
 && pnpm --filter @restora/api --prod deploy /deployed

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S restora && adduser -S restora -G restora

COPY --from=builder /deployed ./
COPY --from=builder /app/apps/api/dist ./dist
COPY --from=builder /app/apps/api/prisma ./prisma

RUN npx prisma generate

USER restora
EXPOSE 4000
CMD ["node", "dist/server.js"]
