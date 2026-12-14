// CueDo CLI 终端人类友好排版与 409 版本冲突 Diff 展示工具
import {
  ITEM_PRIORITY_META,
  formatSeq,
  renderItemSnapshotMarkdown,
  type Attachment,
  type CommandResponse,
  type EventDiff,
  type GlobalCueResponse,
  type ItemEvent,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceSummary,
} from '@cuedo/shared';
import type { CueDoApiError } from './client.ts';
import { maskToken, type ResolvedConfig } from './config.ts';

/** 可选覆盖的环境变量（供测试或自定义运行环境控制 NO_COLOR） */
let colorEnvOverride: NodeJS.ProcessEnv | undefined;

/** 配置颜色探测使用的环境变量（传入 undefined 恢复为 process.env） */
export function setFormatEnv(env?: NodeJS.ProcessEnv): void {
  colorEnvOverride = env;
}

/** 是否启用 ANSI 彩色输出（遵守 NO_COLOR 并检测 TTY） */
function shouldUseColor(): boolean {
  const env = colorEnvOverride ?? process.env;
  if (env.NO_COLOR !== undefined) return false;
  if (env.FORCE_COLOR && env.FORCE_COLOR !== '0') return true;
  return Boolean(process.stdout.isTTY);
}

/** 轻量 ANSI 样式封装，零额外依赖 */
const ansi = {
  bold: (s: string) => (shouldUseColor() ? `\x1b[1m${s}\x1b[0m` : s),
  dim: (s: string) => (shouldUseColor() ? `\x1b[2m${s}\x1b[0m` : s),
  red: (s: string) => (shouldUseColor() ? `\x1b[31m${s}\x1b[0m` : s),
  green: (s: string) => (shouldUseColor() ? `\x1b[32m${s}\x1b[0m` : s),
  yellow: (s: string) => (shouldUseColor() ? `\x1b[33m${s}\x1b[0m` : s),
  blue: (s: string) => (shouldUseColor() ? `\x1b[34m${s}\x1b[0m` : s),
  magenta: (s: string) => (shouldUseColor() ? `\x1b[35m${s}\x1b[0m` : s),
  cyan: (s: string) => (shouldUseColor() ? `\x1b[36m${s}\x1b[0m` : s),
};

/** 格式化任务状态徽章 */
export function formatStatusBadge(status: ItemStatus, cueToHandle?: string | null): string {
  switch (status) {
    case 'todo':
      return ansi.dim('○ todo');
    case 'doing':
      return ansi.cyan('◐ doing');
    case 'cue': {
      const target = cueToHandle ? `→@${cueToHandle}` : '';
      return ansi.yellow(ansi.bold(`⚡ cue${target}`));
    }
    case 'done':
      return ansi.green('✓ done');
    case 'canceled':
      return ansi.dim('✕ canceled');
  }
}

/** 格式化优先级标签（P0 红 / P1 橙黄 / P2 默认 / P3 灰） */
export function formatPriorityBadge(priority: ItemPriority): string {
  const badge = `[${ITEM_PRIORITY_META[priority].code}]`;
  switch (priority) {
    case 'urgent':
      return ansi.red(ansi.bold(badge));
    case 'high':
      return ansi.yellow(ansi.bold(badge));
    case 'normal':
      return badge;
    case 'low':
      return ansi.dim(badge);
  }
}

/** 格式化字节大小 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** 格式化单行配置项来源 */
function formatSourceLabel(source: string): string {
  switch (source) {
    case 'flag':
      return ansi.cyan('CLI 参数');
    case 'env':
      return ansi.magenta('环境变量');
    case 'file':
      return ansi.green('配置文件');
    default:
      return ansi.dim('未设置');
  }
}

