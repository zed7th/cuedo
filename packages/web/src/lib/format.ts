import {
  ITEM_PRIORITY_META,
  PRIORITY_WEIGHT,
  type ActorSummary,
  type EventSource,
  type EventType,
  type ItemLinkKind,
  type ItemPriority,
  type ItemPriorityCode,
  type ItemStatus,
} from '@cuedo/shared';

export { ITEM_PRIORITY_META, PRIORITY_WEIGHT };

/** 列表优先显示待验收任务，看板沿用共享的列顺序。 */
export const STATUS_GROUP_ORDER: readonly ItemStatus[] = ['cue', 'doing', 'todo', 'done', 'canceled'];

/** 状态显示文案（同时提供英文短名与自解释中文标签） */
export const STATUS_META: Record<
  ItemStatus,
  {
    label: string;
    shortLabel: string;
    cnLabel: string;
    groupLabel: string;
    color: string;
    bg: string;
    border: string;
  }
> = {
  todo: {
    label: 'Todo',
    shortLabel: 'Todo',
    cnLabel: '待办',
    groupLabel: '待办',
    color: 'var(--todo-color)',
    bg: 'var(--todo-bg)',
    border: 'var(--todo-border)',
  },
  doing: {
    label: 'Doing',
    shortLabel: 'Doing',
    cnLabel: '进行中',
    groupLabel: '进行中',
    color: 'var(--doing-color)',
    bg: 'var(--doing-bg)',
    border: 'var(--doing-border)',
  },
  cue: {
    label: 'Cue',
    shortLabel: 'Cue',
    cnLabel: 'Cue',
    groupLabel: 'Cue · 待验收或决策',
    color: 'var(--cue-color)',
    bg: 'var(--cue-bg)',
    border: 'var(--cue-border)',
  },
  done: {
    label: 'Done',
    shortLabel: 'Done',
    cnLabel: '已完成',
    groupLabel: '已完成',
    color: 'var(--done-color)',
    bg: 'var(--done-bg)',
    border: 'var(--done-border)',
  },
  canceled: {
    label: '已取消',
    shortLabel: '已取消',
    cnLabel: '已取消',
    groupLabel: '已取消归档',
    color: 'var(--canceled-color)',
    bg: 'var(--canceled-bg)',
    border: 'var(--border-default)',
  },
};

/** 四级问题分级前端展示元数据（直接基于 @cuedo/shared ITEM_PRIORITY_META 扩展视觉语义） */
export interface PriorityDisplayMeta {
  code: ItemPriorityCode;
  label: string;
  shortLabel: string;
  groupTitle: string;
  /** 极简一行中文释义（用于下拉选项与分组头） */
  hint: string;
  /** Hover Tooltip 完整自解释文案 */
  tooltip: string;
  description: string;
  weight: number;
  color: string;
  bg: string;
  border: string;
}

export const PRIORITY_META: Record<ItemPriority, PriorityDisplayMeta> = {
  urgent: {
    ...ITEM_PRIORITY_META.urgent,
    groupTitle: 'P0 · 紧急',
    hint: '线上故障或阻断',
    tooltip: 'P0 紧急 · 线上故障或关键阻塞',
    color: 'var(--priority-urgent-color)',
    bg: 'var(--priority-urgent-bg)',
    border: 'var(--priority-urgent-border)',
  },
  high: {
    ...ITEM_PRIORITY_META.high,
    groupTitle: 'P1 · 高',
    hint: '核心高优推进',
    tooltip: 'P1 高 · 核心高优推进事项',
    color: 'var(--priority-high-color)',
    bg: 'var(--priority-high-bg)',
    border: 'var(--priority-high-border)',
  },
  normal: {
    ...ITEM_PRIORITY_META.normal,
    groupTitle: 'P2 · 中',
    hint: '常规迭代排期',
    tooltip: 'P2 中 · 常规迭代排期（默认）',
    color: 'var(--priority-normal-color)',
    bg: 'var(--priority-normal-bg)',
    border: 'var(--priority-normal-border)',
  },
  low: {
    ...ITEM_PRIORITY_META.low,
    groupTitle: 'P3 · 低',
    hint: '低优延后处理',
    tooltip: 'P3 低 · 低优延后处理事项',
    color: 'var(--priority-low-color)',
    bg: 'var(--priority-low-bg)',
    border: 'var(--priority-low-border)',
  },
};

