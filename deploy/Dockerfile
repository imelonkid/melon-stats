# syntax=docker/dockerfile:1
# 多阶段构建：编译 Vue 3 看板与 Fastify 服务端，并用 pnpm deploy 裁剪出纯服务端生产依赖（大幅瘦身镜像）
FROM node:22-alpine AS build
WORKDIR /src
RUN apk add --no-cache python3 make g++
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json ./apps/server/package.json
COPY apps/admin/package.json ./apps/admin/package.json
RUN pnpm install --frozen-lockfile
COPY apps ./apps
RUN pnpm build \
 && pnpm --filter @melon-stats/server --prod deploy --legacy /out/server

FROM node:22-alpine
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION} \
    NODE_ENV=production \
    APP_ENV=prod \
    HOST=0.0.0.0 \
    COLLECT_PORT=9101 \
    ADMIN_PORT=9102 \
    DATA_DIR=/data
WORKDIR /srv/app
RUN apk add --no-cache sqlite && mkdir -p /data && chown node:node /data
COPY --from=build /out/server/package.json ./apps/server/package.json
COPY --from=build /out/server/node_modules ./apps/server/node_modules
COPY --from=build /src/apps/server/dist ./apps/server/dist
COPY --from=build /src/apps/admin/dist ./apps/admin/dist
# 构建期自检：验证最终镜像内 ESM 依赖与原生 SQLite 模块可正常加载
RUN node -e "import('./apps/server/dist/app.js').then(() => import('./apps/server/dist/db/database.js')).then(({ openStatsDatabase }) => { const d = openStatsDatabase('/tmp/build-check'); d.prepare('SELECT 1').get(); d.close(); })" \
 && rm -rf /tmp/build-check
USER node
EXPOSE 9101 9102
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD wget -qO- http://127.0.0.1:9102/health >/dev/null || exit 1
CMD ["node", "apps/server/dist/main.js"]
