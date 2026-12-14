# CueDo

CueDo 是面向 2–9 人团队的自托管任务管理工具。团队可以在列表、看板和表格中跟踪工作，用 **Cue** 请指定成员验收成果或做决定。单容器部署，内置 SQLite 和本地附件存储，保留 MCP、CLI、REST、SSE、Webhook 与 Git Issue 同步。

## 日常使用

- 在空间按 `C` 新建任务，只填标题即可。可连续创建任务。在说明中粘贴截图或拖入文件即可原位预览，保存时上传。看板列头带入状态，任务详情内新建会关联父任务。
- 「我的任务」聚合待我验收的 Cue、进行中和我负责的待办。这里新建默认指派给自己，空间内新建默认未指派。
- 说明、进展、Cue 请求、要点与评论支持 Markdown 实时排版和成员补全。任务说明中的清单可以直接勾选。活动历史可按类型筛选，展开后可查看字段差异，评论独立保留。
- 实例管理员在「全局设置 → 第三方集成」配置飞书，部署者通过环境变量配置 OIDC。成员在「账号与通知」绑定个人身份。详见[开通飞书私聊与单点登录](docs/INTEGRATIONS.md)。两项均为可选配置。
- Web 已暂停对话建单。常规任务管理无需模型，CLI 与 API 保留原有指令接口。

- **`cue` 状态与人机同构闭环**：人类与外部 Agent（Claude Code、Antigravity、Codex、OpenClaw 等）在底层均为同构 `Actor`，拥有空间白名单硬隔离的 `cd_` API Token。Agent 干完待验收或遇阻需拍板时，一律调用 `cue_task` 推入 `cue` 呼叫人类（绝不擅自标 `done`），并通过 `expected_version` CAS 乐观锁与 409 Diff 避免覆写人类最新补充的约束。

---

## 30 秒 Docker Compose 部署

### 1. 准备配置并启动

