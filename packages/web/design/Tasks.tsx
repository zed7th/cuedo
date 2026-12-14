import { ApiClientError } from '@/lib/api';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  AddIcon,
  BoardViewIcon,
  TableViewIcon,
  FilterIcon,
  ListViewIcon,
  SearchIcon,
} from '@/components/ui/WorkspaceIcons';
import {
  BOARD_COLUMNS,
  ITEM_PRIORITIES,
  ITEM_PRIORITY_META,
  MAX_TITLE_LENGTH,
  type ActorSummary,
  type Item,
  type ItemWithRelations,
  type ItemEvent,
  ItemUndoStateSchema,
  type ItemStatus,
  type SpaceMember,
} from '@cuedo/shared';
import { ActivityTimeline } from '@/components/drawer/ItemActivity';
import { TaskTableView, useTableColumns, TableColumnMenu } from '@/components/space/TaskTableView';
import type { SpaceViewMode } from '@/components/space/SpaceHeader';
import { STATUS_GROUP_ORDER, STATUS_META } from '@/lib/format';
import { ActorBadge, AssigneeQuickPicker } from '@/components/ui/ActorBadge';
import { PriorityBadge, PriorityQuickPicker } from '@/components/ui/PriorityBadge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { StatusIcon, StatusQuickPicker } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/button';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { CreateTaskDialog } from '@/components/space/CreateTaskDialog';
import { MarkdownEditor } from '@/components/ui/MarkdownEditor';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Notice, Panel, Specs } from './kit';

type DemoTask = Pick<Item, 'title' | 'seq' | 'status' | 'priority' | 'assignee_id'> &
  Pick<Item['snapshot'], 'progress'> &
  Partial<Pick<Item, 'tags' | 'parent_seq' | 'due_at' | 'cue_to_id'>> & { body?: string };
const sample: DemoTask[] = [
  {
    seq: 128,
    title: '优化登录页的移动端布局',
    status: 'cue',
    priority: 'high',
    assignee_id: 'codex',
    progress: '适配已完成，请验收合并请求 42',
  },
  {
    seq: 126,
    title: '完善新成员邀请流程',
    status: 'doing',
    priority: 'normal',
    assignee_id: 'lin',
    progress: '正在整理邀请链接失效时的提示。',
  },
  {
    seq: 125,
    title: '补齐任务同步的测试用例',
    status: 'todo',
    priority: 'normal',
    assignee_id: 'claude',
    progress: null,
  },
  {
    seq: 124,
    title: '调整任务筛选器的键盘操作',
    status: 'doing',
    priority: 'high',
    assignee_id: 'zhou',
    progress: null,
  },
  {
    seq: 123,
    title: '修复附件预览加载失败的问题',
    status: 'todo',
    priority: 'urgent',
    assignee_id: null,
    progress: null,
  },
  {
    seq: 122,
    title: '梳理新版工作区文案',
    status: 'todo',
    priority: 'low',
    assignee_id: 'lin',
    progress: null,
  },
  {
    seq: 119,
    title: '更新产品上手指南',
    status: 'done',
    priority: 'low',
    assignee_id: 'zhou',
    progress: '文档已更新。',
  },
];
const people: ActorSummary[] = [
  { id: 'lin', name: '林夏', kind: 'human', handle: 'lin', description: null, owner_id: null },
  { id: 'zhou', name: '周一', kind: 'human', handle: 'zhou', description: null, owner_id: null },
  { id: 'codex', name: 'Codex', kind: 'agent', handle: 'codex', description: null, owner_id: 'lin' },
  {
    id: 'claude',
    name: 'Claude',
    kind: 'agent',
    handle: 'claude',
    description: null,
    owner_id: 'zhou',
  },
];
const members: SpaceMember[] = people.map((actor) => ({
  actor,
  actor_id: actor.id,
  role: 'member',
  space_id: 'demo',
  joined_at: '2026-01-01T00:00:00Z',
}));
const lookup = new Map(people.map((p) => [p.id, p]));
const actorOptions = [
  { value: '', label: '未指派' },
  ...people.map((p) => ({ value: p.id, label: p.name })),
];
const priorityOptions = ITEM_PRIORITIES.map((value) => ({
  value,
  label: ITEM_PRIORITY_META[value].shortLabel,
}));
const label = (s: ItemStatus) => STATUS_META[s].cnLabel;
const statusOptions = BOARD_COLUMNS.map((value) => ({
  value,
  label: STATUS_META[value].cnLabel,
  icon: <StatusIcon status={value} />,
}));
const blank: DemoTask = {
  seq: 0,
  title: '',
  priority: 'normal',
  status: 'todo',
  assignee_id: null,
  progress: null,
};

