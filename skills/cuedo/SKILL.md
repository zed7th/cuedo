---
name: cuedo
description: 通过 CueDo MCP 或 cuedo CLI 领取、推进并 Cue 呼叫人类验收任务。适用于 Claude Code、Antigravity 等外部 AI Agent 读写 CueDo 任务活快照、处理 409 乐观锁冲突与按需下载截图附件。
---

# CueDo 外部 Agent 协作指南

CueDo 只维护纯净的**任务活快照**（`body` / `notes` / `progress` / `links` / `attachments`），不含聊天水楼。请严格遵循以下人机协作协议。

## 1. 接入方式选择（MCP vs CLI）

| 场景 | 推荐方式 | 说明 |
| :--- | :--- | :--- |
| 常规读/写/领活/Cue | **MCP（首选）** | 直连服务端 `/mcp`（Streamable HTTP）或通过 `cuedo mcp serve`（stdio），仅 5 个 Tool：`list_tasks`、`get_task`、`create_task`、`update_task`、`cue_task` + 2 个只读 Resource |
| 无 MCP 环境 / 终端脚本 | **CLI（`--json`）** | 全部命令支持 `--json`，与 MCP 1:1 对等；依赖 `CUEDO_URL` / `CUEDO_TOKEN`（或 `~/.config/cuedo/config.json`） |
| 拉取报错截图/日志附件 | **CLI `download`** | `cuedo download <attachmentId> -o /tmp/<name>` 下载原图到本地再用视觉能力读取 |

## 2. 标准任务执行闭环

1. **查看待办索引（省 Token）**：
   - MCP：`list_tasks({ statuses: ["todo", "doing", "cue"] })` 或读取 Resource `cuedo://spaces/{slug}/active`。
   - CLI：`cuedo ls --status todo,doing --json`。
2. **拉取纯净活快照并记录 `version`**：
   - MCP：`get_task({ space, seq })`（或读取 `cuedo://spaces/{slug}/tasks/{seq}`）。
   - CLI：`cuedo get <seq> --json`。
   - 仔细通读 `snapshot.body`、`snapshot.notes`（硬约束）与 `attachments[].caption`。
3. **先领活再动工（切为 `doing`）**：
   - MCP：`update_task({ space, seq, expected_version, claim: true, progress: "开始排查并实现..." })`
   - CLI：`cuedo update <seq> --version <n> --claim --progress "开始排查并实现..." --json`
4. **过程更新一句话 `progress`**：
   - 遇到关键里程碑或耗时较长时，用一句高信噪比摘要刷新 `progress`（切忌堆砌大段过程日志）。
5. **干完待验收或遇阻需拍板：一律 `cue_task`，绝不擅自标 `done`！**
   - **铁律**：除非人类在指令中显式授权“完成后直接标 done”，否则 Agent 绝不擅自将任务置为 `done`。
   - **交付验收**：
     - MCP：`cue_task({ space, seq, expected_version, progress: "已修复并补齐单测 (12 pass)，请验收 PR", add_links: [{ kind: "pr", label: "PR #42", uri: "https://..." }] })`
     - CLI：`cuedo cue-task <seq> --version <n> --progress "已修复并补齐单测，请验收" --add-link pr:https://... --json`
   - **遇阻求拍板**：同样调 `cue_task`，在 `progress` 中写清选项与卡点，留空 `cue_to` 自动呼叫任务创建人（或显式指定决策人 `handle`）。

## 3. 遇到 `409 VERSION_CONFLICT` 怎么处理

当 `update_task` / `cue_task` 返回 `409 VERSION_CONFLICT` 时，说明在你执行期间人类或其他协作者更新了任务（例如补充了新的 `notes` 约束）：

1. **严禁直接拿新版本号盲目覆盖写入**。
2. 立即检查错误体中返回的 `details.diff_since_expected` 与 `details.latest_item`。
3. 核对新增要求是否影响当前代码或方案；若有影响，先对齐实现与测试。
4. 确认完全对齐后，再携带 `details.current_version` 重新发起更新或 `cue_task`。

## 4. 按需查看任务附件与报错截图

1. 从 `get_task` 返回的 `attachments[]` 先看 `filename`、`mime_type` 与多模态 `caption`。
2. 仅当需要核对像素细节、堆栈截屏或日志原文时，按需下载：
   ```bash
   cuedo download <attachmentId> -o /tmp/cuedo-att-<attachmentId>.png
   ```
3. 下载后直接用本地文件读取工具查看，并在任务 `progress` 中引用你发现的根因，避免重复下载。

## 5. 任务优先级分级约定（P0 ~ P3）

`create_task` / `update_task` / `list_tasks` 及 CLI `--priority` 统一采用研发标准 **4 级优先级**（排序权重 `urgent > high > normal > low`）：

| 枚举值 | 代号 | 中文含义 | 适用场景 |
| :--- | :--- | :--- | :--- |
| `urgent` | **P0** | 紧急 | 阻断性缺陷、线上故障、必须立即处理的最高优事项 |
| `high` | **P1** | 高 | 重要需求、高优缺陷、当前迭代核心交付事项 |
| `normal` | **P2** | 中（默认） | 常规开发与日常推进事项 |
| `low` | **P3** | 低 | 可延后优化、锦上添花或低紧迫度事项 |
