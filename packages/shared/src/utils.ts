import {
  ITEM_LINK_KINDS,
  ITEM_PRIORITY_META,
  MAX_TAG_LENGTH,
  MAX_TAGS_COUNT,
  PRIORITY_WEIGHT,
  type ItemLinkKind,
  type ItemPriority,
  type ItemPriorityMeta,
  type ItemStatus,
} from './constants.ts';
import type { TaskSummary } from './schemas/api.ts';
import type { Attachment, ItemLink, ItemSnapshot, ItemWithRelations } from './schemas/domain.ts';

/** 进展只取一行摘要，完整内容通过任务详情读取。 */
export function summarizeTask(item: ItemWithRelations): TaskSummary {
  const progress = item.snapshot.progress?.replace(/\s+/g, ' ').trim();
  return {
    seq: item.seq,
    title: item.title,
    status: item.status,
    priority: item.priority,
    version: item.version,
    parent_seq: item.parent_seq,
    progress: progress && progress.length > 160 ? progress.slice(0, 159) + '…' : progress || null,
    assignee_handle: item.assignee?.handle ?? null,
    cue_to_handle: item.cue_to?.handle ?? null,
    due_at: item.due_at,
    updated_at: item.updated_at,
  };
}

/** 格式化任务短号，如 42 -> "#42" */
export function formatSeq(seq: number): string {
  return `#${seq}`;
}

/** 解析用户输入中的短号（支持 42、"42"、"#42"），无效返回 null */
export function parseSeq(input: string | number): number | null {
  if (typeof input === 'number') {
    return Number.isInteger(input) && input > 0 ? input : null;
  }
  const trimmed = input.trim().replace(/^#/, '');
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

/** 规范化 Actor handle（去首尾空白、去前缀 @、转小写） */
export function normalizeHandle(input: string): string {
  return input.trim().replace(/^@+/, '').toLowerCase();
}

/** 规范化单个标签（去空白、去前缀 #、转小写、限制长度） */
export function normalizeTag(input: string): string {
  return input
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, MAX_TAG_LENGTH);
}

/** 批量规范化标签并去重截断 */
export function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const normalized = normalizeTag(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
    if (result.length >= MAX_TAGS_COUNT) break;
  }
  return result;
}

/** 将空间显示名转为合法 slug（纯非 ASCII 名称回退为带随机后缀的 space-xxx） */
export function slugifySpaceName(name: string, fallbackSuffix?: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (ascii.length > 0) return ascii;
  const suffix = (fallbackSuffix ?? Math.random().toString(36).slice(2, 8))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12);
  return `space-${suffix || 'main'}`;
}

/** 创建默认空白活快照 */
export function createEmptySnapshot(): ItemSnapshot {
  return {
    body: '',
    notes: [],
    progress: null,
    links: [],
    attachment_ids: [],
  };
}

/** 计算任务在 cue 状态下的实际呼叫目标 ID（未显式指定时默认呼叫 creator_id） */
export function resolveEffectiveCueTargetId(item: {
  status: ItemStatus;
  cue_to_id: string | null;
  creator_id: string;
}): string | null {
  if (item.status !== 'cue') return null;
  return item.cue_to_id ?? item.creator_id;
}

/** 判断某条任务当前是否正在 Cue 指定成员 */
export function isItemCuedTo(
  item: { status: ItemStatus; cue_to_id: string | null; creator_id: string },
  actorId: string,
): boolean {
  return resolveEffectiveCueTargetId(item) === actorId;
}

/** 获取任务优先级的自解释元数据（代号、中文标签、权重与说明） */
export function getPriorityMeta(priority: ItemPriority): ItemPriorityMeta {
  return ITEM_PRIORITY_META[priority];
}

/** 比较两个任务优先级的排序权重（负数表示 a 优先级高于 b） */
export function comparePriority(a: ItemPriority, b: ItemPriority): number {
  return PRIORITY_WEIGHT[a] - PRIORITY_WEIGHT[b];
}

/** 判断任务是否处于终态（done / canceled） */
export function isTerminalStatus(status: ItemStatus): boolean {
  return status === 'done' || status === 'canceled';
}

/** 将 CueDo 状态映射为 Git Issue 状态（todo/doing/cue -> open，done/canceled -> closed） */
export function statusToGitIssueState(status: ItemStatus): 'open' | 'closed' {
  return isTerminalStatus(status) ? 'closed' : 'open';
}

/** 构造 MCP 只读 Resource URI */
export function buildSpaceActiveResourceUri(slug: string): string {
  return `cuedo://spaces/${slug}/active`;
}

export function buildTaskSnapshotResourceUri(slug: string, seq: number): string {
  return `cuedo://spaces/${slug}/tasks/${seq}`;
}

