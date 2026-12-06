# CueDo

> **对人像 Todo + IM 一样零摩擦，对外部 AI Agent 像开放协议一样纯净；只管“意图路由、活快照与 Cue 闭环”，绝不抢“执行大脑”的活。**

**CueDo**（`Cue` 呼叫信号 + `Do` 行动执行）是一款面向 **OPC（一人公司）** 与 **≤ 9 人微团队**的自托管 **对话式 Todo + Nano Linear + AI-Native 开放任务总线**。单容器 Docker Compose 一键部署，内置 SQLite WAL 与本地附件存储，原生开放 **MCP、CLI、REST、SSE、Outgoing Webhook 与 Git Issue 双向同步**。

---

## 核心理念

- **对话即任务，消灭表单**：底部无状态万能输入框，支持自然语言与 `Cmd+V` 贴图多模态输入，一句话完成建单、补充要求、改状态、查询与一键撤销（带紧凑 Diff 回执，绝不沉淀聊天水楼）。
- **活快照是唯一真相（Living Snapshot）**：每条任务仅维护干净的 `body`、`notes[]`、`progress`、`links[]` 与 `attachments[]`。人类一眼看清现状，外部 Agent 拉取零 Context Rot；审计流水 `events` 默认折叠，专供一键 Undo 与 Webhook 推送。
- **N 个平等空间 + 全局 `⚡ Cue 我的`**：自由创建任意数量平等 `Space`（单人天然私密，拉人/拉 Agent 即协作）；顶部全局 `⚡ Cue 我的` 跨空间汇总需要你验收/拍板的 `cue` 任务与正在推进的 `doing` 任务；每个空间支持极简列表与 **4 列 Nano 看板（`todo` / `doing` / `cue` / `done`）**。
- **`cue` 状态与人机同构闭环**：人类与外部 Agent（Claude Code、Antigravity、Codex、OpenClaw 等）在底层均为同构 `Actor`，拥有空间白名单硬隔离的 `cd_` API Token。Agent 干完待验收或遇阻需拍板时，一律调用 `cue_task` 推入 `cue` 呼叫人类（绝不擅自标 `done`），并通过 `expected_version` CAS 乐观锁与 409 Diff 避免覆写人类最新补充的约束。

---

## 30 秒 Docker Compose 部署

### 1. 准备配置并启动

```bash
git clone <your-cuedo-repo-url> cuedo
cd cuedo

# 复制环境变量模板（不填 LLM API Key 也可通过内置规则引擎开箱即用）
cp .env.example .env

# 预先创建持久化数据目录（确保当前用户拥有写入权限）
mkdir -p ./data

# 一键构建并后台启动
docker compose up -d --build
```

### 2. 初始化与健康检查

```bash
# 确认服务已就绪
curl http://localhost:3000/api/v1/health
```

打开浏览器访问 `http://localhost:3000`，完成首次管理员账号与默认空间初始化即可使用。所有数据（`cuedo.db` SQLite WAL 与 `blobs/` 本地附件）均持久化在 `./data` 目录，备份只需打包该目录。

> [!TIP]
> 无需重启容器：也可以在启动后进入 Web **设置页** 动态填写/切换 LLM 模型与 API Key，并一键测试连通性；若已在 `.env` 中设置对应变量，环境变量将优先覆盖并锁定。

---

## 接入外部 AI Agent（Claude Code / Antigravity / Codex）

### 第一步：签发空间隔离的 Agent Token

1. 在 CueDo Web 界面进入 **设置 -> Agent 与 API Token**。
2. 创建一个外部 Agent（例如 handle 填 `cc` 或 `agy`），并将其拉入需要协作的 Space。
3. 为该 Agent 签发一枚 API Token（明文前缀 `cd_`，仅展示一次），并勾选 **允许访问的空间白名单** 实现硬隔离。

### 第二步：挂载 MCP Server（二选一）

CueDo 原生暴露 5 个正交 Tool（`list_tasks`、`get_task`、`create_task`、`update_task`、`cue_task`）与 2 个只读 Resource（`cuedo://spaces/{slug}/active`、`cuedo://spaces/{slug}/tasks/{seq}`）。

#### 方式 A：直连服务端 Streamable HTTP `/mcp`（零本地安装，推荐）

```json
{
  "mcpServers": {
    "cuedo": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer cd_your_agent_token"
      }
    }
  }
}
```

#### 方式 B：通过本地 `cuedo mcp serve`（stdio 代理）

```json
{
  "mcpServers": {
    "cuedo": {
      "command": "cuedo",
      "args": ["mcp", "serve"],
      "env": {
        "CUEDO_URL": "http://localhost:3000",
        "CUEDO_TOKEN": "cd_your_agent_token",
        "CUEDO_SPACE": "inbox"
      }
    }
  }
}
```

### 第三步：安装官方 Agent Skill（`skills/cuedo/SKILL.md`）

将仓库内置的 [skills/cuedo/SKILL.md](skills/cuedo/SKILL.md) 复制或链接至你的外部 Agent 技能目录，教 Agent 严格遵守“先领活 `doing` -> 一句话 `progress` -> 干完/遇阻一律 `cue_task` 呼叫人类 -> 遇 `409 VERSION_CONFLICT` 先读最新 Diff 对齐 -> 按需 `cuedo download` 看报错截图”协作契约：

```bash
# Claude Code 用户级技能目录
mkdir -p ~/.claude/skills/cuedo
cp skills/cuedo/SKILL.md ~/.claude/skills/cuedo/SKILL.md

# Antigravity / 通用 .agents 技能目录
mkdir -p ~/.agents/skills/cuedo
cp skills/cuedo/SKILL.md ~/.agents/skills/cuedo/SKILL.md
```

