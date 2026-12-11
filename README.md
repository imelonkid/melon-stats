# Melon Stats

轻量、清爽、隐私友好的自托管静态网站埋点与统计看板。

专为个人博客、产品落地页（Hero Pages）和静态文档站设计：单容器 + SQLite WAL，无需外部数据库与 Redis，一屏看清所有静态站点的每日 **PV / UV** 与 **安装包下载情况**。

## 核心特性

- **读写双端口物理隔离**：
  - **采集端口**（默认 `9101`）：只暴露 `GET /s.js`、`POST /e`（返回 `204`）和 `GET /health`，不挂载任何管理页面或查询路由；
  - **看板端口**（默认 `9102`）：提供可视化统计看板与 `/api/v1/*` 查询 API，建议仅在内网反向代理 + 统一认证后访问，不暴露公网。
- **隐私友好，零 Cookie**：使用每日轮换盐对访客做单向哈希（`sha256(secret + YYYY-MM-DD + site + ip + ua)`），不种 Cookie、不落盘明文 IP，免弹窗。
- **开箱即用的下载追踪**：采集脚本小于 1.5KB，支持同域反代（免跨域、防广告拦截）；给任意下载链接加上 `data-track="download"` 即可通过 `navigator.sendBeacon` 稳定统计直连对象存储的安装包点击。
- **自动数据分层与零膨胀**：
  - 原始明细（`events`）：默认保留 90 天；
  - 小时快照（`hourly_stats`）：默认保留 30 天，支撑今日按小时趋势；
  - 日结快照（`daily_*`）：永久保留，支撑跨月、跨年快速聚合；
  - 内置每日定时任务自动校准昨日日结、清理超期明细并回收 SQLite 空间。
- **极低资源占用**：单 Node.js 22 容器 + SQLite，常驻内存 ~40–80 MB，支持从 YAML 配置文件热加载站点白名单与保留策略。

## 快速开始

### 1. 本地开发

需要 Node.js >= 20（推荐 22 LTS）与 pnpm 10：

```bash
cp .env.example .env
pnpm install
pnpm dev:server
# 新开终端启动前端开发模式（或执行 pnpm build 后直接访问 9102 端口）
pnpm dev:admin
```

- 采集端口：`http://127.0.0.1:9101`（`/s.js`、`/e`、`/health`）
- 看板端口：`http://127.0.0.1:9102`

### 2. Docker 运行

```bash
cp .env.example .env
# 请在 .env 中设置 VISITOR_SALT_SECRET 与 ALLOWED_SITES
docker compose -f deploy/docker-compose.yml up -d --build
```

## 静态站接入方式

建议在静态站的反向代理（Nginx / OpenResty / Caddy）中将同域路径 `/_a/s.js` 与 `/_a/e` 转发至采集端口 `:9101`（附带限流与 `X-Real-IP` 请求头）：

```nginx
location = /_a/s.js {
    proxy_pass http://127.0.0.1:9101/s.js;
    add_header Cache-Control "public, max-age=3600";
}

location = /_a/e {
    client_max_body_size 4k;
    proxy_pass http://127.0.0.1:9101/e;
    proxy_set_header X-Real-IP $remote_addr;
}
```

然后在页面 `<head>` 引入脚本：

```html
<script defer src="/_a/s.js" data-site="example.com"></script>
```

给安装包下载按钮添加声明式属性即可自动上报下载事件：

```html
<a
  href="https://cdn.example.com/app/MyApp-1.0.0-arm64.dmg"
  data-track="download"
  data-track-name="MyApp-1.0.0-arm64.dmg"
  data-track-platform="macOS"
  data-track-version="v1.0.0"
>
  下载 macOS 版
</a>
```

## 常用 API（内网看板端口 `:9102`）

| 接口 | 说明 |
|---|---|
| `GET /health` | 健康检查，返回 `{"ok": true, "version": "..."}` |
| `GET /api/v1/sites?range=today\|7d\|30d` | 全部站点总览、排行、趋势与全站下载/来源汇总 |
| `GET /api/v1/sites/:site?range=today\|7d\|30d` | 单站下钻：趋势、热门页面、下载明细、来源与系统分布 |
| `GET /api/v1/summary?days=7` | 极简多站摘要（便于外部仪表盘集成展示） |
| `GET /api/v1/me` | 返回当前内网网关透传的访客信息与生效配置摘要 |

## 许可证

[MIT](LICENSE)
