/// <reference types="bun" />
import { settingsPagesFor } from '../src/components/settings/GlobalSettingsModal';
import { OidcStatus } from '../src/components/settings/InstancePanels';
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ActivityTimeline,
  matchesActivity,
  describeValue,
} from '../src/components/drawer/ItemActivity';
import { TaskTableView, sortRows, useTableColumns } from '../src/components/space/TaskTableView';
import {
  ItemEventSchema,
  ItemWithRelationsSchema,
  SpaceSummarySchema,
} from '@cuedo/shared';
import { InvitePage } from '../src/components/auth/InvitePage';
import { Sidebar } from '../src/components/layout/Sidebar';
import { LoginPage } from '../src/components/auth/LoginPage';
import { SetupPage } from '../src/components/auth/SetupPage';
import { MarkdownView, toggleMarkdownTask } from '../src/components/ui/MarkdownView';
import { MarkdownEditor, mentionAt } from '../src/components/ui/MarkdownEditor';
import { GlobalCueView } from '../src/components/cue/GlobalCueView';
import { KanbanBoardView } from '../src/components/space/KanbanBoardView';
import { SpaceHeader, EMPTY_FILTERS } from '../src/components/space/SpaceHeader';
import { ListSortMenu, TodoListView } from '../src/components/space/TodoListView';
import { TooltipProvider } from '../src/components/ui/tooltip';

const timestamp = '2026-12-13T00:00:00Z';
const space = SpaceSummarySchema.parse({
  id: 'demo',
  name: '产品研发',
  slug: 'demo',
  description: null,
  next_seq: 2,
  created_at: timestamp,
  updated_at: timestamp,
  member_count: 2,
  active_count: 1,
  cue_count: 1,
  my_role: 'owner',
});
const item = ItemWithRelationsSchema.parse({
  id: 'task',
  space_id: space.id,
  seq: 1,
  title: '检查移动端布局',
  status: 'cue',
  priority: 'high',
  tags: ['前端'],
  creator_id: 'user',
  cue_to_id: 'user',
  assignee_id: null,
  parent_seq: null,
  snapshot: { progress: '等待验收' },
  version: 2,
  due_at: null,
  completed_at: null,
  created_at: timestamp,
  updated_at: timestamp,
});
const noop = () => {};
const save = async () => {};
const common = {
  items: [item],
  members: [],
  actorMap: new Map(),
  isFiltered: false,
  selectedSeq: null,
  onSelectItem: noop,
  onResetFilters: noop,
  onCreateTask: noop,
};