/** 审计来源中文文案 */
export const EVENT_SOURCE_LABEL: Record<EventSource, string> = {
  web_chat: '历史指令',
  ui: '界面操作',
  mcp: 'MCP',
  cli: 'CLI',
  git_sync: 'Git 同步',
  api: 'API',
};

/** 审计事件类型中文文案 */
export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  'item.created': '创建任务',
  'item.updated': '更新快照',
  'item.status_changed': '变更状态',
  'item.cued': '发起 Cue 呼叫',
  'item.assigned': '变更负责人',
  'external.synced': '同步外部 Issue',
};

/** 产出链接类型文案 */
export const LINK_KIND_LABEL: Record<ItemLinkKind, string> = {
  pr: 'PR',
  commit: 'Commit',
  file: '文件',
  url: '链接',
};

/** Diff 字段中文映射 */
export const DIFF_FIELD_LABEL: Record<string, string> = {
  title: '标题',
  status: '状态',
  priority: '优先级',
  tags: '标签',
  assignee_id: '负责人',
  cue_to_id: 'Cue 接收人',
  parent_seq: '父任务',
  due_at: '截止日期',
  completed_at: '完成时间',
  'snapshot.body': '说明正文',
  'snapshot.notes': '要点约束',
  'snapshot.progress': '最新进展',
  'snapshot.links': '产出链接',
  'snapshot.attachment_ids': '附件列表',
  snapshot: '活快照',
};

/** 格式化为中文相对时间 */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 15) return '刚刚';
  if (diffSec < 60) return `${diffSec} 秒前`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} 小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay === 1) return '昨天';
  if (diffDay < 7) return `${diffDay} 天前`;
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
}

/** 格式化精确本地日期时间 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** 本地日期供输入框与任务表格共用 */
export function localDay(iso: string) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

/** 以用户选择的本地日期结束时刻保存，和列表的逾期判断保持一致。 */
export function dueAtEndOfDay(day: string) {
  return day ? new Date(day + 'T23:59:59').toISOString() : null;
}

export function formatDueDate(iso: string | null | undefined): {
  text: string;
  overdue: boolean;
  soon: boolean;
} | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((targetDay - startOfToday) / 86_400_000);

  if (dayDiff < 0) {
    return {
      text: `逾期 ${Math.abs(dayDiff)} 天`,
      overdue: true,
      soon: false,
    };
  }
  if (dayDiff === 0) return { text: '今天截止', overdue: false, soon: true };
  if (dayDiff === 1) return { text: '明天截止', overdue: false, soon: true };
  return {
    text: date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }),
    overdue: false,
    soon: dayDiff <= 3,
  };
}

/** 格式化文件字节数 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** 判断 MIME 是否视频 */
export function isVideoMime(mime: string): boolean {
  return mime.startsWith('video/');
}

/**
 * 计算参与者展示标签（Agent 自动带上归属主人双徽章格式，如 "Zed · CC"）
 */
export function formatActorDisplayName(
  actor: ActorSummary,
  actorMap?: Map<string, ActorSummary>,
): { primary: string; ownerPrefix?: string } {
  if (actor.kind === 'agent' && actor.owner_id && actorMap) {
    const owner = actorMap.get(actor.owner_id);
    if (owner) {
      return {
        ownerPrefix: owner.name,
        primary: actor.name,
      };
    }
  }
  return { primary: actor.name };
}

/** 获取头像首字母 */
export function getActorInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  // 中文取首字，英文取首两个大写字母
  const firstChar = trimmed[0] ?? '?';
  if (/[\u4e00-\u9fa5]/.test(firstChar)) {
    return firstChar;
  }
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

/** 将 Diff 值转为可读简短文本 */
export function formatDiffValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '空';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (typeof value === 'string') {
    return value.length > 60 ? `${value.slice(0, 60)}…` : value;
  }
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '空列表';
    return `[${value.length} 项]`;
  }
  try {
    const str = JSON.stringify(value);
    return str.length > 60 ? `${str.slice(0, 60)}…` : str;
  } catch {
    return String(value);
  }
}

/** 一键复制文本到剪贴板 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 降级到临时 textarea 方案
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      return true;
    } catch {
      return false;
    } finally {
      document.body.removeChild(ta);
    }
  }
}

/** 同一成员或标签在各视图保持相同的辅助色，不表示任务状态。 */
export function identityTone(key: string) {
  let hash = 0;
  for (const char of key) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  const tones = ['blue', 'lilac', 'teal', 'rose', 'slate'] as const;
  return tones[hash % tones.length]!;
}
