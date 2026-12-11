<div align="center">

<img src="apps/admin/public/apple-touch-icon.png" width="68" height="68" alt="Melon Stats Logo" />

# Melon Stats

**轻量、清爽、无 Cookie 的自托管静态网站埋点与下载统计服务。**

单容器部署 · SQLite WAL · 读写双端口隔离 · `< 1.2 KB` 采集脚本

<p>
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p>
  <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-10b981.svg" />
  <img alt="Node.js 22" src="https://img.shields.io/badge/Node.js-22%20LTS-339933.svg" />
  <img alt="Storage: SQLite WAL" src="https://img.shields.io/badge/Storage-SQLite%20WAL-2563eb.svg" />
  <img alt="Cookie-Free" src="https://img.shields.io/badge/Privacy-Cookie--Free-0ea5e9.svg" />
</p>

</div>

---

## 为什么做 Melon Stats？

个人博客、产品落地页和静态文档站通常不需要 ClickHouse 或 PostgreSQL 这样沉重的分析栈；而单纯解析 Web 访问日志又统计不到直连对象存储 / CDN 的安装包下载点击。

**Melon Stats** 专注把一件事做好：用单个 ~40 MB 的 Node.js + SQLite 容器，清爽呈现所有静态站点的每日 **PV / UV**、热门页面、来源域名、系统分布与 **安装包下载情况**。

## 核心特性

| 特性 | 说明 |
|---|---|
| **读写双端口物理隔离** | **采集端口（`9101`）** 仅提供 `GET /s.js`、`POST /e`（返回 `204`）与 `GET /health`，只写不读；**管理看板端口（`9102`）** 提供可视化看板与 `/api/v1/*` 接口，可单独置于私有反向代理或统一认证网关之后，与采集流量物理隔离。 |
| **隐私友好，零 Cookie** | 采用每日轮换盐单向哈希 `sha256(secret + YYYY-MM-DD + site + ip + ua)` 计算日独立访客，不种 Cookie、不落盘明文 IP，免弹窗。 |
| **开箱即用的下载追踪** | 给任意下载链接或按钮加上 `data-track="download"` 即可通过 `navigator.sendBeacon` 稳定记录 CDN / S3 / OSS 直连下载点击，不阻塞跳转。 |
| **自动数据分层与零膨胀** | 原始明细（`events`）默认留存 **90 天**；小时快照（`hourly_stats`）留存 **30 天**；日结快照（`daily_*`）**永久保留**。内置每日定时校准日结、自动清理过期明细与 `PRAGMA incremental_vacuum` 空间回收。 |
| **清爽实时看板** | Vue 3 + Element Plus 界面，支持多站总览、单站下钻、交互式平滑 SVG 趋势图、深浅主题切换、**内置多语言切换（English / 简体中文）**，以及 **3 秒 / 10 秒 / 30 秒局部自动刷新**（仅静默更新数据状态，不整页刷新、不打断筛选与浏览）。 |
| **动态运行配置热重载** | 支持通过 `RUNTIME_CONFIG_FILE` 监听 YAML 配置文件，每 15 秒自动热加载站点白名单、留存天数与日志级别，无需重启容器。 |

## 架构概览

```text
  访客浏览器
       │  同域代理：GET /_a/s.js & POST /_a/e（免跨域、防广告拦截）
       ▼
  边缘反向代理（Nginx / Caddy / OpenResty）
       │  限流 + body <= 4 KB + 注入 X-Real-IP
       ▼
 ┌──────────────────────────────────────────────────────────┐
 │  melon-stats（单容器 · SQLite WAL · ~50 MB 内存）         │
 │   ├─ :9101  采集口（只写不读：/s.js、/e、/health）        │
 │   └─ :9102  看板与查询口（/api/v1/*、/health）            │
 └──────────────────────────────────────────────────────────┘
       ▲
       │  经反向代理 / 认证网关 / VPN 访问（不直接暴露公网）
  看板访问者
```

## 快速开始

### Docker Compose（推荐）

```bash
git clone https://github.com/imelonkid/melon-stats.git
cd melon-stats
cp .env.example .env
# 在 .env 中设置随机 VISITOR_SALT_SECRET 与 ALLOWED_SITES 站点白名单
docker compose -f deploy/docker-compose.yml up -d --build
```

- **采集端口**：`http://127.0.0.1:9101`（`/s.js`、`/e`、`/health`）
- **统计看板与 API**：`http://127.0.0.1:9102`

### 本地开发

需要 Node.js >= 20（推荐 22 LTS）与 pnpm 10：

```bash
cp .env.example .env
pnpm install
pnpm dev:server   # 启动双端口 Fastify 服务端（9101 / 9102）
pnpm dev:admin    # 启动 Vue 3 前端开发服务器（自动代理 /api -> 9102）
```