// 预览沿用正式表格与时间线，只记录本页内存里的示例操作。
const demoStart = Date.now() - 200 * 60000;
function previewRow(task: DemoTask, events: ItemEvent[]): ItemWithRelations {
  const { progress, ...rest } = task;
  const own = events.filter((e) => e.item_seq === task.seq);
  const start = new Date(demoStart + task.seq * 60000).toISOString();
  return {
    ...rest,
    id: String(task.seq),
    space_id: 'demo',
    creator_id: 'lin',
    creator: lookup.get('lin'),
    assignee: lookup.get(task.assignee_id ?? ''),
    cue_to_id: task.status === 'cue' ? (task.cue_to_id ?? 'lin') : null,
    cue_to: task.status === 'cue' ? lookup.get(task.cue_to_id ?? 'lin') : null,
    version: own.length + 1,
    created_at: start,
    updated_at: own[0]?.created_at ?? start,
    completed_at: null,
    parent_seq: task.parent_seq ?? null,
    due_at: task.due_at ?? null,
    tags: task.tags ?? [],
    snapshot: { body: task.body ?? '', links: [], notes: [], attachment_ids: [], progress },
  };
}

function useExamples() {
  const notify = useContext(Notice);
  const [tasks, setTasks] = useState(sample);
  const [draft, setDraft] = useState<DemoTask | null>(null);
  const [filter, setFilter] = useState<ItemStatus | ''>('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<SpaceViewMode>('list');
  const [events, setEvents] = useState<ItemEvent[]>([]);
  const table = useTableColumns('cuedo.design.table_columns');
  function commit(item: DemoTask) {
    const title = item.title.trim();
    if (!title) return;
    if (item.seq) {
      const before = tasks.find((t) => t.seq === item.seq)!;
      const row = previewRow(before, events);
      const diff: ItemEvent['diff'] = {};
      for (const k of ['title', 'priority', 'status', 'assignee_id', 'progress'] as const) {
        if (before[k] !== item[k])
          diff[k === 'progress' ? 'snapshot.progress' : k] = { from: before[k], to: item[k] };
      }
      if (before.body !== item.body)
        diff['snapshot.body'] = { from: before.body ?? '', to: item.body ?? '' };
      if (Object.keys(diff).length) {
        const event: ItemEvent = {
          id: String(events.length + 1),
          item_id: row.id,
          item_seq: item.seq,
          space_id: row.space_id,
          actor_id: 'lin',
          actor: lookup.get('lin'),
          item_version: row.version + 1,
          type: diff.status ? 'item.status_changed' : 'item.updated',
          diff,
          prev_state: ItemUndoStateSchema.parse(row),
          created_at: new Date().toISOString(),
          raw_input: null,
          source: 'ui',
        };
        setEvents((prev) => [event, ...prev]);
      }
      setTasks((prev) => prev.map((t) => (t.seq === item.seq ? { ...item, title } : t)));
      notify('已更新示例任务 ' + item.seq);
    } else {
      const seq = Math.max(...tasks.map((t) => t.seq)) + 1;
      setTasks((prev) => [{ ...item, title, seq }, ...prev]);
      setFilter('');
      setQuery('');
      notify('已添加示例任务 ' + seq);
    }
    setDraft(null);
  }
  return {
    tasks,
    commit,
    draft,
    setDraft,
    filter,
    setFilter,
    query,
    setQuery,
    view,
    setView,
    table,
    events,
  };
}
const TaskContext = createContext<ReturnType<typeof useExamples> | null>(null);
export function useDemo() {
  return useContext(TaskContext)!;
}

export function Examples({ children }: { children: ReactNode }) {
  const state = useExamples();
  const { draft, setDraft, commit } = state;
  const close = () => setDraft(null);
  const editor = draft && (
    <form
      className="editor stack"
      onSubmit={(e) => {
        e.preventDefault();
        commit(draft);
      }}
    >
      <label>
        任务名称
        <Input
          autoFocus
          maxLength={MAX_TITLE_LENGTH}
          value={draft.title}
          placeholder="想完成什么？"
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
        />
      </label>
      <div className="pair">
        <div>
          状态
          <CustomSelect
            ariaLabel="任务状态"
            options={statusOptions}
            value={draft.status}
            onChange={(status) => setDraft({ ...draft, status })}
          />
          {draft.status === 'cue' && <small className="text-[var(--cue-color)]">待验收或决策</small>}
        </div>
        <div>
          优先级
          <CustomSelect
            ariaLabel="任务优先级"
            options={priorityOptions}
            value={draft.priority}
            onChange={(priority) => setDraft({ ...draft, priority })}
          />
        </div>
      </div>
      <div>
        负责人
        <CustomSelect
          ariaLabel="任务负责人"
          options={actorOptions}
          value={draft.assignee_id ?? ''}
          onChange={(id) => setDraft({ ...draft, assignee_id: id || null })}
        />
      </div>
      {draft.body && (
        <div>
          任务说明
          <MarkdownEditor
            members={members}
            value={draft.body}
            onChange={(body) => setDraft({ ...draft, body })}
          />
        </div>
      )}
      <div>
        进度说明
        <MarkdownEditor
          members={members}
          rows={3}
          value={draft.progress ?? ''}
          placeholder="记录当前进度或验收要点"
          onChange={(progress) => setDraft({ ...draft, progress })}
        />
      </div>
      <div className="row justify-end">
        <Button variant="ghost" onClick={close}>
          取消
        </Button>
        <Button type="submit" disabled={!draft.title.trim()}>
          {draft.seq ? '保存修改' : '创建任务'}
        </Button>
      </div>
    </form>
  );
  return (
    <TaskContext.Provider value={state}>
      {children}
      {draft?.seq === 0 && (
        <CreateTaskDialog
          spaces={[{ id: 'demo', name: '产品研发', slug: 'demo' }]}
          initialMembers={members}
          initialSpace="demo"
          initialStatus="todo"
          onClose={close}
          onCreated={(_slug, item, more) => {
            commit({ ...item, seq: 0, progress: item.snapshot.progress, body: item.snapshot.body });
            if (more) setDraft(blank);
          }}
          client={{
            getSpace: async () => {
              throw Error('离线示例');
            },
            createItem: async (_, payload) => ({
              item: previewRow(
                {
                  ...blank,
                  title: payload.title,
                  priority: payload.priority ?? 'normal',
                  status: payload.status ?? 'todo',
                  assignee_id: payload.assignee_id ?? null,
                  progress: payload.progress ?? null,
                  body: payload.body,
                  tags: payload.tags,
                  parent_seq: payload.parent_seq,
                  due_at: payload.due_at,
                  cue_to_id: payload.cue_to_id,
                },
                [],
              ),
              event_id: 'demo',
            }),
            uploadAttachment: async () => {
              throw new ApiClientError(400, 'NETWORK_ERROR', '离线示例不上传附件，请移除文件后创建。');
            },
            deleteAttachment: async () => ({ ok: true }),
          }}
        />
      )}
      <Sheet
        open={!!draft?.seq}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <SheetContent showCloseButton className="task-sheet">
          <div className="sheet-title">
            <SheetTitle>任务详情 · {draft?.seq}</SheetTitle>
            <SheetDescription>修改将同步到三个示例视图，并记录在下方活动历史中。</SheetDescription>
          </div>
          {draft?.seq && editor}
          {draft?.seq ? (
            <div className="px-5 pb-5">
              <ActivityTimeline
                key={draft.seq}
                events={state.events.filter((e) => e.item_seq === draft.seq)}
                actors={lookup}
                busy={false}
                state="ready"
                version={previewRow(draft, state.events).version}
                onRetry={() => {}}
                onRestore={async (id) => {
                  const old = state.events.find((e) => e.id === id)?.prev_state;
                  if (old)
                    commit({
                      seq: draft.seq,
                      title: old.title,
                      status: old.status,
                      priority: old.priority,
                      assignee_id: old.assignee_id,
                      body: old.snapshot.body,
                      tags: old.tags,
                      due_at: old.due_at,
                      parent_seq: old.parent_seq,
                      cue_to_id: old.cue_to_id,
                      progress: old.snapshot.progress,
                    });
                }}
              />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </TaskContext.Provider>
  );
}

export function NewTask() {
  const { setDraft } = useDemo();
  return (
    <Button onClick={() => setDraft(blank)}>
      <AddIcon size={16} />
      新建任务
    </Button>
  );
}

export function Status({ value, expanded = false }: { value: ItemStatus; expanded?: boolean }) {
  return (
    <span className={'status ' + value}>
      <StatusIcon status={value} size={14} />
      {expanded ? STATUS_META[value].groupLabel : label(value)}
    </span>
  );
}
export function TaskFilter() {
  const { filter, setFilter, query, setQuery, tasks } = useDemo();
  const active = filter || query;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="filter-button">
          <FilterIcon size={15} />
          {filter ? label(filter) : '筛选'}
          {query && ' •'}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="stack filter-panel" collisionPadding={12}>
        <div className="line">
          <h3>任务筛选</h3>
          <Button
            size="sm"
            variant="ghost"
            disabled={!active}
            onClick={() => {
              setFilter('');
              setQuery('');
            }}
          >
            清除
          </Button>
        </div>
        <div className="searchbox">
          <SearchIcon size={16} />
          <Input
            value={query}
            aria-label="搜索示例任务"
            placeholder="搜索名称或编号"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="note">状态</div>
        <div className="row">
          {BOARD_COLUMNS.map((s) => (
            <Button
              variant="outline"
              size="sm"
              key={s}
              aria-pressed={filter === s}
              onClick={() => setFilter(s === filter ? '' : s)}
            >
              {label(s)} {tasks.filter((t) => t.status === s).length}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function ViewPicker() {
  const { view, setView } = useDemo();
  return (
    <Tabs
      value={view}
      onValueChange={(value) => {
        if (value === 'table' || value === 'list' || value === 'board') setView(value);
      }}
    >
      <TabsList aria-label="任务视图">
        <TabsTrigger value="list">
          <ListViewIcon size={15} />
          列表
        </TabsTrigger>
        <TabsTrigger value="board">
          <BoardViewIcon size={15} />
          看板
        </TabsTrigger>
        <TabsTrigger value="table">
          <TableViewIcon size={15} />
          表格
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}

function Assignee({ task }: { task: DemoTask }) {
  const { commit } = useDemo();
  return (
    <AssigneeQuickPicker
      assignee={lookup.get(task.assignee_id ?? '')}
      members={members}
      onSelect={(id) => commit({ ...task, assignee_id: id })}
    />
  );
}

export function TaskTable({ workspace = false }: { workspace?: boolean }) {
  const { tasks, view, table, events, filter, query, setQuery, setFilter, setDraft, commit } =
    useDemo();
  const board = view === 'board';
  const toTask = (item: ItemWithRelations) => tasks.find((t) => t.seq === item.seq)!;
  const specs = useContext(Specs);
  const shown = tasks.filter(
    (t) =>
      (!filter || filter === t.status) &&
      ('#' + t.seq + ' ' + t.title).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const groups = (board ? BOARD_COLUMNS : STATUS_GROUP_ORDER).map((status) => ({
    status,
    items: shown.filter((t) => t.status === status),
  }));
  const renderRow = (t: DemoTask) => (
    <div className="task-row" key={t.seq} data-status={t.status}>
      <span className="note">{t.seq}</span>
      <button className="task-name" onClick={() => setDraft(t)}>
        {t.title}
        {t.status === 'cue' && t.progress && <small>{t.progress}</small>}
      </button>
      <div className="task-status">
        <StatusQuickPicker
          variant="pill"
          includeCanceled={false}
          status={t.status}
          onSelect={(status) => commit({ ...t, status })}
        />
      </div>
      <div className="task-priority">
        <PriorityQuickPicker
          priority={t.priority}
          onSelect={(priority) => commit({ ...t, priority })}
        />
      </div>
      <div className="task-person">
        <Assignee task={t} />
      </div>
    </div>
  );
  return (
    <section className={workspace ? 'workspace' : 'panel wide task-panel'}>
      <div className="line task-tools">
        {workspace ? (
          <div className="row project-views">
            <h1>
              产品研发 <span className="note">{shown.length} 项</span>
            </h1>
            <ViewPicker />
          </div>
        ) : (
          <h3>
            任务视图 <span className="note">Tasks</span>
          </h3>
        )}
        <div className="row">
          {!workspace && <ViewPicker />}
          {view === 'table' && <TableColumnMenu {...table} />}
          <TaskFilter />
          {workspace && <NewTask />}
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="empty">
          没有符合条件的任务
          <Button
            variant="outline"
            onClick={() => {
              setQuery('');
              setFilter('');
            }}
          >
            清空筛选
          </Button>
        </div>
      ) : view === 'table' ? (
        <div className="sample-table">
          <TaskTableView
            includeCanceled={false}
            items={shown.map((t) => previewRow(t, events))}
            selectedSeq={null}
            columns={table.columns}
            members={members}
            actorMap={lookup}
            isFiltered={false}
            onResetFilters={() => {}}
            onCreateTask={() => {}}
            onSelectItem={(item) => setDraft(toTask(item))}
            onChangeStatus={async (item, status) => commit({ ...toTask(item), status })}
            onChangePriority={async (item, priority) => commit({ ...toTask(item), priority })}
            onChangeAssignee={async (item, assignee_id) => commit({ ...toTask(item), assignee_id })}
          />
        </div>
      ) : board ? (
        <div className="board">
          {groups
            .filter(({ status }) => !filter || filter === status)
            .map(({ status: s, items: column }) => {
              return (
                <div key={s} className="column">
                  <div className="line">
                    <Status value={s} />
                    <span className="note">{column.length} 项</span>
                  </div>
                  {column.map((t) => (
                    <article key={t.seq} data-status={t.status}>
                      <div className="line">
                        <span className="note">{t.seq}</span>
                        <PriorityQuickPicker
                          priority={t.priority}
                          onSelect={(priority) => commit({ ...t, priority })}
                        />
                      </div>
                      <button className="task-name" onClick={() => setDraft(t)}>
                        {t.title}
                        {t.status === 'cue' && t.progress && <small>{t.progress}</small>}
                      </button>
                      <Assignee task={t} />
                    </article>
                  ))}
                </div>
              );
            })}
        </div>
      ) : (
        <div className="task-table">
          <div className="task-row head">
            <span>编号</span>
            <span>任务</span>
            <span>状态</span>
            <span className="task-priority">优先级</span>
            <span className="task-person">负责人</span>
          </div>
          {workspace
            ? groups
                .filter((group) => group.items.length)
                .map(({ status, items }) => (
                  <details key={status} open>
                    <summary>
                      <ChevronDown size={14} />
                      <Status value={status} expanded />
                      <span className="note">{items.length} 项</span>
                    </summary>
                    {items.map(renderRow)}
                  </details>
                ))
            : shown.map(renderRow)}
        </div>
      )}
      {specs && !workspace && (
        <div className="spec">
          {view === 'table'
            ? '行高 40 px · 点击表头排序 · 可设置显示列'
            : board
              ? '卡片圆角 8 px · 列间距 12 px · 点击任务标题打开抽屉'
              : '标准行高 ≥ 44 px · 标题 13 / 20 · 窄屏可在详情抽屉修改优先级和负责人'}
        </div>
      )}
    </section>
  );
}

export function TaskElements() {
  const { tasks, setDraft } = useDemo();
  const cue = tasks.find((t) => t.status === 'cue');
  return (
    <div className="panels">
      <Panel title="任务状态" name="Status" meta="14 px 图标 · 13 px 文本 · 图形与文案成对使用">
        <div className="row roomy">
          {BOARD_COLUMNS.map((s) => (
            <Status value={s} key={s} />
          ))}
          <Status value="canceled" />
        </div>
      </Panel>
      <Panel title="优先级" name="Priority" meta="优先级含义与权重来自 @cuedo/shared">
        <div className="row">
          {ITEM_PRIORITIES.map((p) => (
            <PriorityBadge priority={p} key={p} />
          ))}
        </div>
      </Panel>
      <Panel wide title="参与者" name="Actor" meta="人物头像配名称 · Agent 使用机器人图标">
        <div className="row roomy">
          {people.map((actor) => (
            <ActorBadge key={actor.id} actor={actor} showHandle />
          ))}
          <ActorBadge actor={null} placeholder="未指派" />
        </div>
      </Panel>
      <Panel
        wide
        title={STATUS_META.cue.groupLabel}
        meta="Cue 需要接收人确认结果或决定下一步，确认前任务仍处于活跃状态"
      >
        <p className="text-[13px] text-[var(--text-secondary)]">
          发起 Cue 后，任务会出现在接收人的「我的任务」里。接收人可以验收通过，也可以退回待办。
        </p>
        <div className="line cue-preview">
          {cue ? (
            <>
              <div>
                <Status value="cue" />
                <h3>{cue.title}</h3>
                <p>{cue.progress}</p>
              </div>
              <Button variant="cue" onClick={() => setDraft(cue)}>
                查看任务
              </Button>
            </>
          ) : (
            '暂时没有需要验收或决策的 Cue'
          )}
        </div>
      </Panel>
      <Panel wide title="任务创建" name="Create task" meta="支持 Markdown、成员提及和连续创建">
        <NewTask />
      </Panel>
      <TaskTable />
    </div>
  );
}