describe('CueDo Light 页面渲染', () => {
  test('登录、初始化与邀请页使用统一品牌，不提供主题切换', () => {
    for (const page of [
      <LoginPage onSuccess={noop} />,
      <SetupPage onCompleted={noop} />,
      <InvitePage token="demo" onJoined={noop} onGoHome={noop} />,
    ]) {
      const html = renderToStaticMarkup(page);
      expect(html).toContain('CueDo');
      expect(html).not.toContain('深色');
    }
  });
  test('侧栏保留空间、设置和账号入口，计数说明用途', () => {
    const html = renderToStaticMarkup(
      <Sidebar
        actor={{
          id: 'user',
          name: '林夏',
          handle: 'lin',
          kind: 'human',
          owner_id: null,
          description: null,
        }}
        spaces={[space]}
        cueSummary={{ cue_count: 1, doing_count: 0 }}
        activePage="space"
        activeSpaceSlug="demo"
        sseState="connected"
        mobileOpen={false}
        onCloseMobile={noop}
        onSelectCue={noop}
        onSelectSpace={noop}
        onCreateSpace={noop}
        onOpenSettings={noop}
        onLogout={noop}
      />,
    );
    for (const text of [
      '我的任务',
      '1 Cue',
      '待我验收或决策',
      '产品研发',
      '新建空间',
      '全局设置',
      '退出登录',
      'aria-current="page"',
    ]) {
      expect(html).toContain(text);
    }
  });
  test('任务行保留行内操作、验收与排序，支持四种分组', () => {
    for (const groupBy of ['none', 'status', 'priority', 'assignee'] as const) {
      const html = renderToStaticMarkup(
        <TooltipProvider>
          <ListSortMenu sortField="priority" sortDir="asc" handleToggleSort={noop} />
          <TodoListView
            {...common}
            listSort={{ sortField: 'priority', sortDir: 'asc', handleToggleSort: noop }}
            onQuickCreateInGroup={noop}
            groupBy={groupBy}
            loading={false}
            onChangeStatus={save}
            onChangePriority={save}
            onChangeAssignee={save}
          />
        </TooltipProvider>,
      );
      expect(html).toContain('>Cue</span>');
      expect(html).not.toContain('#前端');
      expect(html).not.toContain(`#${item.seq}`);
      expect(html).toContain('列表排序，当前按优先级升序');
      if (groupBy === 'status') {
        expect(html).toContain('>Cue · 待验收或决策</span>');
        expect(html).toContain('在Cue分组新建任务');
      } else {
        expect(html).not.toContain('在Cue分组新建任务');
      }
      for (const text of [
        item.title,
        '通过',
        '指派负责人',
        '切换状态，当前：Cue · 待验收或决策',
        '修改优先级',
        '按截止日期排序',
        '按更新时间排序',
      ]) {
        expect(html).toContain(text);
      }
    }
  });
  test('看板卡片提供行内优先级和负责人快选，状态由列头表示', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <KanbanBoardView
          {...common}
          onMoveStatus={save}
          onChangePriority={save}
          onChangeAssignee={save}
          onQuickCreateInColumn={noop}
        />
      </TooltipProvider>,
    );
    expect(html).toContain('修改优先级，当前：P1 高');
    expect(html).toContain('指派负责人');
    expect(html).not.toContain('切换状态，当前');
    expect(html).toContain('拖动卡片');
    expect(html).toContain('已完成');
    expect(html).toContain(item.title);
    expect(html).toContain('在 Cue · 待验收或决策 中快速新建');
    expect(html).toContain('等待验收');
    expect(html).toContain('前端');
  });
  test('空间入口、全局验收与 Markdown 编辑', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <SpaceHeader
          onOpenMenu={noop}
          onCreateTask={noop}
          space={space}
          members={[]}
          availableTags={[]}
          viewMode="list"
          listGroupBy="status"
          filters={EMPTY_FILTERS}
          totalCount={1}
          onChangeViewMode={noop}
          onChangeListGroupBy={noop}
          onChangeFilters={noop}
          onOpenSpaceSettings={noop}
        />
        <MarkdownEditor members={[]} value="普通文本" onChange={noop} />
        <GlobalCueView
          onCreateTask={noop}
          onOpenMenu={noop}
          cueItems={[item]}
          doingItems={[]}
          todoItems={[{ ...item, seq: 2, status: 'todo', title: '检查日程' }]}
          onStart={save}
          actorMap={new Map()}
          loading={false}
          onRefresh={noop}
          onOpenItem={noop}
          onNavigateSpace={noop}
          onApproveDone={save}
          onReturnTodo={save}
        />
      </TooltipProvider>,
    );
    for (const text of [
      '搜索当前空间',
      '筛选任务',
      '新建任务',
      '按状态分组',
      '我的任务',
      '切换空间导航',
      '我负责的待办',
      '开始处理',
      'P1 高',
      '验收通过',
      '退回待办',
      '空间设置',
      '表格',
      '待办',
      '进行中',
      'Cue · 待我验收或决策',
      '提及成员',
      '退回',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('继续编辑');
    expect(html).not.toContain('>预览<');
    expect(html.split(item.title)).toHaveLength(2);
  });
});