运行类型检查、测试与构建：

```bash
pnpm typecheck
pnpm test
pnpm build
```

## 静态站点接入

### 1. 在边缘反向代理配置同域转发

通过同域路径 `/_a/s.js` 与 `/_a/e` 代理采集端口，可避免 CORS 跨域并降低被广告拦截插件屏蔽的概率。

**Nginx / OpenResty 示例：**

```nginx
limit_req_zone $binary_remote_addr zone=stats_collect:10m rate=10r/s;

location = /_a/s.js {
    proxy_pass http://127.0.0.1:9101/s.js;
    add_header Cache-Control "public, max-age=3600";
}

location = /_a/e {
    limit_req zone=stats_collect burst=20 nodelay;
    client_max_body_size 4k;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_pass http://127.0.0.1:9101/e;
}
```

### 2. 引入 `< 1.2 KB` 采集脚本

```html
<script defer src="/_a/s.js" data-site="example.com"></script>
```

> 自动支持多页静态站及 SPA 路由切换（`history.pushState` / `popstate`）；默认忽略 `localhost` 本地调试流量（可加 `data-allow-local` 放开）。

### 3. 声明式追踪文件与安装包下载

给任意 `<a>` 或 `<button>` 添加 `data-track="download"`：

```html
<a
  href="https://cdn.example.com/releases/MyApp-1.0.0-arm64.dmg"
  data-track="download"
  data-track-name="MyApp-1.0.0-arm64.dmg"
  data-track-platform="macOS"
  data-track-version="v1.0.0"
>
  下载 macOS 版
</a>
```

如未显式提供 `data-track-name`，脚本会自动从 `href` 中提取文件名。

## 数据分层与留存

| 数据层 | 数据表 | 默认留存 | 用途 |
|---|---|---|---|
| **原始明细层** | `events` | 90 天 | 支撑今日实时查询、异常排查与历史日结重算 |
| **小时快照层** | `hourly_stats` | 30 天 | 支撑「今日」按小时趋势曲线 |
| **日结快照层** | `daily_site_stats`、`daily_page_stats`、`daily_download_stats`、`daily_referrer_stats`、`daily_os_stats` | 永久保留 | 支撑近 7 天 / 30 天及跨年趋势快速聚合 |

服务端内置每日定时任务，跨日自动校准昨日日结、清理超期明细并回收 SQLite 空间。

## 配置说明

完整变量模板见 [`.env.example`](.env.example)：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `APP_ENV` | `dev` | `dev` 或 `prod`。`prod` 下强制校验 `VISITOR_SALT_SECRET`（≥ 16 字符）与站点白名单。 |
| `COLLECT_PORT` | `9101` | 采集端口（只写不读：`/s.js`、`/e`、`/health`）。 |
| `ADMIN_PORT` | `9102` | 看板页面与只读查询接口端口。 |
| `DATA_DIR` | `./data` | SQLite WAL 数据文件存放目录。 |
| `VISITOR_SALT_SECRET` | — | 日盐派生密钥，用于无 Cookie UV 哈希；轮换或重生成不影响历史日结数据。 |
| `ALLOWED_SITES` | — | 允许上报的站点域名白名单（逗号分隔，如 `blog.example.com,app.example.com`）。 |
| `RUNTIME_CONFIG_FILE` | — | 可选 YAML 动态配置文件路径，每 15 秒检查变更并热重载白名单、留存天数和日志级别。 |
| `EVENT_RETENTION_DAYS` | `90` | 原始明细留存天数。 |
| `HOURLY_RETENTION_DAYS` | `30` | 小时快照留存天数。 |
| `TRUSTED_USER_HEADER` | — | 可选反向代理认证透传用户头名（如 `X-Forwarded-User`），配置后 `/api/v1/*` 强制校验该请求头。 |
| `TRUSTED_NAME_HEADER` | — | 可选显示名请求头。 |
| `TRUSTED_ROLE_HEADER` | — | 可选角色请求头。 |
| `LOG_LEVEL` | `info` | stdout 单行 JSON 日志级别（`debug` / `info` / `warn` / `error`）。 |

## 看板查询接口（`:9102`）

| 接口 | 说明 |
|---|---|
| `GET /health` | 健康检查，返回 `{"ok": true, "version": "...", "db": "ok"}` |
| `GET /api/v1/sites?range=today\|7d\|30d` | 全部站点 KPI、趋势序列、站点排行表及热门下载/来源 |
| `GET /api/v1/sites/:site?range=today\|7d\|30d` | 单站下钻：趋势曲线、热门页面、下载明细、来源与系统分布 |
| `GET /api/v1/summary?days=7` | 极简多站摘要，便于外部仪表盘集成 |
| `GET /api/v1/me` | 当前认证身份信息与生效运行配置摘要 |

## 开源许可

[MIT](LICENSE)
