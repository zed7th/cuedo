import { useEffect, useState } from 'react';
import {
  ITEM_PRIORITIES,
  ITEM_PRIORITY_META,
  ITEM_STATUSES,
  type ActorSummary,
  type ItemEvent,
} from '@cuedo/shared';
import { ArrowDown, ArrowUp, ChevronRight, History, RotateCcw } from 'lucide-react';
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
import { Modal } from '../ui/Modal';
import { StatusIcon } from '../ui/StatusBadge';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';

const filters = ['全部', '状态流转', 'Cue', '内容更新'] as const;
type Filter = (typeof filters)[number];

export function matchesActivity(event: ItemEvent, filter: Filter) {
  switch (filter) {
    case '状态流转':
      return (
        event.type === 'item.status_changed' || (event.type !== 'item.created' && !!event.diff.status)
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
    if (field === 'assignee_id' || field === 'cue_to_id') return actors.get(value)?.name ?? '未知成员';
    if (field === 'due_at' || field === 'completed_at') return formatDateTime(value);
    return value;
  }
  if (Array.isArray(value)) {
    if (!value.length) return '无';
    return value
      .map((v) =>
        v && typeof v === 'object' && v.uri ? [v.label, v.uri].filter(Boolean).join(' · ') : String(v),
      )
      .join('、');
  }
  return JSON.stringify(value);
}

function headline(event: ItemEvent, actors: Map<string, ActorSummary>) {
  const { diff, type } = event;
  if (type === 'item.created' || type === 'item.reverted' || type === 'external.synced')
    return EVENT_TYPE_LABEL[type];
  if (type === 'item.cued' || diff.status?.to === 'cue') {
    return diff.cue_to_id?.to
      ? '向 ' + describeValue('cue_to_id', diff.cue_to_id.to, actors) + ' 发起 Cue'
      : '发起 Cue';
  }
  if (diff.status)
    return (
      '将状态从 ' +
      describeValue('status', diff.status.from, actors) +
      ' 改为 ' +
      describeValue('status', diff.status.to, actors)
    );
  if (diff.assignee_id)
    return diff.assignee_id.to
      ? '指派给 ' + describeValue('assignee_id', diff.assignee_id.to, actors)
      : '取消了指派';
  if (diff.priority) return '将优先级改为 ' + describeValue('priority', diff.priority.to, actors);
  const names = Object.keys(diff).map((key) => DIFF_FIELD_LABEL[key] ?? key);
  return names.length
    ? '更新了' + names.slice(0, 2).join('、') + (names.length > 2 ? '等 ' + names.length + ' 项' : '')
    : EVENT_TYPE_LABEL[type];
}

interface ActivityProps {
  spaceKey: string;
  seq: number;
  version: number;
  refreshToken: number;
  actors: Map<string, ActorSummary>;
  busy: boolean;
  onRestore: (eventId: string) => Promise<void>;
}

/** 活动独立加载，切换任务时忽略旧请求，失败时保留已经读到的记录。 */
export function ItemActivity({
  spaceKey,
  seq,
  version,
  refreshToken,
  actors,
  busy,
  onRestore,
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
      busy={busy}
      version={version}
      onRestore={onRestore}
      onRetry={() => setRetry((r) => r + 1)}
    />
  );
}

type TimelineProps = Pick<ActivityProps, 'actors' | 'busy' | 'version' | 'onRestore'> & {
  events: ItemEvent[];
  state: 'loading' | 'ready' | 'error';
  onRetry: () => void;
};

export function ActivityTimeline({
  events,
  state,
  actors,
  busy,
  version,
  onRestore,
  onRetry,
}: TimelineProps) {
  const [filter, setFilter] = useState<Filter>('全部');
  const [oldest, setOldest] = useState(false);
  const [limit, setLimit] = useState(12);
  const [restore, setRestore] = useState<{ event: ItemEvent; version: number } | null>(null);
  const filtered = events.filter((event) => matchesActivity(event, filter));
  if (oldest) filtered.reverse();
  const latest = events.find((e) => e.item_version === version && e.prev_state);
  const canRestore = state === 'ready' && !busy && events[0]?.item_version === version;
  const Sort = oldest ? ArrowUp : ArrowDown;
  return (
    <section className="activity" aria-label="活动历史">
      <div className="flex items-center gap-2">
        <h3>活动历史</h3>
        <span className="text-xs text-[var(--text-muted)]">{events.length}</span>
        {latest && (
          <Button
            className="ml-auto"
            variant="ghost"
            size="xs"
            disabled={!canRestore}
            onClick={() => setRestore({ event: latest, version })}
          >
            <RotateCcw size={12} />
            撤销最近修改
          </Button>
        )}
      </div>
      <div className="activity-tools">
        <Tabs
          value={filter}
          onValueChange={(value) => {
            const next = filters.find((f) => f === value);
            if (next) setFilter(next);
            setLimit(12);
          }}
        >
          <TabsList variant="underline" aria-label="活动类型" className="border-0 px-0 pt-0 gap-2">
            {filters.map((f) => (
              <TabsTrigger className="px-0.5 py-2.5 text-xs" key={f} value={f}>
                {f}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button
          variant="ghost"
          size="xs"
          className="px-1"
          onClick={() => setOldest((v) => !v)}
          title="切换时间顺序"
        >
          <Sort size={13} />
          {oldest ? '最早' : '最新'}
        </Button>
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
          const status = ITEM_STATUSES.find((s) => s === event.diff.status?.to);
          const changes = Object.entries(event.diff);
          return (
            <li key={event.id}>
              <div className="activity-marker">
                {status ? (
                  <StatusIcon status={status} size={16} />
                ) : event.type === 'item.reverted' ? (
                  <History size={14} />
                ) : (
                  <span />
                )}
              </div>
              <div className="min-w-0">
                <div className="activity-summary">
                  <strong>{actor?.name ?? '未知成员'}</strong>
                  <span>{headline(event, actors)}</span>
                  <time dateTime={event.created_at} title={formatDateTime(event.created_at)}>
                    {formatRelativeTime(event.created_at)}
                  </time>
                </div>
                <details>
                  <summary>
                    <ChevronRight size={12} />v{event.item_version} · {EVENT_SOURCE_LABEL[event.source]}
                    <span>查看详情</span>
                  </summary>
                  <div className="activity-changes">
                    <time>{formatDateTime(event.created_at)}</time>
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
                    {event.prev_state && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!canRestore}
                        onClick={() => setRestore({ event, version })}
                      >
                        <RotateCcw size={12} />
                        恢复到此次修改前
                      </Button>
                    )}
                  </div>
                </details>
              </div>
            </li>
          );
        })}
      </ol>
      {filtered.length > limit && (
        <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + 20)}>
          显示更多活动（剩余 {filtered.length - limit} 条）
        </Button>
      )}
      {restore && (
        <Modal
          title={'恢复到 v' + restore.event.item_version + ' 修改前？'}
          open
          onClose={() => setRestore(null)}
        >
          <div className="p-5 text-sm">
            {restore.version !== version
              ? '任务已更新，请重新检查活动记录。'
              : '将同时撤销这次修改和之后的所有修改，并新增一条恢复记录。'}
            <div className="flex justify-end gap-2 mt-5">
              <Button variant="outline" onClick={() => setRestore(null)}>
                取消
              </Button>
              <Button
                disabled={!canRestore || restore.version !== version}
                onClick={() => {
                  void onRestore(restore.event.id);
                  setRestore(null);
                }}
              >
                确认恢复
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}