describe('表格与活动历史', () => {
  test('任务表格按选择的列渲染，保留行内操作和选中任务', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <TaskTableView
          {...common}
          selectedSeq={item.seq}
          columns={['title', 'priority', 'status', 'assignee', 'progress']}
          onChangeStatus={save}
          onChangePriority={save}
          onChangeAssignee={save}
        />
      </TooltipProvider>,
    );
    for (const text of [
      '<table ',
      'aria-selected="true"',
      '按任务排序',
      '修改优先级',
      '切换状态',
      '指派负责人',
      '等待验收',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('按截止日期排序');
    expect(html).not.toContain('按编号排序');
    expect(html).not.toContain('按创建人排序');
  });

  test('排序保留原数组，无截止日期始终排在最后', () => {
    const urgent = { ...item, seq: 3, priority: 'urgent' as const, due_at: '2026-12-15T00:00:00Z' };
    const later = { ...item, seq: 2, status: 'done' as const, due_at: '2026-12-30T00:00:00Z' };
    const rows = [item, later, urgent];
    expect(sortRows(rows, 'priority', true)[0]).toBe(urgent);
    expect(sortRows(rows, 'due_at', true)).toEqual([urgent, later, item]);
    expect(sortRows(rows, 'due_at', false)).toEqual([later, urgent, item]);
    expect(sortRows(rows, 'status', true).at(-1)).toBe(later);
    expect(rows[0]).toBe(item);
  });

  const member = {
    id: 'user',
    kind: 'human' as const,
    name: '林夏',
    handle: 'lin',
    description: null,
    owner_id: null,
  };
  const actors = new Map([[member.id, member]]);
  test('默认表格将编号和任务放在首列，创建人紧跟负责人', () => {
    function DefaultTable() {
      const { columns } = useTableColumns('cuedo.test.table_columns');
      return (
        <TaskTableView
          {...common}
          columns={columns}
          actorMap={actors}
          onChangeStatus={save}
          onChangePriority={save}
          onChangeAssignee={save}
        />
      );
    }
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <DefaultTable />
      </TooltipProvider>,
    );
    const headers = html
      .split('<th ')
      .slice(1)
      .map((s) => s.split('</th>')[0]);
    expect(headers[0]).toContain('按编号排序');
    expect(headers[0]).toContain('按任务排序');
    expect(headers[3]).toContain('按负责人排序');
    expect(headers[4]).toContain('按创建人排序');
    const cells = html
      .split('<td>')
      .slice(1)
      .map((s) => s.split('</td>')[0]);
    expect(cells[0]).toContain(`>${item.seq}</span>`);
    expect(cells[0]).toContain(item.title);
    expect(cells[4]).toContain(member.name);
  });

  const event = ItemEventSchema.parse({
    id: 'ev',
    space_id: space.id,
    item_id: item.id,
    item_seq: item.seq,
    item_version: 2,
    actor_id: 'user',
    type: 'item.cued',
    source: 'ui',
    raw_input: null,
    created_at: timestamp,
    diff: { status: { from: 'doing', to: 'cue' }, cue_to_id: { from: null, to: member.id } },
  });

  test('活动可按状态流转、Cue 和内容筛选，事件值显示用户可读名称', () => {
    expect(matchesActivity(event, 'Cue')).toBe(true);
    expect(matchesActivity(event, '状态流转')).toBe(true);
    expect(matchesActivity(event, '内容更新')).toBe(false);
    const updated = {
      ...event,
      type: 'item.updated' as const,
      diff: { 'snapshot.progress': { from: null, to: '开始测试' } },
    };
    expect(matchesActivity(updated, '内容更新')).toBe(true);
    expect(matchesActivity(updated, 'Cue')).toBe(false);
    expect(
      matchesActivity({ ...updated, diff: { status: { from: 'cue', to: 'done' } } }, 'Cue'),
    ).toBe(true);
    expect(describeValue('assignee_id', 'user', actors)).toBe('林夏');
    expect(describeValue('priority', 'high', actors)).toBe('P1 高');
    expect(describeValue('status', 'doing', actors)).toBe('进行中');
  });

  test('只读活动摘要按行展开版本、来源和变更内容', () => {
    const html = renderToStaticMarkup(
      <ActivityTimeline
        events={[
          event,
          {
            ...event,
            id: 'first',
            type: 'item.created',
            item_version: 1,
            diff: {},
          },
        ]}
        actors={actors}
        state="ready"
        onRetry={noop}
      />,
    );
    for (const text of [
      '活动历史',
      '筛选活动，当前：全部',
      '切换时间顺序，当前最新在前',
      'v2 · 界面操作',
      '林夏',
      '发起 Cue',
      '创建任务',
    ])
      expect(html).toContain(text);
    expect(html).not.toMatch(/撤销|恢复/);
    expect(html.match(/<summary /g)).toHaveLength(2);
    expect(html).not.toContain('查看详情');
    expect(html).not.toContain('role="tablist"');
  });

  test('优先级和状态直接比较前后值，自己指派时不重复成员名', () => {
    const html = renderToStaticMarkup(
      <ActivityTimeline
        events={[
          {
            ...event,
            id: 'priority',
            type: 'item.updated',
            diff: { priority: { from: 'normal', to: 'low' } },
          },
          {
            ...event,
            id: 'assign',
            type: 'item.assigned',
            diff: { assignee_id: { from: null, to: member.id } },
          },
          {
            ...event,
            id: 'status',
            type: 'item.status_changed',
            diff: { status: { from: 'todo', to: 'doing' } },
          },
        ]}
        actors={actors}
        state="ready"
        onRetry={noop}
      />,
    );
    const summaries = Array.from(
      html.matchAll(/<summary [^>]*>(.*?)<\/summary>/g),
      (match) => match[1]!,
    );
    expect(summaries[0]).toContain('优先级 P2 中 → P3 低');
    expect(summaries[1]).toContain('将任务指派给自己');
    expect(summaries[2]).toContain('状态 待办 → 进行中');
    for (const summary of summaries) expect(summary).not.toContain('界面操作');
  });
});

