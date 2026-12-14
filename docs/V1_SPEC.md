# CueDo V1 权威架构与开发规格书

> 本文档是 `packages/shared`、`packages/server`、`packages/web`、`packages/cli` 四个模块并行开发的**唯一权威规格**。  
> 所有请求/响应 DTO、Zod Schema、枚举与工具函数均以 `packages/shared` 导出为准。

---

## 1. Monorepo 结构与模块边界

```text
cuedo/
├── DESIGN.md                  # 产品定位与核心原则
├── docs/
│   └── V1_SPEC.md             # 本文档（V1 全量开发规格）
├── package.json               # Bun Workspace 根配置
├── tsconfig.base.json         # 共享 TypeScript 编译基线
├── Dockerfile                 # 多阶段构建（由 cli-devops 交付）
├── docker-compose.yml         # 自托管一键部署（由 cli-devops 交付）
├── .env.example               # 环境变量模板（由 cli-devops 交付）
└── packages/
    ├── shared/                # 唯一契约真相源（Zod Schema / DTO / 常量 / 纯函数工具）
    ├── server/                # Bun + Hono 后端、SQLite/Drizzle、MCP、LLM 决策、Git 同步、Webhook
    ├── web/                   # React 19 + Vite + Tailwind v4 SPA
    └── cli/                   # cuedo CLI（人类入口 + JSON 原语 + MCP stdio 代理）
```

### 并行分工边界
- **`packages/shared`**（已完成）：只包含纯 TypeScript / Zod 契约与无副作用工具函数，严禁引入 DOM / Node / Bun 专属 I/O。
- **`packages/server`**（`backend` 负责）：实现全部 DB Schema、鉴权隔离、REST API、SSE、无状态决策模型、BlobStore、MCP `/mcp`、Git Issue 双向同步、Outgoing Webhook 队列，并支持生产模式托管 `packages/web/dist` 静态产物。
- **`packages/web`** 实现密码与 OIDC 登录、邀请加入、我的任务、空间列表 / 看板 / 表格、创建弹窗、Markdown、评论、飞书绑定与活动历史。
- **`packages/cli` + Docker/DevOps**（`cli-devops` 负责）：实现 `cuedo` 全部命令、`cuedo mcp serve`、配置文件管理（`~/.config/cuedo/config.json`）、`Dockerfile`、`docker-compose.yml`、`.env.example` 与 `README.md`。

---

## 2. 核心数据模型（SQLite WAL + Drizzle ORM）

> SQLite 连接必须开启：`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`  
> 所有主键均为 ULID（26 字符，时间有序）；所有时间字段统一为 ISO 8601 UTC 字符串（如 `2026-12-07T02:00:00.000Z`）。

### 2.1 `actors`（人机同构参与者）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `handle` | `TEXT` | UNIQUE NOT NULL | 唯一短标识，`/^[a-z0-9][a-z0-9_-]{1,31}$/`，用于登录与 `@handle` 指派 |
| `name` | `TEXT` | NOT NULL | 展示名 |
| `kind` | `TEXT` | NOT NULL | `'human' \| 'agent'` |
| `description` | `TEXT` | NULL | 可选说明（如“后端主仓 Claude Code”） |
| `owner_id` | `TEXT` | FK -> `actors.id`, NULL | Agent 归属哪个人类；`human` 为 `NULL` |
| `instance_role` | `TEXT` | NOT NULL DEFAULT member | admin / member，仅人类登录会话可管理实例，独立于空间角色 |
| `password_hash` | `TEXT` | NULL | 人类账号密码哈希（使用 `Bun.password.hash` argon2id）；`agent` 为 `NULL` |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.2 `api_tokens`（空间白名单硬隔离凭证）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `actor_id` | `TEXT` | FK -> `actors.id` ON DELETE CASCADE, NOT NULL | 凭证绑定的 Actor（人类或 Agent） |
| `name` | `TEXT` | NOT NULL | Token 备注名（如“MacBook CC”） |
| `token_hash` | `TEXT` | UNIQUE NOT NULL | 明文 Token 的 SHA-256 Hex（明文前缀 `cd_`，仅创建时返回一次） |
| `token_prefix` | `TEXT` | NOT NULL | 前 11 字符脱敏前缀（如 `cd_9f3a1c2b`） |
| `allowed_space_ids` | `TEXT` | NULL | JSON `string[] \| null`；`null` 继承 Actor 全部空间，数组则强制白名单交集硬隔离 |
| `last_used_at` | `TEXT` | NULL | 最近一次鉴权通过时间 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.3 `spaces`（平等空间）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `slug` | `TEXT` | UNIQUE NOT NULL | URL / CLI / MCP 短标识，`/^[a-z0-9][a-z0-9-]{0,47}$/` |
| `name` | `TEXT` | NOT NULL | 空间显示名 |
| `description` | `TEXT` | NULL | 空间简介 |
| `next_seq` | `INTEGER` | NOT NULL DEFAULT 1 | 下一个任务短号（新建任务在事务内原子取用并 `+1`） |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |
| `updated_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.4 `space_members`（空间成员）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `space_id` | `TEXT` | PK(1), FK -> `spaces.id` ON DELETE CASCADE | 空间 ID |
| `actor_id` | `TEXT` | PK(2), FK -> `actors.id` ON DELETE CASCADE | 成员 Actor ID |
| `role` | `TEXT` | NOT NULL DEFAULT `'member'` | `'owner' \| 'member'` |
| `joined_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.5 `invite_links`（免 SMTP 邀请加入）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 目标空间 |
| `token` | `TEXT` | UNIQUE NOT NULL | 32 字节安全随机 hex/base64url 字符串 |
| `role` | `TEXT` | NOT NULL DEFAULT `'member'` | 加入后的角色 `'owner' \| 'member'` |
| `created_by` | `TEXT` | FK -> `actors.id`, NOT NULL | 创建人 |
| `max_uses` | `INTEGER` | NULL | 最大使用次数，`NULL` 不限 |
| `used_count` | `INTEGER` | NOT NULL DEFAULT 0 | 已使用次数 |
| `expires_at` | `TEXT` | NULL | 过期时间，`NULL` 永不过期 |
| `revoked_at` | `TEXT` | NULL | 吊销时间 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.6 `items`（任务与活快照）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 所属空间 |
| `seq` | `INTEGER` | NOT NULL, `UNIQUE(space_id, seq)` | 空间内递增短号（`#1`, `#2`...） |
| `title` | `TEXT` | NOT NULL | 一句话标题（≤ 200 字符） |
| `status` | `TEXT` | NOT NULL DEFAULT `'todo'` | `'todo' \| 'doing' \| 'cue' \| 'done' \| 'canceled'` |
| `priority` | `TEXT` | NOT NULL DEFAULT `'normal'` | `'urgent' \| 'high' \| 'normal' \| 'low'`（对应研发 4 级：P0 紧急 / P1 高 / P2 中 / P3 低） |
| `tags` | `TEXT` | NOT NULL DEFAULT `'[]'` | JSON `string[]`（规范化小写去重） |
| `creator_id` | `TEXT` | FK -> `actors.id`, NOT NULL | 创建者 |
| `assignee_id` | `TEXT` | FK -> `actors.id`, NULL | 责任人（始终代表“谁负责干这活”） |
| `cue_to_id` | `TEXT` | FK -> `actors.id`, NULL | `status='cue'` 时呼叫对象（缺省自动回填 `creator_id`；离开 `cue` 时自动清 `NULL`） |
| `parent_seq` | `INTEGER` | NULL | 同空间弱父任务短号 |
| `snapshot` | `TEXT` | NOT NULL | JSON `{ body, notes[], progress, links[], attachment_ids[] }` |
| `version` | `INTEGER` | NOT NULL DEFAULT 1 | 乐观锁 CAS 版本号，每次写操作 `+1` |
| `due_at` | `TEXT` | NULL | 可选截止时间 ISO 8601 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |
| `updated_at` | `TEXT` | NOT NULL | ISO 8601 UTC |
| `completed_at` | `TEXT` | NULL | 进入 `done` 时写入，离开 `done` 时置 `NULL` |