---

## `cuedo` CLI 安装与常用命令速查

### 获取 `cuedo` 二进制

- **Docker 容器内已预装**：`docker compose exec cuedo cuedo --help`
- **宿主机从源码编译单文件原生二进制**（需 Bun 1.3+）：
  ```bash
  bun install
  bun build packages/cli/src/index.ts --compile --outfile ~/.local/bin/cuedo
  ```

### 配置优先级与初始化

优先级：`CLI Flags (--url / --token / -s)` > `环境变量 (CUEDO_URL / CUEDO_TOKEN / CUEDO_SPACE)` > `~/.config/cuedo/config.json`（自动设置 `0600` 权限）。

```bash
cuedo config set --url http://localhost:3000 --token cd_xxx --space inbox
cuedo config show
cuedo spaces
```

### 人类极速日常命令

```bash
# 自然语言一句话建单/更新/状态流转/查询（支持 --file 附带本地报错截图）
cuedo "修一下登录回调 500，先不用兼容旧 Token，指给 @cc"
cuedo "看下这个报错栈，挂到 #12 上" --focus 12 --file ./error.png

# 全局收口与日常浏览
cuedo cue                                         # 查看全局 ⚡ Cue 我的（cue + doing）
cuedo ls [--status todo,doing] [--mine] [--tag auth] [--all]
cuedo show 12 [--events]                          # 查看纯净活快照 Markdown（可选附带审计流水）
cuedo undo [12] [--event-id <id>]                 # 一键撤销最近一次变更
```

### 确定性读写原语（与 MCP 1:1 对等，全部支持 `--json`）

```bash
cuedo get 12 --json
cuedo create "补齐 OAuth 回调单测" --priority urgent --tag auth,test --assignee @cc --note "不兼容旧 Token" --json
cuedo update 12 --version 3 --claim --progress "正在定位 state 校验异常" --json
cuedo cue-task 12 --version 4 --progress "已修复且单测全绿，请验收 PR" --add-link pr:https://github.com/org/repo/pull/42 --json
cuedo done 12 --version 5 --progress "验收通过" --json
cuedo upload ./trace.log --item 12 --caption "复现日志" --json
cuedo download <attachmentId> -o /tmp/error.png   # 供 CC / AGY 按需拉取任务截图查看
cuedo mcp serve                                   # 启动本地 stdio MCP 代理
```

---

## S3 / Cloudflare R2 / MinIO 附件存储切换

默认情况下，附件使用 `local` 驱动存储在 `./data/blobs/`，由 `GET /api/v1/attachments/:id` 统一做空间鉴权并支持 HTTP `Range`（`206 Partial Content` 流式播音视频）。

如需切换至对象存储（使用 Bun 原生 `S3Client`，零 AWS SDK 依赖；下载时鉴权通过后自动 302 重定向到 5 分钟有效预签名 URL），在 `.env` 中配置并重启即可：

```dotenv
CUEDO_STORAGE_DRIVER=s3
CUEDO_S3_ENDPOINT=https://<account_id>.r2.cloudflarestorage.com
CUEDO_S3_BUCKET=cuedo-attachments
CUEDO_S3_REGION=auto
CUEDO_S3_ACCESS_KEY_ID=<your-access-key>
CUEDO_S3_SECRET_ACCESS_KEY=<your-secret-key>
```

---

## Git Issue 双向同步与 Outgoing Webhook 指引

### Git Issue 双向同步（GitHub / GitLab / Gitea）

1. 确保 `.env` 中配置了公网可访问的 `CUEDO_PUBLIC_URL`（如 `https://cuedo.example.com`）。
2. 在目标 Space 的 **空间设置 -> Git 集成** 中添加仓库（`owner/repo`）、Personal Access Token 与同步方向（`bidirectional` / `pull_only` / `push_only`）。
3. 将 CueDo 生成的 **Webhook URL**（`/api/v1/webhooks/git/:integrationId`）与 **Webhook Secret** 填入对应 Git 仓库的 Issue Webhook 设置。
4. 映射规则：
   - CueDo `todo` / `doing` / `cue` ↔ Git Issue `open`（进入 `cue` 时自动附加配置的 `cue_label`，默认 `cue`）。
   - CueDo `done` / `canceled` ↔ Git Issue `closed`。
   - 底层基于内容哈希 `last_synced_hash` 自动防回环（Echo Loop Prevention）。

### Space 级 Outgoing Webhook

1. 在 **空间设置 -> Outgoing Webhooks** 中配置目标回调 URL、签名密钥与订阅事件（如 `item.cued`、`item.created`、`item.status_changed`）。
2. 所有出站请求均附带标准验签头：`X-CueDo-Event`、`X-CueDo-Delivery`、`X-CueDo-Timestamp` 与 `X-CueDo-Signature`（`sha256=HMAC_SHA256(secret, "${timestamp}.${rawBody}")`）。
3. 投递失败自动进入 SQLite 后台重试队列（10s -> 60s -> 300s -> 1800s，最多 5 次），可在后台查看最近投递日志并一键发送测试事件。

---

## 本地开发

```bash
# 安装工作区依赖（需 Bun 1.3+）
bun install

# 同时启动后端 (:3000) 与前端 Vite (:5173)
bun run dev

# 全仓类型检查与测试
bun run typecheck
bun test
```

更多产品原则与权威接口规格请参阅 [DESIGN.md](DESIGN.md) 与 [docs/V1_SPEC.md](docs/V1_SPEC.md)。
