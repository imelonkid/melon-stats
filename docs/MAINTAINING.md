# 维护与上线说明（内部运维基线）

> 本文档面向项目维护者，记录技术选型例外、GitHub `production` 环境清单、配置中心约定与上线准入检查项。公开用户文档见 `README.md`。

## 技术选型例外

按项目基线 v6，本仓库记录以下经用户确认（2026-12-11）的技术选型例外：

1. **服务端框架与存储：TypeScript (`strict`) + Node 22 LTS + Fastify + SQLite（WAL）**
   - 默认基线为 NestJS + Prisma + MySQL 8 + Redis 7；
   - 例外理由：本项目为单容器轻量统计工具（目标内存上限 `256m`），SQLite 已在基线「单机内部小工具」允许范围内；采用 Fastify + `better-sqlite3` 去掉 ORM、MySQL 与 Redis 依赖，可显著降低运行开销并保持极简部署。
   - 前端看板严格遵循默认基线：**Vue 3 + Vite + Element Plus**，构建产物随服务端同镜像交付。
2. **日志与追踪：内置规范 JSON 日志实现，不依赖私有包 `@imelonkid/common`**
   - 例外理由：本仓库为**公开开源仓库**，依赖私有 GitHub Packages 包会导致外部用户无法直接安装构建；
   - 替代方案：在 `apps/server/src/logger.ts` 中严格按日志规范实现单行 JSON stdout 输出（必含 `ts` / `level` / `service` / `version` / `trace_id` / `msg`）、`X-Request-Id` 透传、`/health` 降为 `debug` 及敏感键脱敏，确保与平台日志采集完全兼容。
3. **部署节点特批**：归类为站点流量可观测设施，特批部署于运维中心节点（限 `mem_limit: 256m`，纯内网看板，公网入口仅由边缘节点反代采集路径）。

## 配置与密钥分工（基线 v6）

- **普通运行配置（配置中心 r-nacos）**：
  - 命名空间：`prod`，分组：`melon-stats`，Data ID：`env.yaml`；
  - 维护字段：`ALLOWED_SITES`（允许上报的站点白名单）、`EVENT_RETENTION_DAYS`（默认 `90`）、`HOURLY_RETENTION_DAYS`（默认 `30`）、`LOG_LEVEL`（默认 `info`）、`TRUSTED_USER_HEADER` / `TRUSTED_NAME_HEADER` / `TRUSTED_ROLE_HEADER`；
  - 生效方式：通过 `RUNTIME_CONFIG_FILE` 挂载交付的 `env.yaml`，应用每 15 秒校验文件修改时间并热重载（校验失败保留最近有效配置并记 `error` 日志）。
- **运行密钥（1Password `ops/melon-stats/prod`）**：
  - `VISITOR_SALT_SECRET` 通过 `.env`（`env_file: .env`）注入，严禁进入 Git 或配置中心。

## 发布与回滚

- 一律走 tag（`vX.Y.Z`），仅在内网门户发起发布或回滚（GitHub Actions 表单兜底）；仓库不放本机部署脚本。
- 版本号规则：修 bug → `patch`，新功能 → `minor`，不兼容改动 → `major`。
- 应急回滚/查状态：在运维终端使用 `melon status melon-stats` / `melon rollback melon-stats`。

## GitHub `production` 环境清单

| 类型 | 名称 | 用途 | 维护方 |
|---|---|---|---|
| Variable | `DEPLOY_HOST` | 目标节点部署入口 SSH 地址（`deploy@<host>`） | 运维初始化 |
| Variable | `DEPLOY_KNOWN_HOSTS` | 目标节点 SSH 主机指纹 | 运维初始化 |
| Variable | `ACR_REGISTRY` | 镜像仓库地址 | 运维初始化 |
| Variable | `ACR_USERNAME` | 镜像仓库推送账号 | 运维初始化 |
| Secret | `ACR_PASSWORD` | 镜像仓库推送密钥 | 用户本人 |
| Secret | `DEPLOY_SSH_KEY` | 仅限 `melon-stats` 的 CI 部署私钥 | 用户本人 |

## 上线准入清单（规范 §9.2）

- [ ] CI 全绿（密钥扫描、规范检查、单测、双端口冒烟 `/health` 返回 `version == ci`、镜像构建）
- [ ] 已在私有运维仓库登记 `registry/services/melon-stats.yaml`（含 `deploy.config_center`）
- [ ] 已在 1Password 创建 `ops/melon-stats/prod` 并安全下发 `.env`
- [ ] 已在配置中心 `prod / melon-stats / env.yaml` 录入站点白名单并验收应用加载摘要
- [ ] 已在目标节点配置内网网关（采集 `:9101` 仅放行边缘节点；看板 `:9102` 仅走内网 HTTPS + 统一认证）与边缘节点同域采集反代
- [ ] 已登记 `ops-backup` 每日 SQLite 备份并完成一次恢复验证，心跳接 Gatus
- [ ] 已在门户登记服务并完成首次 `v0.1.0` 发布与 20 秒健康稳定验收