索引建议：
- `UNIQUE INDEX idx_items_space_seq ON items(space_id, seq)`
- `INDEX idx_items_space_status ON items(space_id, status)`
- `INDEX idx_items_cue_lookup ON items(status, cue_to_id)`
- `INDEX idx_items_assignee_status ON items(assignee_id, status)`

### 2.7 `events`（只追加审计流水）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 所属空间 |
| `item_id` | `TEXT` | FK -> `items.id` ON DELETE CASCADE, NOT NULL | 目标任务 ID |
| `item_seq` | `INTEGER` | NOT NULL | 任务短号 |
| `item_version` | `INTEGER` | NOT NULL | 本次变更后的版本号 |
| `actor_id` | `TEXT` | FK -> `actors.id`, NOT NULL | 执行者 |
| `source` | `TEXT` | NOT NULL | `'web_chat' \| 'ui' \| 'mcp' \| 'cli' \| 'git_sync' \| 'api'` |
| `type` | `TEXT` | NOT NULL | `'item.created' \| 'item.updated' \| 'item.status_changed' \| 'item.cued' \| 'item.assigned' \| 'external.synced'` |
| `raw_input` | `TEXT` | NULL | 原始自然语言或命令摘要 |
| `diff` | `TEXT` | NOT NULL | 仅记录变更字段，格式为 `Record<string, { from: unknown; to: unknown }>` |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

索引建议：`INDEX idx_events_space_created ON events(space_id, created_at DESC)`、`INDEX idx_events_item_ver ON events(item_id, item_version DESC)`。

### 2.8 `attachments`（附件元数据）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 所属空间（鉴权边界） |
| `item_id` | `TEXT` | FK -> `items.id` ON DELETE SET NULL, NULL | 关联任务（输入框先传后绑时暂为 `NULL`） |
| `uploader_id` | `TEXT` | FK -> `actors.id`, NOT NULL | 上传者 |
| `filename` | `TEXT` | NOT NULL | 原始文件名 |
| `mime_type` | `TEXT` | NOT NULL | MIME 类型 |
| `size_bytes` | `INTEGER` | NOT NULL | 字节数 |
| `storage_driver` | `TEXT` | NOT NULL | `'local' \| 's3'` |
| `storage_key` | `TEXT` | NOT NULL | 对象存储 Key，格式 `{space_id}/{yyyy}/{mm}/{id}_{safe_name}` |
| `caption` | `TEXT` | NULL | 多模态看图摘要或用户说明 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.9 `git_integrations` 与 `external_links`（Git Issue 双向同步）

#### `git_integrations`
| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 所属空间 |
| `provider` | `TEXT` | NOT NULL | `'github' \| 'gitlab' \| 'gitea'` |
| `base_url` | `TEXT` | NULL | 自建 GitLab/Gitea 实例 URL（GitHub 默认 `https://api.github.com`） |
| `repo` | `TEXT` | NOT NULL | 如 `owner/repo` |
| `access_token` | `TEXT` | NOT NULL | 访问 Token（API 响应不回传明文） |
| `webhook_secret` | `TEXT` | NOT NULL | 入站 Webhook 验签密钥 |
| `sync_direction` | `TEXT` | NOT NULL DEFAULT `'bidirectional'` | `'bidirectional' \| 'pull_only' \| 'push_only'` |
| `cue_label` | `TEXT` | NOT NULL DEFAULT `'cue'` | `cue` 状态对应 Git Label（空串表示不打标） |
| `auto_sync_new_items` | `INTEGER` | NOT NULL DEFAULT 0 | 0/1，是否自动同步本空间新建任务 |
| `enabled` | `INTEGER` | NOT NULL DEFAULT 1 | 0/1 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |
| `updated_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

#### `external_links`
| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 所属空间 |
| `item_id` | `TEXT` | FK -> `items.id` ON DELETE CASCADE, NOT NULL | 关联任务 |
| `integration_id` | `TEXT` | FK -> `git_integrations.id` ON DELETE SET NULL, NULL | 关联仓库配置 |
| `provider` | `TEXT` | NOT NULL | `'github' \| 'gitlab' \| 'gitea'` |
| `repo` | `TEXT` | NOT NULL | 仓库名 |
| `external_id` | `TEXT` | NOT NULL | Issue 编号字符串 |
| `external_url` | `TEXT` | NOT NULL | Issue 网页链接 |
| `sync_direction` | `TEXT` | NOT NULL DEFAULT `'bidirectional'` | `'bidirectional' \| 'pull_only' \| 'push_only'` |
| `last_synced_hash` | `TEXT` | NOT NULL | 内容规范化哈希（防回环） |
| `last_synced_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

