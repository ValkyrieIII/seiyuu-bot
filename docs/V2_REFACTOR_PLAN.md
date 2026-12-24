# seiyuu-bot v2 架构重构总体实施计划

> **分支策略**：新建 `refactor/v2` 分支演进，复用现有 Bot 核心业务与 MySQL 历史数据。  
> **演进原则**：采用**绞杀式四里程碑（M1 → M2 → M3 → M4）**逐步替换，每完成一个里程碑均可独立上线验收与回滚，确保线上 QQ 官方机器人服务零中断。

---

## 一、重构背景与目标

### 1. 现状痛点（基于线上实测）
- **本地磁盘强耦合**：线上 `/home/ubuntu/data/qqbot/images` 存有 `3,282` 个文件（`1.6 GB`，含 `125` 张最大 `6 MB` 的未压缩 PNG），上传、删图、预览、QQ 发图、`watchdog` 扫描五处直接读写本地文件系统。
- **小带宽瓶颈**：管理后台预览直接回源吐原图，QQ 官机发图走 `file_data`（Base64/分片）消耗服务器出口带宽。
- **进程耦合与安全缺失**：管理后台与 NoneBot 混在同一个 Python 进程中；前端暴露 HTTP `:5173`，缺少 HTTPS、登录鉴权与协作审核机制，无法安全对外开放共创。

### 2. 已验证的技术可行性
- **Cloudflare R2 + QQ 官机 URL 发图**：在腾讯云线上环境实测通过 `POST /v2/users/{openid}/files` 传入 `r2.dev` 链接，由腾讯服务器直接拉图 **5/5 全部成功（HTTP 200，平均 1.36s）**，源站图片出口带宽为 `0`。
- **服务器资源**：清理废弃 `maibot` 容器后，宿主机（2C 3.6G）当前可用内存 `2.5 GiB`、剩余磁盘 `16 GB`，足以平稳承载四容器架构。

### 3. 目标架构（极简四容器 + R2 全链路直连）

```mermaid
flowchart LR
    subgraph External["公网客户端与外部服务"]
        QQ["QQ 官方机器人平台"]
        Browser["管理后台浏览器<br/>(Canvas 本地压图)"]
        Agent["MCP / AI Agent<br/>(Bearer JWT)"]
        DNS["DuckDNS<br/>免费二级域名"]
    end

    subgraph Server["腾讯云服务器 (114.132.233.2 · 0 图片流量)"]
        Caddy["qqbot-frontend (Caddy 2)<br/>:80/:443 自动 HTTPS + SPA + 反代"]
        Bot["qqbot-bot (Python :8080)<br/>纯 NoneBot2 · 官机 WS + URL 发图"]
        Admin["qqbot-admin (Go :8000)<br/>Gin + GORM + JWT + S3 签名"]
        MySQL[("qqbot-mysql<br/>MySQL 8.0 :3306")]
    end

    subgraph R2["Cloudflare R2 对象存储"]
        R2Pub["公网只读端点<br/>(r2.dev / 自定义域名)"]
        R2Bucket[("Bucket: seiyuu-images<br/>images/ & thumbs/")]
        R2S3["S3 写入 API (CORS)"]
    end

    Browser -- "DNS 解析" --> DNS
    Browser -- "HTTPS JSON" --> Caddy
    Agent -- "HTTPS + Bearer" --> Caddy
    Caddy -- "/admin/api/*" --> Admin
    Caddy -- "/health" --> Bot

    QQ <-- "WS 收消息 / 传 R2 URL" --> Bot
    Bot -- "查图 / 签到 / 埋点" --> MySQL
    Admin -- "元数据 CRUD / 审核 / 指标" --> MySQL
    Admin -. "Head 核验 / 删图" .-> R2S3

    QQ == "旁路 GET 直拉图" ==> R2Pub
    Browser == "旁路 GET 预览缩略图" ==> R2Pub
    Browser == "旁路 Presigned PUT 直传" ==> R2S3

    R2Pub --> R2Bucket
    R2S3 --> R2Bucket
```

---

## 二、技术栈与依赖锁定

