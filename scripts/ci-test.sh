#!/usr/bin/env bash
# CI 测试入口（melon-ci pr-check 会自动调用；本机亦可直接运行）。
# 检查类型 → 单元测试 → 编译前端与服务端 → 启动临时双端口实例冒烟验收（/health 版本 = ci，且双端口物理隔离生效）。
set -euo pipefail
cd "$(dirname "$0")/.."

echo "▸ 安装依赖"
corepack enable >/dev/null 2>&1 || true
corepack prepare pnpm@10.32.1 --activate >/dev/null
pnpm install --frozen-lockfile

echo "▸ 类型检查与单元测试"
pnpm run typecheck
pnpm run test

echo "▸ 编译前端看板与服务端"
pnpm run build

echo "▸ 双端口冒烟：验证 /health 返回 version=ci 及读写隔离"
TMP_DIR="$(mktemp -d)"
PID=""
cleanup() {
  [[ -n "${PID}" ]] && kill "${PID}" 2>/dev/null || true
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

COLLECT_PORT=$((21000 + RANDOM % 10000))
ADMIN_PORT=$((COLLECT_PORT + 1))
LOG_FILE="${TMP_DIR}/server.log"

APP_VERSION=ci \
APP_ENV=prod \
HOST=127.0.0.1 \
COLLECT_PORT="${COLLECT_PORT}" \
ADMIN_PORT="${ADMIN_PORT}" \
DATA_DIR="${TMP_DIR}/data" \
VISITOR_SALT_SECRET="ci-smoke-test-secret-key-32bytes!!" \
ALLOWED_SITES="smoke.example.com" \
node apps/server/dist/main.js >"${LOG_FILE}" 2>&1 &
PID=$!

ready=0
for _ in $(seq 30); do
  if curl -fsS "http://127.0.0.1:${ADMIN_PORT}/health" 2>/dev/null | grep -q '"version":"ci"' \
    && curl -fsS "http://127.0.0.1:${COLLECT_PORT}/health" 2>/dev/null | grep -q '"version":"ci"'; then
    ready=1
    break
  fi
  kill -0 "${PID}" 2>/dev/null || break
  sleep 1
done

if [[ "${ready}" != "1" ]]; then
  echo "✗ 服务 30 秒内未健康启动，日志如下："
  cat "${LOG_FILE}"
  exit 1
fi
echo "  ✓ 双端口 /health 正常（version=ci）"

# 验证采集口拒绝看板查询接口（物理隔离）
STATUS_ISO="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${COLLECT_PORT}/api/v1/sites")"
if [[ "${STATUS_ISO}" != "404" ]]; then
  echo "✗ 采集端口意外暴露了查询接口，HTTP ${STATUS_ISO}"
  exit 1
fi
echo "  ✓ 采集端口查询接口 404 隔离正常"

# 验证上报 1 条 PV + 1 条下载，并从内网看板 API 读回
curl -fsS -o /dev/null -X POST "http://127.0.0.1:${COLLECT_PORT}/e" \
  -H "Content-Type: application/json" \
  -H "X-Real-IP: 203.0.113.10" \
  -H "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15" \
  -d '{"t":"pv","s":"smoke.example.com","p":"/"}'

curl -fsS -o /dev/null -X POST "http://127.0.0.1:${COLLECT_PORT}/e" \
  -H "Content-Type: application/json" \
  -H "X-Real-IP: 203.0.113.10" \
  -H "User-Agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15" \
  -d '{"t":"download","s":"smoke.example.com","p":"/","n":"Demo-1.0.dmg","m":{"platform":"macOS","version":"v1.0.0"}}'

curl -fsS "http://127.0.0.1:${ADMIN_PORT}/api/v1/sites?range=today" | grep -q '"smoke.example.com"'
echo "  ✓ 上报写入与内网看板回读链路正常"