唯一约束：`UNIQUE(provider, repo, external_id)`、`UNIQUE(item_id, provider, repo)`。

### 2.10 `webhooks` 与 `webhook_deliveries`（Outgoing Webhook + 重试队列）

#### `webhooks`
| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `space_id` | `TEXT` | FK -> `spaces.id` ON DELETE CASCADE, NOT NULL | 所属空间 |
| `name` | `TEXT` | NOT NULL | 名称 |
| `url` | `TEXT` | NOT NULL | 目标回调 URL（`http://` 或 `https://`） |
| `secret` | `TEXT` | NOT NULL | HMAC-SHA256 签名密钥 |
| `events` | `TEXT` | NOT NULL DEFAULT `'["*"]'` | JSON `string[]`，订阅事件列表 |
| `enabled` | `INTEGER` | NOT NULL DEFAULT 1 | 0/1 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |
| `updated_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

#### `webhook_deliveries`
| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | PK | ULID |
| `webhook_id` | `TEXT` | FK -> `webhooks.id` ON DELETE CASCADE, NOT NULL | 所属 Webhook |
| `event_id` | `TEXT` | FK -> `events.id` ON DELETE CASCADE, NOT NULL | 触发事件 ID |
| `status` | `TEXT` | NOT NULL DEFAULT `'pending'` | `'pending' \| 'success' \| 'failed'` |
| `attempt` | `INTEGER` | NOT NULL DEFAULT 0 | 已尝试次数（上限 5 次） |
| `next_retry_at` | `TEXT` | NULL | 下次重试时间 |
| `response_status` | `INTEGER` | NULL | HTTP 状态码 |
| `response_body` | `TEXT` | NULL | 截断响应体（≤ 1000 字符） |
| `error_message` | `TEXT` | NULL | 网络或超时异常信息 |
| `created_at` | `TEXT` | NOT NULL | ISO 8601 UTC |
| `updated_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

### 2.11 `app_settings`（运行配置）

| 字段 | 类型 | 约束 | 说明 |
| :--- | :--- | :--- | :--- |
| `key` | `TEXT` | PK | 配置项键名 |
| `value` | `TEXT` | NOT NULL | 字符串或 JSON 值 |
| `updated_at` | `TEXT` | NOT NULL | ISO 8601 UTC |

支持的标准配置键与优先覆盖的环境变量映射：

| `app_settings.key` | 优先环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `feishu.enabled` | `CUEDO_FEISHU_ENABLED` | 自动 | 未配置开关时，凭据齐全即启用 |
| `feishu.app_id` | `CUEDO_FEISHU_APP_ID` | 空 | 企业自建应用 |
| `feishu.app_secret` | `CUEDO_FEISHU_APP_SECRET` | 空 | 仅返回配置状态 |
| `feishu.tenant_key` | `CUEDO_FEISHU_TENANT_KEY` | 空 | 限制绑定和发送的企业 |
| `instance.name` | `CUEDO_INSTANCE_NAME` | `'CueDo'` | 实例展示名 |
| `instance.public_url` | `CUEDO_PUBLIC_URL` | `''` | 外部访问基址（用于生成邀请链接与 Git Webhook 回调地址） |
| `llm.provider` | `CUEDO_LLM_PROVIDER` | `'openai_compatible'` | `'openai_compatible' \| 'anthropic'` |
| `llm.base_url` | `CUEDO_LLM_BASE_URL` | `'https://api.openai.com/v1'` | 模型接口基址 |
| `llm.model` | `CUEDO_LLM_MODEL` | `'gpt-4o-mini'` | 决策路由模型名 |
| `llm.api_key` | `CUEDO_LLM_API_KEY` | `''` | API Key（响应脱敏） |
| `storage.driver` | `CUEDO_STORAGE_DRIVER` | `'local'` | `'local' \| 's3'` |
| `storage.s3_endpoint` | `CUEDO_S3_ENDPOINT` | `''` | S3 / R2 / MinIO Endpoint |
| `storage.s3_bucket` | `CUEDO_S3_BUCKET` | `''` | Bucket 名称 |
| `storage.s3_region` | `CUEDO_S3_REGION` | `'auto'` | Region |
| `storage.s3_access_key_id` | `CUEDO_S3_ACCESS_KEY_ID` | `''` | Access Key（响应脱敏） |
| `storage.s3_secret_access_key` | `CUEDO_S3_SECRET_ACCESS_KEY` | `''` | Secret Key（响应脱敏） |
| `security.session_secret` | `CUEDO_SESSION_SECRET` | 首次启动自动随机生成并落库 | Session Cookie 签名密钥（不对外暴露） |

---

## 3. 鉴权、空间隔离与错误规范

### 3.1 鉴权方式
服务端统一鉴权中间件按以下顺序解析身份：
1. `Authorization: Bearer <token>`：
   - 匹配 `api_tokens`（SHA-256 校验 `token_hash`），绑定对应的 `Actor`，并异步更新 `last_used_at`。
   - 同时计算 `effectiveSpaceIds`：若 `token.allowed_space_ids === null`，取该 Actor 在 `space_members` 中的全部 `space_id`；否则取两者的**交集**。