| 模块 | 技术选型 | 核心职责 | 备注 |
| :--- | :--- | :--- | :--- |
| **`qqbot-frontend`** | **Caddy 2** (`caddy:2-alpine`) + 重写后的现代前端 SPA | 自动 Let's Encrypt HTTPS、静态托管、单跳反代 `/admin/api/*` 与 `/health` | 直接替代旧 Nginx，消除双层反代 |
| **`qqbot-admin`** | **Go** (`Gin` + `GORM` + `aws-sdk-go-v2` + `bcrypt` + `JWT` + `x/time/rate`) | 鉴权与权限隔离、R2 Presigned PUT 签名与核验、图库/声优/别名/审核管理、观测性查询 | 单静态二进制（~20MB 内存），彻底脱离 NoneBot |
| **`qqbot-bot`** | **Python**（现有 `nonebot2` + `nonebot-adapter-qq`） | 仅保留 QQ 官机消息收发、URL 发图、签到冷却与观测性埋点 | 移除管理台路由与生产 `image_watcher` |
| **`qqbot-mysql`** | **MySQL 8.0**（复用现有数据卷） | 共享元数据存储 | 以 `database/migrations/*.sql` 为跨语言唯一契约 |
| **图片存储** | **Cloudflare R2**（S3 兼容） | 存储 WebP 原图与缩略图（10GB 免费 + 免出口流量费） | 需配 CORS 允许浏览器直传 PUT |

### 鉴权策略（定稿）
- **统一 JWT 双模鉴权**（`golang-jwt/jwt/v5` / `appleboy/gin-jwt`）：
  - **浏览器端**：签发至 `HttpOnly; SameSite=Lax` Cookie（生产启用 `Secure`），防 XSS、同域免手动拼 Header。
  - **MCP / Agent / 脚本端**：原生支持 `Authorization: Bearer <token>`，复用同一套 `/admin/api/*` 接口。
- **账号与角色（管理员统一发号）**：
  - `admin_users` 表存 `username`、`password_hash` (`bcrypt`)、`nickname`、`role`（`admin` / `trusted` / `contributor`）、`is_active`。
  - 管理员由环境变量自动初始化；**协作者不开放自助注册，统一由管理员在后台创建并下发账号**（支持指定 `contributor` / `trusted` 角色、重置密码或一键禁用，协作者登录后可自助改密）。
  - **默认全接口鉴权**，仅 `/health`、`/auth/login`、`/auth/logout` 公开（无注册入口，彻底杜绝外部批量注册）。

---

## 三、数据库共享契约（Python 与 Go 边界）

1. **单一事实来源**：所有表结构变更沉淀在 `database/migrations/*.sql`，由 Go 端统一维护执行；Python `qqbot-bot` 生产模式关闭自动 `create_all()` 改表。
2. **增量变更清单（100% 向后兼容）**：
   - **`images` 表扩展**：
     - `storage_key VARCHAR(512) NULL`（相对 Object Key，如 `images/冈田梦以/<sha256>.webp`，不存域名）
     - `thumb_key VARCHAR(512) NULL`（缩略图相对 Key，如 `thumbs/冈田梦以/<sha256>.webp`）
     - `status ENUM('active','pending','rejected') NOT NULL DEFAULT 'active'`（存量默认 `active`）
     - `uploaded_by BIGINT NULL`（关联 `admin_users.id`）
     - 保留原有 `file_path` 字段至全量迁移稳定后清理。
   - **新增 `admin_users` 表**：管理后台用户与角色状态。

---

## 四、分阶段里程碑与 DAG 实施顺序

```mermaid
flowchart LR
    P0["Phase 0<br/>R2 CORS/Token + DuckDNS"]
    M1["Milestone 1<br/>R2 迁图 + Bot URL 发图"]
    M2["Milestone 2<br/>Go admin-api + JWT + 直传"]
    M3["Milestone 3<br/>重写现代前端画廊/审核 UI"]
    M4["Milestone 4<br/>Caddy HTTPS + 正式对外开放"]

    P0 --> M1
    M1 --> M2
    M2 --> M3
    P0 --> M4
    M3 --> M4
```

### Phase 0：云端前置准备（人工配置，随时可先做）
- [x] **Cloudflare R2**：创建单桶读写 API Token（记录 `ENDPOINT` / `BUCKET` / `ACCESS_KEY_ID` / `SECRET_ACCESS_KEY` / `PUBLIC_BASE_URL`）；在 Bucket Settings 配置 **CORS** 允许 `PUT/GET` 及可选 `tmp/` 24h 生命周期清理。
- [x] **DuckDNS & 防火墙**：域名 `seiyuubot.duckdns.org` 已注册并解析至 `114.132.233.2`；腾讯云安全组已放行 `80` / `443`。