/** 解析 CLI 链接简写格式（如 "pr:https://..." 或 "https://..."） */
export function parseLinkSpec(spec: string): ItemLink | null {
  const trimmed = spec.trim();
  if (!trimmed) return null;

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const maybeKind = trimmed.slice(0, colonIdx).toLowerCase() as ItemLinkKind;
    if ((ITEM_LINK_KINDS as readonly string[]).includes(maybeKind)) {
      const rest = trimmed.slice(colonIdx + 1).trim();
      if (!rest) return null;
      return {
        kind: maybeKind,
        uri: rest,
        label: deriveLinkLabel(maybeKind, rest),
      };
    }
  }

  // 无前缀时自动推断类型为 url 或 file
  const kind: ItemLinkKind = /^https?:\/\//i.test(trimmed) ? 'url' : 'file';
  return {
    kind,
    uri: trimmed,
    label: deriveLinkLabel(kind, trimmed),
  };
}

function deriveLinkLabel(kind: ItemLinkKind, uri: string): string {
  const clean = uri.replace(/\/+$/, '');
  const lastSeg = clean.split('/').pop() || clean;
  if (kind === 'pr' && /^\d+$/.test(lastSeg)) return `PR #${lastSeg}`;
  if (kind === 'commit') return `Commit ${lastSeg.slice(0, 7)}`;
  return lastSeg.slice(0, 80);
}

/**
 * 渲染单行高信噪比任务索引（供无状态决策模型上下文与 MCP active Resource 共用）
 * 示例：`#42 [cue->@zed|@cc|urgent] 修复 OAuth 回调 500 | tags:auth`
 */
export function formatItemCompactLine(item: {
  seq: number;
  title: string;
  status: ItemStatus;
  priority: ItemPriority;
  tags: readonly string[];
  assignee_handle?: string | null;
  cue_to_handle?: string | null;
  due_at?: string | null;
}): string {
  const statusPart =
    item.status === 'cue' && item.cue_to_handle
      ? `cue->@${item.cue_to_handle}`
      : item.status;
  const assigneePart = item.assignee_handle ? `@${item.assignee_handle}` : 'unassigned';
  const metaParts = [statusPart, assigneePart, item.priority];
  const suffixes: string[] = [];
  if (item.tags.length > 0) {
    suffixes.push(`tags:${item.tags.join(',')}`);
  }
  if (item.due_at) {
    suffixes.push(`due:${item.due_at.slice(0, 10)}`);
  }
  const suffixStr = suffixes.length > 0 ? ` | ${suffixes.join(' | ')}` : '';
  return `${formatSeq(item.seq)} [${metaParts.join('|')}] ${item.title}${suffixStr}`;
}

/**
 * 渲染任务活快照为纯净 Markdown（供 MCP Task Resource、Git Issue Body、CLI show 共用）
 */
export function renderItemSnapshotMarkdown(
  item: {
    seq: number;
    title: string;
    status: ItemStatus;
    priority: ItemPriority;
    tags: readonly string[];
    version: number;
    snapshot: ItemSnapshot;
    assignee_handle?: string | null;
    cue_to_handle?: string | null;
    due_at?: string | null;
  },
  attachments: readonly Pick<Attachment, 'id' | 'filename' | 'mime_type' | 'caption' | 'url'>[] = [],
): string {
  const lines: string[] = [];
  lines.push(`# ${formatSeq(item.seq)} ${item.title}`);
  lines.push('');

  const meta: string[] = [
    `状态: \`${item.status}\``,
    `优先级: \`${item.priority}\``,
    `版本: \`v${item.version}\``,
  ];
  if (item.assignee_handle) meta.push(`负责人: @${item.assignee_handle}`);
  if (item.status === 'cue' && item.cue_to_handle) {
    meta.push(`Cue: @${item.cue_to_handle}`);
  }
  if (item.tags.length > 0) meta.push(`标签: ${item.tags.map((t) => `#${t}`).join(' ')}`);
  if (item.due_at) meta.push(`截止: ${item.due_at}`);
  lines.push(`> ${meta.join(' · ')}`);

  if (item.snapshot.progress) {
    lines.push('');
    lines.push('## 最新进展 / Cue 说明');
    lines.push(item.snapshot.progress);
  }

  if (item.snapshot.body.trim()) {
    lines.push('');
    lines.push('## 背景与目标');
    lines.push(item.snapshot.body.trim());
  }

  if (item.snapshot.notes.length > 0) {
    lines.push('');
    lines.push('## 约束与验收要点');
    for (const note of item.snapshot.notes) {
      lines.push(`- ${note}`);
    }
  }

  if (item.snapshot.links.length > 0) {
    lines.push('');
    lines.push('## 关联产出');
    for (const link of item.snapshot.links) {
      lines.push(`- [${link.kind}] [${link.label}](${link.uri})`);
    }
  }

  if (attachments.length > 0) {
    lines.push('');
    lines.push('## 附件');
    for (const att of attachments) {
      const cap = att.caption ? ` — ${att.caption}` : '';
      lines.push(`- [${att.filename}](${att.url}) (\`${att.mime_type}\`)${cap}`);
    }
  }

  return lines.join('\n');
}