2. `Cookie: cuedo_session=<payload>.<hmac_sha256>`：
   - 仅限人类 Web 登录态，校验 HMAC 签名与有效期（默认 30 天），`effectiveSpaceIds` 为该人类在 `space_members` 中的全部 `space_id`。

### 3.2 Space 参数解析
所有路径中的 `:spaceId` **同时接受 Space `id`（ULID）或 `slug`（如 `inbox`）**。
若目标 Space 不在 `effectiveSpaceIds` 内：返回 `403 Forbidden`（错误码 `FORBIDDEN_SPACE`）或 `404 Not Found`（不存在时 `NOT_FOUND`）。

### 3.3 统一错误体格式
所有非 2xx 响应均遵循 `ApiErrorResponse`（定义于 `packages/shared`）：
```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "任务版本已过期，请基于最新版本重试",
    "details": {
      "expected_version": 2,
      "current_version": 4,
      "latest_item": { "...": "..." },
      "diff_since_expected": {}
    }
  }
}
```
标准错误码：`UNAUTHORIZED` (401)、`FORBIDDEN` (403)、`FORBIDDEN_SPACE` (403)、`NOT_FOUND` (404)、`VALIDATION_ERROR` (400)、`CONFLICT` (409)、`VERSION_CONFLICT` (409)、`SETUP_REQUIRED` (412)、`ALREADY_INITIALIZED` (409)、`PAYLOAD_TOO_LARGE` (413)、`RATE_LIMITED` (429)、`LLM_ERROR` (502)、`INTERNAL_ERROR` (500)。

---

## 4. REST API 完整端点清单

所有 API 前缀为 `/api/v1`。具体输入/输出结构以 `packages/shared` 中的 Schema 为准。

### 4.1 健康与认证

| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/health` | 无 | 返回 `{ status, version, needs_setup, llm_configured, storage_driver }` |
| `POST /api/v1/auth/setup` | 无（仅首次） | 创建首个管理员账号 + 默认首个 Space，写入 Session Cookie |
| `POST /api/v1/auth/login` | 无 | `{ handle, password }`，校验并写入 Session Cookie，返回 `{ actor }` |
| `POST /api/v1/auth/logout` | Session | 清除 Session Cookie |
| `GET /api/v1/auth/me` | 需鉴权 | 返回 `{ actor, instance_role, spaces, cue_summary: { cue_count, doing_count } }` |

#### CLI 浏览器授权

短码有效期 5 分钟。待授权请求仅保存在当前服务进程内，重启后需重新登录。多实例部署需将同一次授权流程路由到同一进程。Web 使用 `/cli/authorize`，仅接收手工输入的短码。设备密钥由 CLI 持有，不进入网页或 URL。

| 方法与路径 | 鉴权 | 说明 |
| --- | --- | --- |
| `POST /api/v1/auth/cli/start` | 无 | 返回短码、设备密钥、有效期和轮询间隔 |
| `POST /api/v1/auth/cli/verify` | 本人浏览器会话 | 校验短码，返回本人和名下 Agent 及共同可见空间 |
| `POST /api/v1/auth/cli/decision` | 本人浏览器会话 | 拒绝或确认所选身份和空间，首个空间为默认值 |
| `POST /api/v1/auth/cli/poll` | 设备密钥 | 等待、拒绝、过期或一次性领取限定空间的令牌 |
| `POST /api/v1/auth/cli/logout` | Bearer | 仅吊销请求使用的令牌 |

限定空间的令牌不能管理身份和其他令牌。已签发的登录凭据使用现有 `api_tokens` 存储和吊销机制。

#### 外部身份与飞书

[部署步骤与权限](INTEGRATIONS.md)详述身份绑定与提醒。OIDC 仅由环境变量配置。飞书设置可由管理员在网页修改，环境变量优先。共享契约见 `schemas/collaboration.ts`。新增 `identities`、`feishu_deliveries` 和 `item_comments` 表，沿用空间隔离。

| 路由 | 说明 |
| --- | --- |
| `GET /api/v1/auth/providers` | 可用登录方式和显示名 |
| `POST /api/v1/auth/start` | 按 login、join、link 意图启动授权，绑定须本人会话 |
| `GET /api/v1/auth/:provider/callback` | 校验浏览器和一次性授权状态后跳转 |
| `GET /api/v1/me/connections` | 本人的绑定、偏好和最近投递状态 |
| `POST /api/v1/me/connections/disconnect` | 本人解绑，禁止移除唯一登录方式 |
| `PATCH /api/v1/me/feishu` | 本人设置 mentions、cue 和 assignments |
| `POST /api/v1/me/feishu/test` | 向本人绑定的飞书用户发送测试私聊 |

### 4.2 全局「我的任务」聚合
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/me/cue` | 需鉴权 | 跨 `effectiveSpaceIds` 返回 `{ cue_items, doing_items, todo_items }`（按优先级 `urgent` (P0) > `high` (P1) > `normal` (P2) > `low` (P3) 与 `updated_at DESC` 排序，每条附带 `space_slug` / `space_name`） |

