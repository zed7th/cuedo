import { useEffect, useState } from 'react';
import {
  ITEM_PRIORITIES,
  ITEM_PRIORITY_META,
  ITEM_STATUSES,
  type ActorSummary,
  type ItemEvent,
} from '@cuedo/shared';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CirclePlus,
  FilePenLine,
  Flag,
  UserRound,
} from 'lucide-react';
import { api } from '@/lib/api';
import {
  DIFF_FIELD_LABEL,
  EVENT_SOURCE_LABEL,
  EVENT_TYPE_LABEL,
  formatDateTime,
  formatRelativeTime,
  STATUS_META,
} from '@/lib/format';
import { Button } from '../ui/button';
import { StatusIcon } from '../ui/StatusBadge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

const filters = ['全部', '状态流转', 'Cue', '内容更新'] as const;
type Filter = (typeof filters)[number];

export function matchesActivity(event: ItemEvent, filter: Filter) {
  switch (filter) {
    case '状态流转':
      return (
        event.type === 'item.status_changed' ||
        (event.type !== 'item.created' && !!event.diff.status)
      );
    case 'Cue':
      return (
        event.type === 'item.cued' ||
        !!event.diff.cue_to_id ||
        event.diff.status?.to === 'cue' ||
        event.diff.status?.from === 'cue'
      );
    case '内容更新':
      return Object.keys(event.diff).some((key) => key === 'title' || key.startsWith('snapshot.'));
    default:
      return true;
  }
}

export function describeValue(
  field: string,
  value: unknown,
  actors: Map<string, ActorSummary>,
): string {
  if (value == null || value === '') return '未设置';
  if (field === 'status') {
    const status = ITEM_STATUSES.find((s) => s === value);
    if (status) return STATUS_META[status].cnLabel;
  }
  if (field === 'priority') {
    const priority = ITEM_PRIORITIES.find((p) => p === value);
    if (priority) return ITEM_PRIORITY_META[priority].shortLabel;
  }
  if (typeof value === 'string') {
    if (field === 'assignee_id' || field === 'cue_to_id')
      return actors.get(value)?.name ?? '未知成员';
    if (field === 'due_at' || field === 'completed_at') return formatDateTime(value);
    return value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return '无';
    return value
      .map((v) =>
        v && typeof v === 'object' && v.uri
          ? [v.label, v.uri].filter(Boolean).join(' · ')
          : String(v),
      )
      .join('、');
  }
  return JSON.stringify(value);
}

function headline(event: ItemEvent, actors: Map<string, ActorSummary>) {
  const { diff, type } = event;
  if (type === 'item.created' || type === 'external.synced')
    return EVENT_TYPE_LABEL[type];
  if (type === 'item.cued' || diff.status?.to === 'cue') {
    return diff.cue_to_id?.to
      ? '向 ' + describeValue('cue_to_id', diff.cue_to_id.to, actors) + ' 发起 Cue'
      : '发起 Cue';
  }
  if (diff.assignee_id && !diff.status) {
    if (!diff.assignee_id.to) return '取消指派';
    if (diff.assignee_id.to === event.actor_id) return '将任务指派给自己';
    return '指派给 ' + describeValue('assignee_id', diff.assignee_id.to, actors);
  }
  for (const field of ['status', 'priority'] as const) {
    const change = diff[field];
    if (!change) continue;
    const from = describeValue(field, change.from, actors);
    const to = describeValue(field, change.to, actors);
    return `${DIFF_FIELD_LABEL[field]} ${from} → ${to}`;
  }
  const names = Object.keys(diff).map((key) => DIFF_FIELD_LABEL[key] ?? key);
  return names.length
    ? '更新了' +
        names.slice(0, 2).join('、') +
        (names.length > 2 ? '等 ' + names.length + ' 项' : '')
    : EVENT_TYPE_LABEL[type];
}

function ActivityIcon({ event }: { event: ItemEvent }) {
  const { type, diff } = event;
  if (type === 'item.created') return <CirclePlus size={14} />;
  if (type === 'item.cued') return <StatusIcon status="cue" />;
  const status = ITEM_STATUSES.find((s) => s === diff.status?.to);
  if (status) return <StatusIcon status={status} />;
  if (diff.assignee_id) return <UserRound size={14} />;
  if (diff.priority) return <Flag size={13} />;
  return <FilePenLine size={13} />;
}

interface ActivityProps {
  spaceKey: string;
  seq: number;
  version: number;
  refreshToken: number;
  actors: Map<string, ActorSummary>;
}