test('Markdown 支持表格、清单、代码、提及和安全链接', () => {
  const html = renderToStaticMarkup(
    <MarkdownView
      content={
        '**重点** @alice \n\n- [x] 已验收\n\n|列|值|\n|---|---|\n|1|2|\n\n`@code` [恶意](javascript:alert(1)) <script>test</script> [示例](https://example.com)'
      }
    />,
  );
  for (const part of [
    '<strong>重点</strong>',
    'md-mention',
    '已勾选',
    '<table>',
    '<code>@code</code>',
    'noopener noreferrer',
  ])
    expect(html).toContain(part);
  for (const part of ['javascript:', '<script', '<input']) expect(html).not.toContain(part);
  expect(mentionAt('请 @ali', 6)?.query).toBe('ali');
  expect(mentionAt('a@ali', 5)).toBeNull();
});

test('勾选 Markdown 时只更新选中的任务标记，支持嵌套和有序列表', () => {
  const raw = '- [ ] 复核\r\n  1. [x] 复核\r\n\r\n`- [ ] 复核`';
  const html = renderToStaticMarkup(<MarkdownView content={raw} onChange={noop} />);
  expect(html.match(/role="checkbox"/g)).toHaveLength(2);
  expect(toggleMarkdownTask(raw, raw.indexOf('1.'))).toBe(raw.replace('[x]', '[ ]'));
  expect(toggleMarkdownTask(raw, 0)).toBe(raw.replace('[ ]', '[x]'));
  expect(toggleMarkdownTask(raw, raw.indexOf('复核'))).toBe(raw);
});

test('新建、列表与详情共用本地截止日期', async () => {
  const { dueAtEndOfDay, localDay } = await import('../src/lib/format');
  for (const day of ['2026-01-01', '2026-07-02', '2026-12-31']) {
    const iso = dueAtEndOfDay(day)!;
    expect(localDay(iso)).toBe(day);
    expect(new Date(iso).getHours()).toBe(23);
  }
  expect(dueAtEndOfDay('')).toBeNull();
});

test('设置中心按实例角色展示导航，OIDC 仅展示环境配置状态和回调', () => {
  expect(settingsPagesFor('member').map((p) => p.value)).toEqual(['connections', 'agents']);
  expect(settingsPagesFor('admin').map((p) => p.value)).toEqual([
    'connections',
    'general',
    'members',
    'integrations',
    'storage',
    'llm',
    'agents',
  ]);
  const html = renderToStaticMarkup(
    <OidcStatus
      oidc={{
        issuer: 'https://login.example.test',
        name: '团队登录',
        issue: null,
        callback_url: 'https://tasks.example.test/api/v1/auth/oidc/callback',
      }}
    />,
  );
  expect(html).toContain('由环境变量管理');
  expect(html).toContain('/api/v1/auth/oidc/callback');
  expect(html).not.toContain('<input');
});