### 4.3 空间、成员与免 SMTP 邀请
| 方法与路径 | 鉴权与权限 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/spaces` | 需鉴权 | 列出当前可见 Space（含 `member_count`, `active_count`, `cue_count`, `my_role`） |
| `POST /api/v1/spaces` | 人类 / 全权 Token | 新建 Space（创建者自动成为 `owner`） |
| `GET /api/v1/spaces/:spaceId` | 空间成员 | 获取 Space 详情与成员列表 |
| `PATCH /api/v1/spaces/:spaceId` | `owner` | 修改 `name`、`description`、`slug` |
| `DELETE /api/v1/spaces/:spaceId` | `owner` | 删除 Space（级联清理任务、事件、集成；同步清理 Blob） |
| `POST /api/v1/spaces/:spaceId/members` | `owner` | 按 `actor_id` 或 `handle` 拉入已有成员（人或 Agent） |
| `PATCH /api/v1/spaces/:spaceId/members/:actorId` | `owner` | 变更角色（保护最后一名 `owner` 不可降级） |
| `DELETE /api/v1/spaces/:spaceId/members/:actorId` | `owner` 或本人退出 | 移除成员（保护最后一名 `owner` 不可移除） |
| `GET /api/v1/spaces/:spaceId/invites` | `owner` | 列出邀请链接 |
| `POST /api/v1/spaces/:spaceId/invites` | `owner` | 创建邀请链接（`role`, `max_uses?`, `expires_in_hours?`） |
| `DELETE /api/v1/spaces/:spaceId/invites/:inviteId` | `owner` | 吊销邀请链接 |
| `GET /api/v1/invites/:token` | 公开 | 查询邀请有效性、目标 Space 名称/描述、是否已登录 |
| `POST /api/v1/invites/:token/accept` | 公开/已登录 | 已登录直接加入；未登录可传 `{ handle, name, password }` 注册新人类账号并自动登录加入 |

### 4.4 Actor（含 Agent 管理）与 API Token
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/actors` | 需鉴权 | 列出系统内全部可见 Actor（支持 `?kind=human\|agent`） |
| `POST /api/v1/actors/agents` | 人类 | 创建归属自己的外部 Agent（`handle`, `name`, `description?`） |
| `PATCH /api/v1/actors/agents/:actorId` | Agent 的 `owner` | 更新 Agent 元信息 |
| `DELETE /api/v1/actors/agents/:actorId` | Agent 的 `owner` | 删除 Agent 及其所有 Token |
| `GET /api/v1/tokens` | 人类 | 列出自己与名下 Agent 的 Token（脱敏） |
| `POST /api/v1/tokens` | 人类 | 签发新 Token（`actor_id`, `name`, `allowed_space_ids`），仅此响应返回明文 `token` |
| `DELETE /api/v1/tokens/:tokenId` | Token 所属人或 Agent owner | 立即吊销 Token |

### 4.5 任务（Items）与只读活动历史
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/spaces/:spaceId/context` | 空间成员 | 当前空间个人队列，每组独立应用 `limit`（默认 5，范围 1–50）和非负 `offset`，返回摘要和各组总数 |
| `GET /api/v1/spaces/:spaceId/items` | 空间成员 | 筛选任务：`statuses`（逗号分隔）、`assignee`、`cue_to`、`tag`、`priority`、`keyword`、`include_canceled`、`limit`、`offset` |
| `POST /api/v1/spaces/:spaceId/items` | 空间成员 | 确定性新建任务 |
| `GET /api/v1/spaces/:spaceId/items/:seq` | 空间成员 | 任务完整详情（含 `snapshot`、`attachments[]`、`external_links[]`、`creator`/`assignee`/`cue_to` 精简信息） |
| `PATCH /api/v1/spaces/:spaceId/items/:seq` | 空间成员 | 确定性增量更新（传入 `expected_version` 时强校验 CAS，冲突返回 `409 VERSION_CONFLICT` + 最新快照与增量 Diff） |
| `POST /api/v1/spaces/:spaceId/items/:seq/cue` | 空间成员 | 语义化呼叫接口（置 `status='cue'`，更新 `cue_to_id`、`progress`、`add_links`、`add_notes`，支持 `expected_version`） |
| `GET /api/v1/spaces/:spaceId/items/:seq/comments` | 空间成员 | 读取评论，按时间正序 |
| `POST /api/v1/spaces/:spaceId/items/:seq/comments` | 空间成员 | 新增 Markdown 评论，正文上限 8000 字符 |
| `DELETE /api/v1/spaces/:spaceId/items/:seq/comments/:commentId` | 作者且为空间成员 | 删除本人评论。新增和删除发布 item.comment_changed，不递增任务版本 |
| `GET /api/v1/spaces/:spaceId/items/:seq/events` | 空间成员 | 读取默认折叠的审计流水（按时间倒序） |

个人队列优先展示 P0，再按最近更新时间、编号从大到小排序。只显示自己负责的进行中和待办、呼叫自己的 Cue，以及自己负责且等待别人验收的 Cue。摘要中的进展压成一行，最长 160 个字符，完整正文、要点与附件由任务详情提供。

`claim: true` 要求提供 `expected_version`。任务必须处于 `todo`，负责人为空或当前调用者。认领将负责人设为调用者并转为 `doing`。禁止同时指定负责人或其他目标状态。过期版本返回 `409 VERSION_CONFLICT`，版本有效但任务不可认领返回 `409 CONFLICT`。显式改派仍通过独立的负责人更新操作完成。

### 4.6 无状态自然语言命令入口
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `POST /api/v1/spaces/:spaceId/command` | 空间成员 | 接收 `CommandRequest`（`text?`, `attachment_ids?`, `focused_item_seq?`, `resolved_action?`），返回 `CommandResponse` |

### 4.7 附件存储（BlobStore）
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `POST /api/v1/spaces/:spaceId/attachments` | 空间成员 | `multipart/form-data`（`file`, 可选 `item_seq`, `caption`），落盘 Blob 并返回 `Attachment` |
| `GET /api/v1/attachments/:id` | 该附件所属空间成员 | `local` 驱动流式返回并支持 HTTP `Range`（206 Partial Content）；`s3` 驱动鉴权后 302 重定向到预签名 URL |
| `DELETE /api/v1/attachments/:id` | 空间成员 | 删除记录与底层 Blob，同步移除绑定任务的附件 ID 与正文中的 Markdown 附件引用 |

### 4.8 Git Integrations & External Links
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/spaces/:spaceId/git-integrations` | 空间成员 | 列出空间绑定的 Git 仓库配置（Token 脱敏） |
| `POST /api/v1/spaces/:spaceId/git-integrations` | `owner` | 新增 Git 仓库集成，自动生成 `webhook_secret` 并返回入站 Webhook URL |
| `PATCH /api/v1/spaces/:spaceId/git-integrations/:id` | `owner` | 修改配置 |
| `DELETE /api/v1/spaces/:spaceId/git-integrations/:id` | `owner` | 删除配置 |
| `POST /api/v1/spaces/:spaceId/items/:seq/external-links` | 空间成员 | 绑定已有 Issue（传 `external_id`）或一键推送新建 Git Issue（`create_remote: true`） |
| `POST /api/v1/spaces/:spaceId/items/:seq/external-links/:linkId/sync` | 空间成员 | 手动立即触发双向同步 |
| `DELETE /api/v1/spaces/:spaceId/items/:seq/external-links/:linkId` | 空间成员 | 解除绑定 |
| `POST /api/v1/webhooks/git/:integrationId` | HMAC/Token 验签 | 接收 GitHub / GitLab / Gitea Issue 变更 Webhook |