/** 活动独立加载，切换任务时忽略旧请求，失败时保留已经读到的记录。 */
export function ItemActivity({
  spaceKey,
  seq,
  version,
  refreshToken,
  actors,
}: ActivityProps) {
  const [events, setEvents] = useState<ItemEvent[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setState('loading');
    api
      .listItemEvents(spaceKey, seq)
      .then((list) => {
        if (active) {
          setEvents(list);
          setState('ready');
        }
      })
      .catch(() => {
        if (active) setState('error');
      });
    return () => {
      active = false;
    };
  }, [spaceKey, seq, version, refreshToken, retry]);

  return (
    <ActivityTimeline
      events={events}
      state={state}
      actors={actors}
      onRetry={() => setRetry((r) => r + 1)}
    />
  );
}

interface TimelineProps {
  actors: Map<string, ActorSummary>;
  events: ItemEvent[];
  state: 'loading' | 'ready' | 'error';
  onRetry: () => void;
}

export function ActivityTimeline({
  events,
  state,
  actors,
  onRetry,
}: TimelineProps) {
  const [filter, setFilter] = useState<Filter>('全部');
  const [oldest, setOldest] = useState(false);
  const [limit, setLimit] = useState(12);
  const filtered = events.filter((event) => matchesActivity(event, filter));
  if (oldest) filtered.reverse();
  const Sort = oldest ? ArrowUp : ArrowDown;
  return (
    <section className="activity" aria-label="活动历史">
      <div className="activity-tools">
        <h3>活动历史</h3>
        <span className="font-seq text-xs text-[var(--text-muted)]">
          {filter === '全部' ? events.length : `${filtered.length}/${events.length}`}
        </span>
        {events.length > 0 && (
          <div className="activity-actions">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="xs"
                  variant="ghost"
                  aria-label={`筛选活动，当前：${filter}`}
                  title="筛选活动"
                  data-filtered={filter !== '全部'}
                >
                  {filter}
                  <ChevronDown size={12} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" aria-label="活动类型">
                {filters.map((option) => (
                  <DropdownMenuItem
                    key={option}
                    onSelect={() => {
                      setFilter(option);
                      setLimit(12);
                    }}
                  >
                    {option}
                    {filter === option && <Check size={13} />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {filtered.length > 1 && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setOldest((v) => !v)}
                title={oldest ? '改为最新在前' : '改为最早在前'}
                aria-label={`切换时间顺序，当前${oldest ? '最早' : '最新'}在前`}
              >
                <Sort size={13} />
                {oldest ? '最早' : '最新'}
              </Button>
            )}
          </div>
        )}
      </div>
      {state === 'error' && (
        <p role="alert" className="text-xs text-[var(--danger-color)] py-2">
          活动加载失败{' '}
          <Button size="xs" variant="outline" onClick={onRetry}>
            重试
          </Button>
        </p>
      )}
      {state === 'loading' && !events.length && (
        <p role="status" className="activity-empty">
          正在加载活动…
        </p>
      )}
      {state === 'ready' && !filtered.length && (
        <p className="activity-empty">{events.length ? '没有这类活动' : '暂无活动记录'}</p>
      )}
      <ol>
        {filtered.slice(0, limit).map((event) => {
          const actor = event.actor ?? actors.get(event.actor_id);
          const name = actor?.name ?? '未知成员';
          const summary = headline(event, actors);
          const changes = Object.entries(event.diff);
          const meta = `v${event.item_version} · ${EVENT_SOURCE_LABEL[event.source]}`;
          return (
            <li key={event.id}>
              <details>
                <summary className="activity-summary" title={`${name} ${summary} · ${meta}`}>
                  <span className="activity-marker" aria-hidden="true">
                    <ActivityIcon event={event} />
                  </span>
                  <span className="activity-description">
                    <strong>{name}</strong> {summary}
                  </span>
                  <time dateTime={event.created_at} title={formatDateTime(event.created_at)}>
                    {formatRelativeTime(event.created_at)}
                  </time>
                  <ChevronRight className="activity-chevron" size={12} aria-hidden="true" />
                </summary>
                <div className="activity-changes">
                  <div className="activity-meta">
                    <span>{meta}</span>
                    <time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
                  </div>
                  {event.raw_input && <p>原始输入　{event.raw_input}</p>}
                  {changes.map(([field, diff]) => (
                    <div key={field}>
                      <strong>{DIFF_FIELD_LABEL[field] ?? field}</strong>
                      <div>
                        <del>{describeValue(field, diff.from, actors)}</del> →{' '}
                        {describeValue(field, diff.to, actors)}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      {filtered.length > limit && (
        <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + 20)}>
          显示更多活动（剩余 {filtered.length - limit} 条）
        </Button>
      )}
    </section>
  );
}