### Milestone 1：R2 图床迁移 + QQ 官机 URL 发图（已完成 ✅ · 2026-12-23）
- **目标**：率先解放腾讯云出口带宽，验证 R2 生产稳定性。
- **改动面**：
  - `database/migrations/001_add_storage_columns.sql` + `backend/bot/plugins/voice_actor/models.py`
  - `backend/bot/config.py` + `backend/bot/storage.py`（`LocalStorage` / `S3Storage` 双实现）
  - `scripts/migrate_images_to_r2.py`（幂等断点续传：大 PNG 压 WebP + 生成缩略图上传 R2 + 回写 `storage_key`/`thumb_key`）
  - `backend/bot/qq_official.py`（`_send_image` 优先直传 R2 HTTPS URL，查图仅限 `status='active'`）
- **验收结果（已线上实测通过）**：
  - [x] MySQL 冷备保存至 `backups/before_m1_20261223_171317.sql`，幂等迁移完成；
  - [x] 存量迁移完成：**`3,277` / `3,421` 张成功上传 R2 并回写 MySQL（0 失败）**，体积 **`1390.44 MB → 932.23 MB`（节省 `33.0%`）**；另有 `144` 条迁移前本地硬盘即不存在的历史死链记录；
  - [x] 线上 `qqbot-nonebot-1` 已切换 `seiyuu-bot-nonebot:v2-m1`，群聊 `签到` 实测走 R2 URL 发图成功（`request_logs.id=25154`，`image_id=1763`，`status=success`，`4625ms`），观测性接口 `/admin/api/readiness` 与 `/admin/api/metrics` 均正常；
  - [x] 宿主机 `/home/ubuntu/data/qqbot/images` 保留作只读冷备。

### Milestone 2：Go 重写独立 `admin-api`（Bot 与后台彻底解耦）
- **目标**：用轻量 Go 容器接管所有管理后台 API、鉴权、审核与 Presigned URL 直传，剥离 Python 管理路由。
- **改动面**：
  - 新建 `admin-api/`（`cmd/server/main.go`、`internal/{config,model,storage,auth,ratelimit,handler}`、`Dockerfile`、`go.mod`）
  - 精简 `backend/bot/main.py`（移除 Admin 路由挂载，生产关闭 `image_watcher`）
  - `docker-compose.yml` / `docker-compose.prod.yml`（拆出 `bot` 与 `admin` 双容器）
- **验收标准（DoD）**：
  - `qqbot-admin` 独立运行，内存 <30MB；
  - JWT 双模鉴权（Cookie + Bearer）、限流、SHA-256 去重、`presign → R2 PUT → confirm`、审核流与删图联动单测及集成测试全绿；
  - 重启/发版 `qqbot-admin` 时 `qqbot-bot` 的 QQ WebSocket 保持在线不中断。

### Milestone 3：重写现代前端（画廊浏览 + Canvas 压图直传 + 审核台）
- **目标**：将传统后台表格升级为手机/电脑均顺手的声优图库协作站。
- **改动面**：
  - 重写 `frontend/`（登录页与自助改密、声优画廊网格视图、移动端友好上传队列 + 浏览器原生 Canvas 压 WebP/缩略图并跳过 GIF/MP4、管理员待审核队列与账号发放/管理页、观测性概览页）
- **验收标准（DoD）**：
  - 前端构建通过；
  - 浏览器 Network 面板确认图片上传（PUT）与缩略图/大图预览（GET）100% 直连 R2，腾讯云仅收发轻量 JSON。

### Milestone 4：Caddy 替代 Nginx + 自动 HTTPS 正式上线
- **目标**：完成单层网关收敛，正式以免费 HTTPS 对外开放协作。
- **改动面**：
  - `frontend/Caddyfile` + `frontend/Dockerfile`（替换为 `caddy:2-alpine`，移除 `frontend/nginx.conf`）
  - 更新 `docker-compose.prod.yml` 暴露 `:80` / `:443`
- **验收标准（DoD）**：
  - DuckDNS 域名自动签发并续期 Let's Encrypt 证书；
  - 全链路端到端实测（管理员发号 → 协作者登录直传 → 管理员审核通过 → QQ 官机抽中发图）全部通过；
  - 线上稳定运行 7 天后归档清理宿主机旧 `/home/ubuntu/data/qqbot/images` 目录。

---

## 五、回滚与安全底线
- **数据零丢失**：M1 迁移期间保留服务器本地 `images/` 目录只读冷备至少 7 天，数据库保留原 `file_path` 字段，任何异常可一键切回本地模式。
- **密钥隔离**：R2 `AK/SK`、`JWT_SECRET`、`ADMIN_PASSWORD` 严禁入库或提交 Git，统一通过 `.env` 注入。
- **防刷控制**：`login`、`presign` 均启用令牌桶限流；单图严格限制 `≤ 5 MB` 且校验 `Content-Type` 白名单。