/** 格式化 `cuedo config show` 输出 */
export function formatConfigShow(config: ResolvedConfig): string {
  const lines = [
    ansi.bold('CueDo CLI 当前配置'),
    ansi.dim(`配置文件: ${config.configPath}`),
    '',
    `  URL   : ${config.url ?? ansi.dim('(未设置)')}  ${ansi.dim(`[来源: ${formatSourceLabel(config.sources.url)}]`)}`,
    `  Token : ${maskToken(config.token)}  ${ansi.dim(`[来源: ${formatSourceLabel(config.sources.token)}]`)}`,
    `  Space : ${config.space ?? ansi.dim('(自动定位单空间)')}  ${ansi.dim(`[来源: ${formatSourceLabel(config.sources.space)}]`)}`,
  ];
  return lines.join('\n');
}

/** 格式化 `cuedo spaces` 空间列表 */
export function formatSpaces(spaces: SpaceSummary[]): string {
  if (spaces.length === 0) {
    return ansi.dim('暂无可见空间。');
  }
  const lines = [ansi.bold(`可见空间 (${spaces.length})`), ''];
  for (const s of spaces) {
    const cuePart = s.cue_count > 0 ? ansi.yellow(`⚡ ${s.cue_count} cue`) : ansi.dim('0 cue');
    const rolePart = s.my_role === 'owner' ? ansi.cyan('owner') : ansi.dim('member');
    const descPart = s.description ? `\n    ${ansi.dim(s.description)}` : '';
    lines.push(
      `  ${ansi.bold(s.slug)}  ${s.name}  [${rolePart}]  活跃 ${s.active_count} · ${cuePart} · ${s.member_count} 成员${descPart}`,
    );
  }
  return lines.join('\n');
}

/** 格式化单条紧凑任务行（用于列表与全局 Cue） */
function formatItemRow(item: ItemWithRelations, showSpace = false): string {
  const spacePrefix = showSpace && item.space_slug ? `${ansi.blue(`[${item.space_slug}]`)} ` : '';
  const seqStr = ansi.bold(formatSeq(item.seq));
  const verStr = ansi.dim(`v${item.version}`);
  const statusStr = formatStatusBadge(item.status, item.cue_to?.handle ?? null);
  const prioStr = item.priority !== 'normal' ? ` ${formatPriorityBadge(item.priority)}` : '';
  const assigneeStr = item.assignee ? ` ${ansi.cyan(`@${item.assignee.handle}`)}` : '';
  const tagsStr =
    item.tags.length > 0 ? ` ${ansi.dim(item.tags.map((t) => `#${t}`).join(' '))}` : '';
  const dueStr = item.due_at ? ` ${ansi.dim(`due:${item.due_at.slice(0, 10)}`)}` : '';

  const mainLine = `  ${spacePrefix}${seqStr} ${verStr} ${statusStr}${prioStr} ${item.title}${assigneeStr}${tagsStr}${dueStr}`;
  if (item.snapshot.progress) {
    return `${mainLine}\n      ${ansi.dim('↳')} ${item.snapshot.progress}`;
  }
  return mainLine;
}

/** 格式化 `cuedo cue` 全局聚合视图 */
export function formatGlobalCue(res: GlobalCueResponse): string {
  const lines: string[] = [];
  lines.push(ansi.bold(ansi.yellow(`⚡ Cue 我的 (${res.cue_items.length})`)));
  if (res.cue_items.length === 0) {
    lines.push(ansi.dim('  当前没有需要你过目或拍板的 Cue 任务。'));
  } else {
    for (const item of res.cue_items) {
      lines.push(formatItemRow(item, true));
    }
  }

  lines.push('');
  lines.push(ansi.bold(ansi.cyan(`◐ 我正在做 / Doing (${res.doing_items.length})`)));
  if (res.doing_items.length === 0) {
    lines.push(ansi.dim('  当前没有进行中的任务。'));
  } else {
    for (const item of res.doing_items) {
      lines.push(formatItemRow(item, true));
    }
  }

  if (res.todo_items?.length) {
    lines.push('', ansi.bold(`我负责的待办 (${res.todo_items.length})`));
    for (const item of res.todo_items) lines.push(formatItemRow(item, true));
  }

  return lines.join('\n');
}

