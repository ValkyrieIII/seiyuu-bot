#!/usr/bin/env bash
# ============================================================
# qqbot V2 轻量部署脚本（路线 B：按服务直传产物，无需镜像仓库）
# 用法: bash deploy.sh <tag> <service...>
# 支持服务: frontend | admin | nonebot
# - frontend: 原位更新 ./live/frontend-dist（保留目录 inode，Caddy 零重启）
# - admin:    原子替换 ./live/admin-bin/server 并 restart qqbot-admin-1
# - nonebot:  原位更新 ./live/bot（保留目录 inode）并 restart qqbot-nonebot-1
# 任一服务健康检查失败时自动回滚到 .prev 并重启
# ============================================================
set -euo pipefail

TAG="${1:?用法: deploy.sh <tag> <frontend|admin|nonebot...>}"
shift
if [[ "$#" -eq 0 ]]; then
    echo "至少指定一个服务: frontend | admin | nonebot" >&2
    exit 1
fi

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STAGE_DIR="${DEPLOY_DIR}/.deploy/${TAG}"
LIVE_DIR="${DEPLOY_DIR}/live"

mkdir -p "${LIVE_DIR}"

check_container_healthy() {
    local container="$1"
    local max_tries="${2:-18}"
    local status="unknown"
    for i in $(seq 1 "${max_tries}"); do
        sleep 3
        status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${container}" 2>/dev/null || echo down)"
        echo "    [${i}] ${container}: ${status}"
        if [[ "${status}" == "healthy" ]]; then
            return 0
        fi
        if [[ "${status}" == "running" ]]; then
            if ! docker inspect --format '{{if .State.Health}}yes{{end}}' "${container}" 2>/dev/null | grep -q yes; then
                return 0
            fi
        fi
        if [[ "${status}" == "down" || "${status}" == "exited" || "${status}" == "unhealthy" ]]; then
            return 1
        fi
    done
    return 1
}

# 原位同步目录内容，保持目标目录自身 inode 不变（Docker bind-mount 无需 recreate）
sync_dir_inplace() {
    local src="$1"
    local dst="$2"
    mkdir -p "${dst}"
    if command -v rsync >/dev/null 2>&1; then
        rsync -a --delete "${src}/" "${dst}/"
    else
        find "${dst}" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
        cp -a "${src}/." "${dst}/"
    fi
}

backup_dir() {
    local dst="$1"
    local prev="${dst}.prev"
    rm -rf "${prev}"
    if [[ -d "${dst}" ]]; then
        mkdir -p "${prev}"
        cp -a "${dst}/." "${prev}/"
    fi
}

deploy_frontend() {
    local src="${STAGE_DIR}/frontend-dist"
    local dst="${LIVE_DIR}/frontend-dist"
    [[ -d "${src}" ]] || { echo "❌ 缺少产物目录: ${src}" >&2; exit 1; }
    echo "==> 部署 frontend (${TAG})"
    backup_dir "${dst}"
    sync_dir_inplace "${src}" "${dst}"
    if docker inspect qqbot-frontend-1 --format '{{range .Mounts}}{{.Destination}}{{"\n"}}{{end}}' 2>/dev/null | grep -qx '/srv'; then
        echo "✅ frontend 静态资源已原位热切换（零容器重启）"
    else
        echo "⚠️  当前 qqbot-frontend-1 未挂载 /srv -> ${dst}，请启用 docker-compose.live.yml 后执行 up -d --no-deps frontend"
    fi
}

deploy_admin() {
    local src="${STAGE_DIR}/admin-bin/server"
    local dst_dir="${LIVE_DIR}/admin-bin"
    local dst="${dst_dir}/server"
    [[ -f "${src}" ]] || { echo "❌ 缺少产物文件: ${src}" >&2; exit 1; }
    echo "==> 部署 admin (${TAG})"
    mkdir -p "${dst_dir}"
    chmod +x "${src}"
    if [[ -f "${dst}" ]]; then
        cp -f "${dst}" "${dst}.prev"
    fi
    mv -f "${src}" "${dst}"

    if docker inspect qqbot-admin-1 --format '{{range .Mounts}}{{.Destination}}{{"\n"}}{{end}}' 2>/dev/null | grep -qx '/opt/admin'; then
        docker restart qqbot-admin-1 >/dev/null
        if ! check_container_healthy qqbot-admin-1 15; then
            echo "❌ admin 健康检查失败，正在回滚" >&2
            if [[ -f "${dst}.prev" ]]; then
                mv -f "${dst}.prev" "${dst}"
                docker restart qqbot-admin-1 >/dev/null || true
            fi
            exit 1
        fi
        echo "✅ admin 部署成功"
    else
        echo "⚠️  当前 qqbot-admin-1 未挂载 /opt/admin -> ${dst_dir}，请启用 docker-compose.live.yml 后执行 up -d --no-deps admin"
    fi
}

deploy_nonebot() {
    local archive="${STAGE_DIR}/bot-src.tar.gz"
    local unpack="${STAGE_DIR}/bot-unpack"
    local dst="${LIVE_DIR}/bot"
    [[ -f "${archive}" ]] || { echo "❌ 缺少产物包: ${archive}" >&2; exit 1; }
    echo "==> 部署 nonebot (${TAG})"
    rm -rf "${unpack}"
    mkdir -p "${unpack}"
    tar -xzf "${archive}" -C "${unpack}"
    [[ -d "${unpack}/bot" ]] || { echo "❌ 压缩包内缺少 bot/ 目录" >&2; exit 1; }
    backup_dir "${dst}"
    sync_dir_inplace "${unpack}/bot" "${dst}"

    if docker inspect qqbot-nonebot-1 --format '{{range .Mounts}}{{.Destination}}{{"\n"}}{{end}}' 2>/dev/null | grep -qx '/app/bot'; then
        docker restart qqbot-nonebot-1 >/dev/null
        if ! check_container_healthy qqbot-nonebot-1 20; then
            echo "❌ nonebot 健康检查失败，正在回滚" >&2
            if [[ -d "${dst}.prev" ]]; then
                sync_dir_inplace "${dst}.prev" "${dst}"
                docker restart qqbot-nonebot-1 >/dev/null || true
            fi
            exit 1
        fi
        echo "✅ nonebot 部署成功"
    else
        echo "⚠️  当前 qqbot-nonebot-1 未挂载 /app/bot -> ${dst}，请启用 docker-compose.live.yml 后执行 up -d --no-deps nonebot"
    fi
}

for svc in "$@"; do
    case "${svc}" in
        frontend) deploy_frontend ;;
        admin)    deploy_admin ;;
        nonebot)  deploy_nonebot ;;
        *)
            echo "❌ 未知服务: ${svc}（仅支持 frontend | admin | nonebot）" >&2
            exit 1
            ;;
    esac
done

rm -rf "${STAGE_DIR}"
echo "🎉 全部目标服务处理完成: $*"
