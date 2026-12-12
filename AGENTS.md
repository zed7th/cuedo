# CueDo Agent 开发指南（AGENTS.md）

本文件面向协作开发 CueDo 的 AI Coding Agent（Antigravity、Claude Code、Codex 等）与团队开发者，定义仓库架构边界、唯一真相源规则、Hono v5 Agent-first 调试工作流与安全红线。

## 1. Monorepo 目录职责

CueDo 使用 Bun Workspaces 管理全栈代码：

- `packages/shared`（`@cuedo/shared`）：**全仓唯一真相源（Single Source of Truth）**，存放全部 Zod v4 Schema、领域常量、API/SSE/MCP/LLM 决策契约与共享纯函数。
- `packages/server`（`@cuedo/server`）：基于 **Hono v5** + **Drizzle ORM** + **SQLite WAL** 的后端服务，承载 `/api/v1/*` REST API、SSE 实时流、Streamable HTTP `/mcp`、Outgoing Webhook、Git Issue 双向同步、BlobStore（Local / S3）及生产 SPA 静态资源托管。
  - `src/index.ts`：生产/开发 HTTP 监听入口（`Bun.serve`）。
  - `src/app.ts`：`createApp(options)` 应用工厂（供生产、测试与 `@hono/cli` 共享）。
  - `src/hono-entry.ts`：专供 `@hono/cli` 使用的**纯内存测试入口**（`:memory:` SQLite + 隔离临时目录 + 空 `env`，绝不触碰宿主机 `./data` 或 `.env`）。
- `packages/web`（`@cuedo/web`）：React 19 + Vite 8 + Tailwind CSS v4 前端应用（对话式万能输入框、全局 `⚡ Cue 我的`、空间列表与 4 列 Nano 看板）。
- `packages/cli`（`@cuedo/cli`）：`cuedo` 命令行客户端与本地 stdio MCP 代理（`cuedo mcp serve`）。
- `skills/cuedo/SKILL.md`：面向外部 Agent 使用 CueDo 任务总线的协作契约技能。
- `.agents/skills/hono/SKILL.md`：项目级 Hono v5 开发技能（含 Hono v5 API 与 `@hono/cli` 规范）。

## 2. 核心架构与编码规范

1. **`packages/shared` 唯一真相源**：
   - 新增或修改接口请求/响应、任务状态枚举、错误码、SSE 事件或 MCP 工具参数时，**必须先在 `packages/shared` 中更新 Zod Schema 与导出类型**，再同步 `server` / `web` / `cli`。
   - 严禁在子包中重复定义或手写与 `@cuedo/shared` 漂移的契约类型。
2. **保留既有安全与鉴权边界**：
   - 后端统一保留自研 HMAC-SHA256 Session Cookie（人类 Web）与 SHA-256 哈希 `cd_` Bearer Token（空间白名单交集硬隔离），以及基于 `expected_version` 的乐观锁 CAS 409 Diff 机制。
3. **中文注释与清晰语义**：
   - 新增或修改的代码注释、JSDoc 说明、错误提示与文档统一使用简洁准确的**中文**（专有技术术语保留英文原词）。
4. **前端 Linear Light-First 设计系统与 shadcn/ui 规范**：
   - 后续所有 `packages/web` UI 开发必须遵循 [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) 的 Linear 浅色优先材质、双主题 Token 与视觉红线，优先复用 `packages/web/src/components/ui/` 中的标准 shadcn/ui 原语组件，严禁出现原生 `<select>` / checkbox。

## 3. Hono v5 Agent-first 验证工作流

后端修改或接口排查**优先使用 `@hono/cli`（基于 `app.request()` 内存态直调）与 `bun test`**，无需启动端口即可毫秒级验证：

```bash
# 1. 列出当前全部已挂载的 Hono 路由（无需读源码或起端口）
bun --cwd packages/server hono routes src/hono-entry.ts

# 2. 发送单次内存态请求（例：健康检查）
bun --cwd packages/server hono request /api/v1/health src/hono-entry.ts

# 3. 执行多步有状态验证流（Cookie 与内存 SQLite 在同一 batch 内自动延续）
bun --cwd packages/server hono batch - src/hono-entry.ts <<'EOF'
{"path":"/api/v1/health","expect":{"status":200,"body":{"status":"ok"}}}
{"method":"POST","path":"/api/v1/auth/setup","body":{"handle":"zed","name":"Zed","password":"password123"},"expect":{"status":201}}
{"path":"/api/v1/auth/me","expect":{"status":200,"body":{"actor":{"handle":"zed"}}}}
EOF
```

### 运维与进程安全红线

- **禁止私自启动常驻 dev server**（如后台挂起 `bun run dev` / `vite` 占用宿主机端口）来“顺手测一下接口”；所有后端接口验证均通过 `@hono/cli` 或 `bun test`（使用内存库或独立临时目录）完成。
- **严禁执行 `pkill`、`killall`、`kill -9` 等宽泛杀进程命令**，避免误杀宿主机其他运行中的服务或容器进程。
- **禁止污染持久化数据与密钥**：测试代码严禁读写仓库根目录 `./data/` 或真实 `.env`；提交前务必核对 `git status`，确保绝不提交 `.env`、`data/`、`node_modules/`、`dist/` 或任何真实密钥。

## 4. 变更提交前必跑门禁

任何代码或依赖变更提交前，必须在仓库根目录依次通过：

```bash
bun run typecheck
bun test
bun run build
```