/** 格式化 `cuedo ls` 任务列表 */
export function formatItemsList(
  items: ItemWithRelations[],
  total: number,
  spaceSlug: string,
): string {
  if (items.length === 0) {
    return ansi.dim(`空间 [${spaceSlug}] 下没有符合条件的任务。`);
  }
  const header = ansi.bold(`空间 [${spaceSlug}] 任务列表 (${items.length}/${total})`);
  const rows = items.map((item) => formatItemRow(item, false));
  return [header, '', ...rows].join('\n');
}

/** 格式化字段变更 Diff */
export function formatDiff(diff: EventDiff): string {
  const entries = Object.entries(diff);
  if (entries.length === 0) return ansi.dim('  (无字段变更)');
  return entries
    .map(([field, change]) => {
      const fromText = formatDiffValue(change.from);
      const toText = formatDiffValue(change.to);
      return `  ${ansi.cyan(field)}: ${ansi.dim(fromText)} → ${ansi.bold(toText)}`;
    })
    .join('\n');
}

function formatDiffValue(val: unknown): string {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'string') return val.length > 120 ? `${val.slice(0, 117)}...` : val;
  const serialized = JSON.stringify(val);
  return serialized.length > 120 ? `${serialized.slice(0, 117)}...` : serialized;
}

/** 格式化单条任务详情（纯净活快照 Markdown + 附件下载命令提示 + 可选事件流水） */
export function formatItemDetail(
  item: ItemWithRelations,
  events?: ItemEvent[],
): string {
  const attachments = item.attachments ?? [];
  const markdown = renderItemSnapshotMarkdown(
    {
      seq: item.seq,
      title: item.title,
      status: item.status,
      priority: item.priority,
      tags: item.tags,
      version: item.version,
      snapshot: item.snapshot,
      assignee_handle: item.assignee?.handle ?? null,
      cue_to_handle: item.cue_to?.handle ?? null,
      due_at: item.due_at,
    },
    attachments,
  );

  const sections: string[] = [markdown];

  // 附带附件 ID 与下载命令提示，方便人类或 Agent 拉取查看
  if (attachments.length > 0) {
    const attHints = attachments.map(
      (att) => `  - ${att.id}  ${att.filename} (${formatBytes(att.size_bytes)}) → \`cuedo download ${att.id}\``,
    );
    sections.push(`${ansi.dim('附件下载速查:')}\n${attHints.join('\n')}`);
  }

  // 关联外部 Git Issue
  if (item.external_links && item.external_links.length > 0) {
    const gitLines = item.external_links.map(
      (link) =>
        `- [${link.provider}] ${link.repo}#${link.external_id} (${link.sync_direction}) ${link.external_url}`,
    );
    sections.push(`## 关联 Git Issue\n${gitLines.join('\n')}`);
  }

  // 审计事件流水（仅显式传 --events 时展示）
  if (events) {
    const evHeader = `## 审计流水 (${events.length})`;
    if (events.length === 0) {
      sections.push(`${evHeader}\n${ansi.dim('(暂无事件记录)')}`);
    } else {
      const evLines = events.map((ev) => {
        const who = ev.actor ? `@${ev.actor.handle}` : ev.actor_id;
        const rawNote = ev.raw_input ? ` — "${ev.raw_input}"` : '';
        const diffKeys = Object.keys(ev.diff);
        const diffSummary = diffKeys.length > 0 ? ` [${diffKeys.join(', ')}]` : '';
        return `- ${ansi.dim(ev.created_at)} v${ev.item_version} ${ansi.cyan(ev.type)} by ${who} (${ev.source})${diffSummary}${rawNote}\n  ${ansi.dim(`event_id: ${ev.id}`)}`;
      });
      sections.push(`${evHeader}\n${evLines.join('\n')}`);
    }
  }

  return sections.join('\n\n');
}