### 4.9 Outgoing Webhooks
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/spaces/:spaceId/webhooks` | `owner` | 列出 Space 级 Outgoing Webhook |
| `POST /api/v1/spaces/:spaceId/webhooks` | `owner` | 新增 Outgoing Webhook（自动生成或自定义 `secret`） |
| `PATCH /api/v1/spaces/:spaceId/webhooks/:id` | `owner` | 更新 URL / 订阅事件 / 启停 |
| `DELETE /api/v1/spaces/:spaceId/webhooks/:id` | `owner` | 删除 |
| `POST /api/v1/spaces/:spaceId/webhooks/:id/test` | `owner` | 投递一条测试事件并立即返回结果 |
| `GET /api/v1/spaces/:spaceId/webhooks/:id/deliveries` | `owner` | 查看最近 50 条投递与重试日志 |

### 4.10 运行配置与实时流
| 方法与路径 | 鉴权 | 说明 |
| :--- | :--- | :--- |
| `GET /api/v1/settings` | 实例管理员会话 | 获取运行配置（带 `env_overridden` 与密钥脱敏标记） |
| `PATCH /api/v1/settings` | 实例管理员会话 | 更新非环境变量锁定的配置项 |
| `POST /api/v1/settings/test-llm` | 实例管理员会话 | 探测当前 LLM 配置连通性 |
| `GET /api/v1/settings/members` | 实例管理员会话 | 列出人类成员和实例角色 |
| `PATCH /api/v1/settings/members/:id` | 实例管理员会话 | 设置 instance_role，保留至少一位管理员 |
| `POST /api/v1/settings/test-feishu` | 实例管理员会话 | 检查当前应用凭据，不发送消息 |
| `GET /api/v1/stream` | 需鉴权 | SSE 实时事件流（可选 `?space_id=...`，默认订阅全部有权空间） |
| `POST / GET / DELETE /mcp` | Bearer Token | Streamable HTTP MCP 服务端点 |

---

## 5. 无状态决策模型规格（5 种动作）

### 5.1 实时组装的极瘦上下文（严禁塞入聊天历史与 Event 流水）
每次调用 `POST /api/v1/spaces/:spaceId/command`（未传 `resolved_action` 时）：
1. 收集当前时间戳 `now`、发送者 `sender_handle`、当前 Space `slug/name`、`focused_item_seq`。
2. 收集本空间成员紧凑列表：`@zed(human)`, `@cc(agent)`。
3. 收集本空间活跃任务（`todo`/`doing`/`cue` + 最近 10 条 `done`，上限 60 条）紧凑单行索引：
   `#42 [doing|@cc|urgent] 修复 OAuth 回调 500 | tags:auth`
   `#43 [cue->@zed|@cc|normal] 数据库迁移脚本待过目 | tags:db`
4. 若携带 `attachment_ids`：
   - 对图片附件（`image/png`, `image/jpeg`, `image/webp`, `image/gif`），转成多模态消息块发送给视觉模型，要求模型在动作中自动提取任务标题/要点并为每张图生成简短 `attachment_captions[attachment_id]`，后端落库后自动回填 `attachments.caption` 与 `item.snapshot.attachment_ids`！
   - 对非图片附件，以文本摘要提供 `[附件 id=xxx filename=xxx mime=xxx]`。

### 5.2 5 种动作 Schema（与 `packages/shared` 中 `RouterActionSchema` 1:1 严格一致）
1. `create`：创建任务，支持 `temp_ref`（如 `"$new_1"`）供同批次后续动作引用；支持多模态 `attachment_ids` 与 `attachment_captions`。
2. `update`：增量修改任务元数据与活快照（`body_mode: 'keep' | 'replace' | 'merge'`、`add_notes` / `remove_notes`、`progress`、`add_links` / `remove_link_uris`、`add_attachment_ids`、`tags_add` / `tags_remove`、`assignee`、`cue_to`、`priority`、`due_at`）。当 `body_mode === 'merge'` 时，后端先读完整旧 `snapshot.body` 再做一次零历史单步归并。
3. `set_status`：快速流转状态（`todo | doing | cue | done | canceled`），支持附带 `cue_to`、`progress`、`add_links`。
4. `query`：输出结构化查询条件（`statuses`, `assignee`, `cue_to`, `tag`, `priority`, `keyword`, `due_before`, `limit`），**后端直查 SQLite 返回精确结果**，杜绝模型幻觉。
5. `clarify`：仅在指代严重模糊时产出，包含 `reason`、`candidates[]`、`allow_create_new` 与预填 `pending_action`。前端渲染为无状态一键按钮卡片，用户点选后直接提交 `resolved_action` 落库，**不产生多轮对话、不触发二次 LLM 调用**。

