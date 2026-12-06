# CueDo — 产品定位与 V1 核心架构设计

> **CueDo**（`Cue` 呼叫信号 + `Do` 行动执行）是一款面向 **OPC（一人公司）** 与 **≤ 9 人微团队**（≤ 6 研发 + 运营/销售）的**极简对话式 Todo + Nano Linear + AI-Native 开放任务总线**。  
> 非 SaaS，**自托管 Docker Compose 一键部署**。

---

## 1. 一句话定位

> **对人像 Todo + IM 一样零摩擦，对外部 AI Agent 像开放协议一样纯净；只管“意图路由、活快照与 Cue 闭环”，绝不抢“执行大脑”的活。**

---

## 2. 核心设计哲学

### 2.1 对话即任务，彻底消灭表单（Chat-first, Zero-Form）
- 底部常驻无状态万能输入框，支持自然语言与 `Cmd+V` 贴图多模态输入，一句话完成建单、补充要求、改状态、查询或撤销。
- 瞬态回执自带紧凑 Diff 与 `[撤销]` 按钮；指代模糊时返回无状态候选点选卡片，单次查询以轻量浮卡呈现，绝不沉淀冗长聊天流。

### 2.2 一发即走，活快照优先（Stateless Input + Living Snapshot）
- **不做多轮聊天上下文与评论水楼**：每次输入都是无状态意图投递。
- **活快照（Living Snapshot）是唯一真相**：每条任务只维护干净的 `body`、`notes[]`、`progress`、`links[]`、`attachment_ids[]`。人类扫一眼明白现状，外部 Agent 拉取零噪音，杜绝 Context Rot。
- **审计流水默认折叠**：底层 `events` 表只追加记录变更 Diff 与 `prev_state`，专门服务于一键 Undo、问题回溯与标准 Webhook 事件推送，绝不塞进决策模型或 Agent 上下文。

### 2.3 N 个平等空间 + 全局 `⚡ Cue 我的` 收口
- **不硬分个人/团队类型**：左侧类 IM 频道列表自由创建 N 个平等 `Space`；仅 1 名成员天然私密，邀请人类或 Agent 加入即成共享空间；角色仅 `owner` / `member`。
- **顶部唯一全局收口**：`⚡ Cue 我的` 跨所有可见 Space 汇总需要我过目/验收的 `cue` 任务与我的 `doing` 任务，无需逐个空间翻找。
- **极简视图**：每个 Space 内默认为极简 Todo List，一键切换 **4 列 Nano 看板（`todo` | `doing` | `cue` | `done`）**，另设隐藏归档态 `canceled` 防止物理删除导致 Undo 与 Git Issue 同步断链。

### 2.4 `cue` 状态与人机同构协作
- **人机同构（Actor-agnostic）**：人类与外部 Agent（Claude Code、Antigravity、Codex、OpenClaw 等）在底层均为 `Actor`，拥有独立的 `handle` 与空间白名单隔离的 API Token。
- **`cue` 状态核心契约**：
  - 不强制流经 `cue`：个人杂事可直接 `todo -> done`。
  - `assignee_id` 始终代表“谁负责干这活”。
  - 外部 Agent 干完待验收或遇阻需拍板时，**默认推到 `cue` 而不是擅自 `done`**，通过可选 `cue_to_id`（留空默认呼叫 `creator_id`）精准呼叫决策人，原因、PR 链接或待拍板问题直接写入 `snapshot.progress` 与 `snapshot.links`。

### 2.5 只做纯净开放协议，绝不越界（Bring Your Own Agent）
- 内置仅有一个极轻、无状态的决策路由模型，输出 6 个正交原子动作（`create` / `update` / `set_status` / `query` / `undo` / `clarify`）。
- 对外部 Agent 暴露极简开放协议：**MCP Server（5 个正交 Tool + 2 个只读 Resource）**、**轻量 CLI（`cuedo`）**、**标准 REST API**、**SSE 实时流**、**Space 级 Outgoing Webhook（HMAC-SHA256 + 重试队列）** 与 **Git Issue 双向同步（GitHub / GitLab / Gitea）**。

---

## 3. 严格减法红线（Anti-Goals）

1. ❌ **坚决不做内置重型 Coding Agent**：绝不与外部专业 Agent 抢执行活。
2. ❌ **坚决不做本地 Agent 拉起、编排、Bridge 或进程管理**：外部 Agent 如何运行、调度、唤醒完全交由用户自己的工作流或外部编排工具。
3. ❌ **坚决不做多平台交互式 IM Bot**：群内其他 Bot / Agent 直接通过 MCP / CLI / `POST /api/v1/spaces/:spaceId/command` 接入；CueDo 对外只发标准 Outgoing Webhook。
4. ❌ **坚决不做多轮聊天上下文与评论水楼**：只要纯净的活快照与默认折叠的 Event 审计流水。
5. ❌ **坚决不做重型敏捷仪式与复杂自定义字段**：砍掉估点、燃尽图、多级复杂状态机。

---

## 4. V1 技术栈与架构概览

```mermaid
flowchart LR
    subgraph Entry["人类与外部入口"]
        Web["Web SPA\nReact 19 + Vite + Tailwind v4"]
        CLI["cuedo CLI\n人类一句话 / Agent JSON 原语 / MCP stdio"]
        ExtBot["外部 Bot / Agent\nMCP / REST / Webhook 消费"]
    end

    subgraph Server["CueDo Server（Bun + Hono 单进程自托管）"]
        Router["无状态决策模型\n6 正交动作 + 多模态贴图"]
        Engine["状态机 & 活快照引擎\nCAS 乐观锁 + 一键 Undo + SSE"]
        MCP["MCP Streamable HTTP\n5 Tool + 2 Resource"]
        GitSync["Git Issue 双向同步\nGitHub / GitLab / Gitea"]
        HookWorker["Outgoing Webhook\nHMAC-SHA256 + 重试队列"]
        Blob["BlobStore 抽象\nlocal (Range) / Bun.s3"]
        DB[("SQLite WAL + Drizzle")]
    end

    Web & CLI & ExtBot --> Router
    Web & CLI & ExtBot --> Engine
    ExtBot & CLI --> MCP
    Router --> Engine
    MCP --> Engine
    Engine <--> DB
    Engine <--> Blob
    Engine <--> GitSync
    Engine --> HookWorker
```

- **Monorepo**：Bun Workspaces（`packages/shared`、`packages/server`、`packages/web`、`packages/cli`）
- **后端**：Bun + Hono + SQLite（WAL 模式）+ Drizzle ORM + Zod v4 + `@modelcontextprotocol/sdk`
- **前端**：React 19 + Vite + Tailwind CSS v4 + `@dnd-kit` + `lucide-react`
- **部署**：单容器 Docker + `docker-compose.yml`（内嵌静态前端产物、SQLite 与本地 Blob 持久化到 `./data`）

详细数据模型、API 契约、决策动作 Schema、MCP 规范与 CLI 规格见 [docs/V1_SPEC.md](docs/V1_SPEC.md)。
