---
name: cuedo
description: 通过 CueDo MCP 或 cuedo CLI 领取、推进并 Cue 呼叫人类验收任务。适用于 Claude Code、Antigravity 等外部 AI Agent 读写 CueDo 任务活快照、处理 409 乐观锁冲突与按需下载截图附件。
---

# CueDo 外部 Agent 协作指南

CueDo 只维护纯净的**任务活快照**（`body` / `notes` / `progress` / `links` / `attachments`），不含聊天水楼。请严格遵循以下人机协作协议。

## 1. 选择接入方式

有终端且已配好 `cuedo` 时，优先使用 CLI 的确定性命令和 `--json`。没有 CLI 时使用 HTTP MCP `/mcp`，仅支持 stdio 时使用 `cuedo mcp serve`。同一次变更只走一个入口，避免重复创建或交付。

使用当前项目对应的空间和自己的 Agent 身份。通过环境变量或本地配置取得凭证。首次接入可运行 `cuedo login <实例地址>`，由用户在浏览器核对终端验证码、身份和授权空间。SSH 使用 `--no-browser`。不要将验证码或令牌写入任务、日志或仓库。

## 2. 接续、推进和交付

1. **恢复上下文**。首次使用运行 `cuedo me --json` 核对身份。新会话或中断恢复时运行 `cuedo context -s inbox --json`，将 inbox 替换为目标空间。查看 `doing`、`todo`、`cue`（待我处理）、`waiting`（等别人验收）。每组默认 5 条，按 `total` 搭配 `--limit` 和 `--offset` 翻页。
2. **确定工作**。优先处理用户指定的任务。需要建议时用 `cuedo next -s inbox --json`，它优先选择正在做的任务，再选择自己的待办。空队列无需自动领取公共任务。仅在已获授权的范围内用 `cuedo ls --status todo --assignee unassigned --compact --json` 查找可领取任务。
3. **读取详情**。用 `cuedo get inbox:42 --json` 获取正文、`snapshot.notes`、进展和附件摘要。上下文里的一行进展可能已截短。读取返回最新 `ref`，例如 `inbox:42@3`。每次写操作都复制刚才返回的 `ref`，不要自行递增或复用其他会话的版本。
4. **开始工作**。只对未指派或本人名下的待办执行 `cuedo start inbox:42@3 "排查失败原因" --json`。已在自己名下进行中的任务可直接继续。不要用改派绕过认领冲突。
5. **同步进展**。在关键里程碑或交接时运行 `cuedo progress inbox:42@4 "回归通过，待验证移动端" --json`。只同步对协作者有用的结果、阻塞点和下一步。探索代码、运行单次命令等临时 Todo 留在本地。独立交付的子任务先用 `cuedo ls -s inbox --parent 42 --compact --json` 查重，再用 `cuedo add -s inbox "补充回归用例" --parent 42 --assignee me --json` 创建。
6. **验收或请求决策**。执行 `cuedo cue inbox:42@5 "回归通过，请验收" --to zed --link pr:https://example.org/pull/42 --json`，替换为真实接收人和产出。遇阻时写清待决定的问题和选项。Agent 自建任务明确指定人类验收人。除非用户明确授权直接完成，否则不要标记 `done`。无参 `cuedo cue` 只读取全局收件箱。

### MCP 对应操作

- `list_tasks({space, assignee: "me", statuses: ["doing", "todo"]})` 获取个人任务。指定 `space` 和 `parent_seq` 查询直接子任务。
- `get_task({space, seq})` 读取完整快照。`create_task` 支持 `parent_seq`。
- `update_task({space, seq, expected_version, claim: true})` 认领。后续进展只传 `progress` 和任务标识、版本。
- `cue_task({space, seq, expected_version, progress, cue_to, add_links})` 交付或请求决策。省略接收人可能回到创建者，Agent 自建任务须指定人类。

## 3. 遇到 `409 VERSION_CONFLICT` 怎么处理

当 CLI 或 MCP 返回 `409 VERSION_CONFLICT` 时，说明在你执行期间人类或其他协作者更新了任务（例如补充了新的 `notes` 约束）：

1. **严禁直接拿新版本号盲目覆盖写入**。
2. 立即检查错误体中返回的 `details.diff_since_expected` 与 `details.latest_item`。
3. 核对新增要求是否影响当前代码或方案；若有影响，先对齐实现与测试。
4. 确认完全对齐后，再携带最新版本发起更新或验收。

若是 `409 CONFLICT`，重新检查负责人和状态，不强行认领。网络中断导致写入结果未知时先查任务，尤其是创建子任务，避免重复提交。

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