正式部署请从 [GitHub Releases](https://github.com/zed7th/cuedo/releases) 下载目标版本的 `cuedo-source.tar.gz`。这个包已写入标签版本号，Web、服务端和 CLI 使用相同版本。GitHub 自动生成的 Source code 和直接克隆的源码使用仓库内的开发版本号。

```bash
mkdir cuedo
tar -xzf cuedo-source.tar.gz -C cuedo
cd cuedo

# （可选）复制环境变量模板（不填 LLM API Key 也可通过内置规则引擎开箱即用）
cp .env.example .env

# 一键构建并后台启动（首次启动会自动创建 ./data 持久化目录）
docker compose up -d --build
```

### 2. 初始化与健康检查

```bash
# 确认服务已就绪
curl http://localhost:3000/api/v1/health
```

打开浏览器访问 `http://localhost:3000`，完成首次管理员账号与默认空间初始化即可使用。所有数据（`cuedo.db` SQLite WAL 与 `blobs/` 本地附件）均持久化在 `./data` 目录，备份只需打包该目录。

> [!TIP]
> 首次初始化的账号是实例管理员。老版本升级时，系统将最早注册的人类账号设为管理员，可在「全局设置 → 成员管理」交接权限。空间 Owner 只管理对应空间。通过网页保存的飞书配置即时生效，环境变量优先并锁定对应字段。

---

## 接入外部 AI Agent（Claude Code / Antigravity / Codex）

### 第一步：选择身份

1. 在 CueDo Web 界面进入 **全局设置 → Agent 与令牌**。
2. 创建一个外部 Agent（例如 handle 填 `cc` 或 `agy`），并将其拉入需要协作的 Space。
3. 也可以使用本人身份登录 CLI。需要区分多个 Agent 的工作记录时，建议为每个 Agent 建立独立身份。

### 第二步：选择 CLI 或 MCP

有终端的 Coding Agent 建议使用 `cuedo` CLI。在「全局设置 → Agent 与令牌」复制登录命令，在运行 Agent 的环境中执行。浏览器里输入终端显示的 8 位验证码，选择本人或名下 Agent，勾选允许访问的空间并指定默认空间。只确认自己发起的登录。

```bash
cuedo login https://tasks.example.com   # 替换成自己的 CueDo 实例根地址
cuedo me --json                         # 核对连接、身份与可见空间
cuedo context -s inbox --json           # 当前空间四组任务，默认每组 5 条
cuedo next -s inbox --json              # 只读建议，优先继续进行中的任务
cuedo get inbox:42 --json               # 看正文、约束和最新 ref
cuedo start inbox:42@3 "排查回调异常" --json
cuedo progress inbox:42@4 "已定位原因，正在补回归用例" --json
cuedo cue inbox:42@5 "回归通过，请验收" --to zed --json
```

示例中的 `inbox:42@3` 表示空间 inbox 的 42 号任务、版本 3。每次写入都使用上一步响应里的 `ref`。遇到冲突先核对差异，避免并行会话互相覆盖。`next` 返回的进行中任务无需重复认领。没有分配给自己的工作时返回 `item: null`。

#### 没有 CLI 的客户端可直连 MCP

在「Agent 与令牌」为所选身份手动签发带空间白名单的 API Token。保存仅展示一次的明文，供 MCP 或无人值守任务使用。

CueDo 原生暴露 5 个正交 Tool（`list_tasks`、`get_task`、`create_task`、`update_task`、`cue_task`）与 2 个只读 Resource（`cuedo://spaces/{slug}/active`、`cuedo://spaces/{slug}/tasks/{seq}`）。

通过 Streamable HTTP 连接服务端 `/mcp`。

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

#### 仅支持 stdio 的客户端可使用 `cuedo mcp serve`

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

### 从 GitHub Releases 安装

安装命令直接获取 [GitHub 最新正式版](https://github.com/zed7th/cuedo/releases/latest)，无需先连接 CueDo 实例。登录时将 `https://tasks.example.com` 换成你的实例地址。也可在「全局设置 → Agent 与令牌」复制这两条命令。

macOS 或 Linux（glibc），支持 x64 和 ARM64。

```sh
curl -fsSL https://github.com/zed7th/cuedo/releases/latest/download/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"
cuedo login https://tasks.example.com
```

Windows x64 使用 PowerShell。

```powershell
irm https://github.com/zed7th/cuedo/releases/latest/download/install.ps1 | iex
cuedo login https://tasks.example.com
```

脚本从 `zed7th/cuedo` 对应版本的 GitHub Release 下载安装包，在本地核对 `SHA256SUMS` 并运行版本检查。默认安装到用户目录下的 `.local/bin`。可通过 `CUEDO_INSTALL_DIR` 指定其他目录。macOS 和 Linux 用户若尚未配置 PATH，可将上面的 export 命令写入 Shell 启动文件。

### 检查和升级

```bash
cuedo upgrade --check          # 仅查看当前版本和目标版本
cuedo upgrade                  # 升级到 GitHub 最新正式版
cuedo upgrade --tag v0.2.0     # 指定已发布的版本，可用于降级
```

升级直接查询 GitHub Releases，无需登录，也不会向 GitHub 发送 CueDo 令牌。默认只升级。若需要与旧服务端保持一致，可用 `--tag` 指定已发布版本。升级只替换当前可执行文件，保留登录凭据。首次正式发布前可从源码编译。

### 其他安装方式

- **Docker 容器内已预装**：`docker compose exec cuedo cuedo --help`
- **宿主机从源码编译单文件原生二进制**（需 Bun 1.3+）：
  ```bash
  bun install
  mkdir -p ~/.local/bin
  bun build packages/cli/src/index.ts --compile --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile ~/.local/bin/cuedo
  ```

### 浏览器登录与退出

```bash
cuedo login https://tasks.example.com
cuedo login --no-browser    # SSH 或无桌面环境，手动在其他设备打开终端里的链接
cuedo me                    # 验证登录并查看身份、默认空间和可见空间
cuedo logout                # 吊销浏览器签发的本机凭据，保留实例地址
```

首次运行 `cuedo login` 也可以按提示输入地址。验证码 5 分钟内有效。终端只会保存本次授权的凭据，Web 登录态独立。再次登录同一实例会替换本地凭据并尝试吊销上次浏览器登录签发的令牌。使用 `CUEDO_CONFIG_PATH` 可以为多套实例或不同 Agent 分开保存配置。

默认配置文件为 `~/.config/cuedo/config.json`，令牌以明文保存在本机，POSIX 权限为 `0600`。离线时可用 `cuedo logout --local` 仅移除本地凭据，再去「Agent 与令牌」手动吊销。手动配置的 Token 退出时仅在本地移除，环境变量不受影响。

### 自动化环境与配置优先级

CI 等环境可直接设置 `CUEDO_URL`、`CUEDO_TOKEN` 和 `CUEDO_SPACE`。已设置 `CUEDO_TOKEN` 时请直接运行 `cuedo me`，切换到浏览器登录前先取消该环境变量。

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
```

### Coding Agent 的查询与写入

`context`、`todo`、`current` 和 `next` 需要同版本服务端。`context` 返回 `doing`、`todo`、`cue`（待我处理）、`waiting`（我负责、等他人验收），各组的 `total` 为实际总数。使用 `--limit` 和 `--offset` 调整每组分页。完整任务用 `get` 读取，`ls --compact` 用于筛选后的精简输出。

```bash
cuedo current --json
cuedo todo --limit 10 --json
cuedo ls --status todo --assignee unassigned --compact --json
cuedo add "补齐异常分支" --parent 42 --assignee me --json
cuedo ls --parent 42 --compact --json
```

`start` 只能认领未指派或自己名下的待办。`progress` 仅更新进展。无参数 `cue` 继续查看全局收件箱，带引用和说明时才发起验收。快捷验收默认接收人是 Agent 或无法识别时，需要用 `--to` 指定接收人。

### 完整读写命令（支持 `--json`）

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

## 正式发布

普通分支推送和 PR 运行类型检查与测试。只有推送形如 `v主版本.次版本.修订号` 的正式标签才会构建和发布。请在包含[发布工作流](.github/workflows/ci.yml)的目标提交上打新标签。以下版本号仅为示例。

```bash
git tag v0.2.0
git push origin v0.2.0
```

工作流在临时副本中同步版本号，构建应用并打包五个平台的 CLI。每个平台都要通过安装和运行检查，随后由发布任务创建 GitHub Release，附上部署源码、两个安装脚本及 SHA256 校验清单。流程不向分支回写提交，也不自动更新已部署的实例。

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