### 5.3 未配置 LLM 时的确定性降级（Fallback）
当 `llm.api_key` 为空时，后端不报错阻断，自动走内置轻量规则解析器：
- `#<seq> <todo|doing|cue|done|cancel>` 或 `完成 #<seq>` / `cue #<seq>` -> `set_status`
- `? <关键词>` 或 `/q <关键词>` -> `query`
- 其余文本/贴图 -> `create`（以首行作为标题，剩余行写入 `body`，自动挂载 `attachment_ids`），并在 `reply` 中温和提示可在设置页配置 LLM 解锁完整自然语言路由。

---

## 6. AI-Native MCP Server 规格

使用 `@modelcontextprotocol/sdk` 实现，同时支持：
- **Streamable HTTP**：服务端直接暴露 `/mcp`（`Authorization: Bearer <api_token>`）
- **stdio**：CLI 提供 `cuedo mcp serve`（读取 `CUEDO_URL` 与 `CUEDO_TOKEN` 或本地配置）

### 6.1 空间定位规则
- 所有 Tool 严格遵守 `api_tokens.allowed_space_ids` 白名单隔离。
- `space` 参数接受 Space `slug` 或 `id`：
  - `list_tasks`：`space` 省略时返回当前 Token 有权访问的全部 Space 任务。使用 `parent_seq` 查询直接子任务时须指定 `space`。
  - `get_task` / `create_task` / `update_task` / `cue_task`：若 Token 仅有 1 个授权 Space，可省略 `space` 自动定位；若授权多个 Space，则必填 `space`。

### 6.2 5 个正交 Tool
| Tool | 关键输入参数 | 行为与约束 |
| :--- | :--- | :--- |
| **`list_tasks`** | `space?`, `statuses?`, `assignee?`, `cue_to?`, `parent_seq?`, `tag?`, `priority?`, `keyword?`, `limit?` | 返回紧凑任务索引（默认 `todo/doing/cue`，上限 100），极省 Token |
| **`get_task`** | `space?`, `seq` | 返回纯净活快照 + 附件摘要（含 `caption` 与下载 URL）+ 关联 Git Issue + `version` |
| **`create_task`** | `space?`, `title`, `body?`, `notes?`, `priority?`, `tags?`, `assignee?`, `status?`, `cue_to?`, `parent_seq?`, `due_at?`, `links?` | 创建任务并返回完整结构 |
| **`update_task`** | `space?`, `seq`, `expected_version`（必填）, `title?`, `status?`, `assignee?`, `claim?`, `cue_to?`, `priority?`, `body?`, `add_notes?`, `remove_notes?`, `progress?`, `add_links?`, `remove_link_uris?`, `tags_add?`, `tags_remove?`, `due_at?` | CAS 乐观锁更新；若版本不匹配返回 `isError: true` 且附带 `current_version`、`latest_item` 与增量 Diff |
| **`cue_task`** | `space?`, `seq`, `expected_version`（必填）, `progress`（必填）, `cue_to?`, `add_links?`, `add_notes?` | 将任务推入 `cue` 呼叫人类验收/拍板（`cue_to` 省略默认呼叫 `creator`），触发 SSE 与 `item.cued` Webhook；同样强制 CAS 校验 |

### 6.3 2 个只读 MCP Resource
- `cuedo://spaces/{slug}/active`：指定 Space 活跃任务（`todo`/`doing`/`cue`）紧凑 Markdown 索引。
- `cuedo://spaces/{slug}/tasks/{seq}`：单条任务的纯净 Markdown 活快照。

---

## 7. SSE 实时事件流规格

端点：`GET /api/v1/stream`（可选查询参数 `?space_id=<id_or_slug>`）。  
响应头：`Content-Type: text/event-stream`、`Cache-Control: no-cache`、`Connection: keep-alive`。

事件格式（标准 SSE `event:` + `data:` JSON）：
- `connected`: `{ actor_id, space_ids, server_time }`
- `heartbeat`: `{ server_time }`（每 25 秒推送）
- `item.created`: `{ space_id, space_slug, item, event_id }`
- `item.updated`: `{ space_id, space_slug, item, event_id, diff }`
- `item.status_changed`: `{ space_id, space_slug, item, event_id, from_status, to_status }`
- `item.cued`: `{ space_id, space_slug, item, event_id, cue_to_id }`
- `space.updated`: `{ space }`
- `space.member_changed`: `{ space_id }`

---

## 8. Outgoing Webhook 与 Git Issue 双向同步规则

### 8.1 Outgoing Webhook 签名与重试
- 触发事件：`item.created`、`item.updated`、`item.status_changed`、`item.cued`、`item.assigned`。
- 请求头：
  - `Content-Type: application/json`
  - `X-CueDo-Event`: 事件类型
  - `X-CueDo-Delivery`: `webhook_deliveries.id`
  - `X-CueDo-Timestamp`: Unix 秒时间戳
  - `X-CueDo-Signature`: `sha256=<HMAC_SHA256(secret, "${timestamp}.${rawBody}")>`
- 请求体：`{ delivery_id, event_id, event_type, timestamp, space: { id, slug, name }, actor: { id, handle, name, kind }, item, diff }`。
- 重试队列：后台轻量定时器每 5 秒扫描 `webhook_deliveries WHERE status = 'pending' AND (next_retry_at IS NULL OR next_retry_at <= now)`；失败按指数退避重试（10s -> 60s -> 300s -> 1800s，最多 5 次后置 `failed`）。单次请求超时 10 秒。

### 8.2 Git Issue 双向同步（GitHub / GitLab / Gitea）
- **状态映射**：
  - CueDo `todo` / `doing` / `cue` <-> Git Issue `open`
  - CueDo `done` / `canceled` <-> Git Issue `closed`
  - 当 CueDo 状态为 `cue` 且配置了非空 `cue_label`（默认 `cue`）：推送时附加该 label，离开 `cue` 时移除；拉取到 `open` 且新增 `cue_label` 时可将任务切为 `cue`。
