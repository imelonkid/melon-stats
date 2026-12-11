# syntax=docker/dockerfile:1
# 多阶段构建：同时编译 Vue 3 看板与 Fastify 服务端；版本号通过 APP_VERSION 烘进镜像
FROM node:22-alpine AS build
WORKDIR /src
RUN apk add --no-cache python3 make g++
RUN corepack enable && corepack prepare pnpm@10.32.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json ./apps/server/package.json
COPY apps/admin/package.json ./apps/admin/package.json
RUN pnpm install --frozen-lockfile
COPY apps ./apps
RUN pnpm build && CI=true pnpm prune --prod --ignore-scripts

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
COPY --from=build /src/package.json /src/pnpm-workspace.yaml ./
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/apps/server/package.json ./apps/server/package.json
COPY --from=build /src/apps/server/node_modules ./apps/server/node_modules
COPY --from=build /src/apps/server/dist ./apps/server/dist
COPY --from=build /src/apps/admin/dist ./apps/admin/dist
USER node
EXPOSE 9101 9102
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD wget -qO- http://127.0.0.1:9102/health >/dev/null || exit 1
CMD ["node", "apps/server/dist/main.js"]