/** 格式化自然语言命令响应（含执行回执、查询结果、澄清候选卡片与一键撤销提示） */
export function formatCommandResponse(res: CommandResponse, spaceSlug: string): string {
  const lines: string[] = [];

  lines.push(`${ansi.green('●')} ${ansi.bold(res.reply)}`);
  if (res.used_fallback) {
    lines.push(ansi.dim('  (当前未配置 LLM，已使用确定性规则引擎执行)'));
  }

  // 展示已落库的写操作及其紧凑 Diff
  for (const act of res.executed_actions) {
    if (act.item) {
      const statusBadge = formatStatusBadge(act.item.status, act.item.cue_to?.handle ?? null);
      lines.push(
        `  ${ansi.cyan(act.type)} ${ansi.bold(formatSeq(act.item.seq))} v${act.item.version} ${statusBadge} ${act.item.title}`,
      );
    }
    if (act.diff && Object.keys(act.diff).length > 0) {
      lines.push(formatDiff(act.diff));
    }
  }

  // 展示查询浮卡结果
  if (res.query_result) {
    lines.push('');
    if (res.query_result.length === 0) {
      lines.push(ansi.dim('  未查询到匹配的任务。'));
    } else {
      lines.push(ansi.bold(`查询结果 (${res.query_result.length}):`));
      for (const item of res.query_result) {
        lines.push(formatItemRow(item, false));
      }
    }
  }

  // 展示无状态澄清候选列表
  if (res.clarification) {
    const clar = res.clarification;
    lines.push('');
    lines.push(ansi.yellow(ansi.bold(`? 需要确认目标任务：${clar.reason}`)));
    clar.candidates.forEach((cand, idx) => {
      const badge = formatStatusBadge(cand.status);
      lines.push(`  [${idx + 1}] ${ansi.bold(formatSeq(cand.seq))} ${badge} ${cand.title}`);
    });
    if (clar.allow_create_new) {
      lines.push(`  [${clar.candidates.length + 1}] ${ansi.green('+ 新建为独立任务')}`);
    }
  }

  // 展示一键撤销提示
  if (res.undoable_event_ids.length > 0) {
    const lastId = res.undoable_event_ids[res.undoable_event_ids.length - 1];
    lines.push('');
    lines.push(ansi.dim(`可撤销：cuedo undo -s ${spaceSlug} --event-id ${lastId}`));
  }

  return lines.join('\n');
}

/** 格式化 409 版本冲突（清晰展示版本差异、Diff 与最新活快照，方便人或 Agent 立即对齐） */
export function formatVersionConflict(err: CueDoApiError): string {
  const details = err.conflictDetails;
  if (!details) {
    return `${ansi.red(ansi.bold('✗ [409 VERSION_CONFLICT]'))} ${err.message}`;
  }

  const lines: string[] = [
    ansi.red(
      ansi.bold(
        `✗ [409 VERSION_CONFLICT] 任务 ${formatSeq(details.latest_item.seq)} 版本冲突（期望 v${details.expected_version}，当前最新 v${details.current_version}）`,
      ),
    ),
    err.message,
    '',
    ansi.yellow(ansi.bold('自期望版本以来的变更 Diff:')),
    formatDiff(details.diff_since_expected),
    '',
    ansi.cyan(ansi.bold('最新活快照:')),
    formatItemDetail(details.latest_item),
    '',
    ansi.dim(
      `请先核对以上最新要求，再携带 --version ${details.current_version} 重试更新。`,
    ),
  ];

  return lines.join('\n');
}

/** 格式化附件上传结果 */
export function formatAttachmentUploaded(att: Attachment): string {
  const lines = [
    `${ansi.green('✓')} 附件已上传`,
    `  ID       : ${ansi.bold(att.id)}`,
    `  文件名   : ${att.filename} (${att.mime_type}, ${formatBytes(att.size_bytes)})`,
    `  存储驱动 : ${att.storage_driver}`,
    `  访问路径 : ${att.url}`,
  ];
  if (att.caption) {
    lines.push(`  说明     : ${att.caption}`);
  }
  lines.push(ansi.dim(`  下载命令 : cuedo download ${att.id}`));
  return lines.join('\n');
}