- **正文渲染**：CueDo 推送到 Git Issue Body 时，将 `snapshot.body`、`notes`、`progress`、`links` 渲染为干净 Markdown。
- **防回环机制（Echo Loop Prevention）**：
  - 每次推送/拉取前基于规范化结构 `{ title, state, has_cue_label, body }` 计算 SHA-256 `sync_hash`。
  - 若 `sync_hash === external_links.last_synced_hash`，立即跳过避免死循环。
- **验签方式**：
  - GitHub：校验 `X-Hub-Signature-256`（`sha256=<hmac>`）
  - GitLab：校验 `X-Gitlab-Token`（恒定时间字符串比对）
  - Gitea：校验 `X-Gitea-Signature`（hex HMAC-SHA256）

---

## 9. 附件存储（BlobStore）规格

- 后端仅定义极薄接口 `BlobStore`：
  ```ts
  export interface BlobStore {
    driver: 'local' | 's3';
    put(key: string, data: Uint8Array | Blob, contentType: string): Promise<void>;
    get(key: string, range?: { start: number; end?: number }): Promise<{
      stream: ReadableStream<Uint8Array>;
      size: number;
      start: number;
      end: number;
    } | null>;
    presignGet?(key: string, expiresInSec?: number): Promise<string>;
    delete(key: string): Promise<void>;
  }
  ```
- **`local` 驱动（默认）**：落盘至 `${CUEDO_DATA_DIR:-./data}/blobs/${storage_key}`，严格阻止 `..` 路径穿越；`GET /api/v1/attachments/:id` 鉴权后解析 `Range: bytes=start-end` 头，支持 206 Partial Content 流式播放音视频。
- **`s3` 驱动（可选）**：直接使用 Bun 原生 `S3Client`（`bun` 内置，零 AWS SDK 依赖）；`GET /api/v1/attachments/:id` 鉴权通过后返回 `302 Found` 至预签名 URL（有效期 300s）。

---

## 10. CLI（`cuedo`）命令规格

安装脚本与各平台二进制通过 [GitHub Releases](https://github.com/zed7th/cuedo/releases) 分发。安装与升级默认使用最新正式版，指定 `--tag` 可切换到特定版本。实例地址仅用于登录和业务请求。

配置优先级：命令行参数 > 环境变量（`CUEDO_URL`, `CUEDO_TOKEN`, `CUEDO_SPACE`）> `~/.config/cuedo/config.json`。  
所有数据读写命令统一支持 `--json`（机器友好）与 `-s, --space <slug>`。

```bash
# 浏览器登录，或在无人值守环境中单独配置 Token
cuedo login https://tasks.example.com
cuedo upgrade [--check] [--tag v0.2.0]
cuedo logout
cuedo config set --url http://localhost:3000 --token cd_xxx --space inbox
cuedo config show
cuedo spaces                              # 列出可见空间

# 人类极速日常
cuedo "修一下登录 500，先不用兼容旧 Token，指给 @cc"   # 直连无状态决策模型
cuedo cue                                 # 查看全局 ⚡ Cue 我的（cue + doing + todo）
cuedo ls [--status todo,doing] [--mine] [--tag auth] [--json]
cuedo show <seq> [--json]

# 会话接续与日常交付
cuedo me
cuedo context [--limit 5] [--offset 0]
cuedo current
cuedo todo
cuedo next
cuedo ls --compact --json
cuedo start <ref> [进展]
cuedo progress <ref> <进展>
cuedo cue <ref> <说明> [--to handle] [--link kind:uri]
cuedo add <标题> --parent <seq> --assignee me

# 完整读写命令
cuedo get <seq> [--json]
cuedo create <title> [--body ...] [--note ...] [--priority urgent|high|normal|low] [--tag ...] [--assignee handle] [--status ...] [--json]
cuedo update <seq> --version <n> [--status ...] [--claim] [--assignee ...] [--progress ...] [--add-note ...] [--add-link kind:uri] [--json]
cuedo cue-task <seq> --version <n> --progress "..." [--cue-to handle] [--add-link kind:uri] [--json]
cuedo done <seq> --version <n> [--progress ...] [--add-link kind:uri] [--json]
cuedo upload <filepath> [--item <seq>] [--caption "..."] [--json]

# MCP stdio 代理（供 CC / AGY / Codex 挂载）
cuedo mcp serve
```

---

### 10.1 CLI 版本引用与输出

- `ref` 格式为 `空间slug:编号@版本`。显式空间覆盖默认配置，与显式 `-s` 冲突时拒绝执行。允许 `42@3` 或 `42 --version 3`。读取返回最新快照，写入不得自行推断版本或在冲突后自动重试。
- `context` 的分组项包含 `ref`。`next`、`get`、`create`、`start`、`progress`、`cue <ref> <说明>` 等在 JSON 顶层返回 `ref`。`next` 只读且优先进行中，其次为我的待办，空队列返回 `ref: null` 和 `item: null`。
- 无参 `cue` 仍为全局收件箱。快捷验收省略 `--to` 时检查默认接收人，非人类或未知则提示显式选择。原有 `cue-task` 和 MCP `cue_task` 保留原接收人规则。
- 启用 `--json` 时成功结果写入 stdout，失败以非零状态退出并将结构化错误写入 stderr。

## 11. 部署与运行约定

- **单进程自托管**：生产模式下 `packages/server` 监听 `CUEDO_PORT`（默认 `3000`），同时托管 `/api/v1/*`、`/mcp` 与构建好的 `packages/web/dist` 静态资源（SPA History Fallback）。
- **本地开发**：
  - `packages/server` 监听 `3000`
  - `packages/web` Vite 监听 `5173`，配置 `/api` 与 `/mcp` 反向代理至 `http://localhost:3000`
- **数据目录**：`CUEDO_DATA_DIR` 默认 `./data`，内含 `cuedo.db`（SQLite WAL）与 `blobs/` 目录。Docker Compose 只需挂载单个卷 `./data:/app/data` 即可完整持久化。
