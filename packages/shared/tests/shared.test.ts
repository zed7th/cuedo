import { describe, expect, test } from 'bun:test';
import { z } from 'zod';
import {
  ACTIVE_ITEM_STATUSES,
  AddSpaceMemberRequestSchema,
  BOARD_COLUMNS,
  CommandRequestSchema,
  CreateExternalLinkRequestSchema,
  CreateItemRequestSchema,
  HandleSchema,
  ITEM_PRIORITIES,
  ITEM_PRIORITY_META,
  ITEM_STATUSES,
  ItemPrioritySchema,
  ItemSchema,
  ItemSnapshotSchema,
  MCP_TOOL_NAMES,
  McpCreateTaskInputSchema,
  McpCueTaskInputSchema,
  McpListTasksInputSchema,
  McpUpdateTaskInputSchema,
  PRIORITY_WEIGHT,
  RouterOutputSchema,
  SetupRequestSchema,
  SlugSchema,
  SseEventSchema,
  buildSpaceActiveResourceUri,
  buildTaskSnapshotResourceUri,
  comparePriority,
  createEmptySnapshot,
  formatItemCompactLine,
  formatSeq,
  getPriorityMeta,
  isItemCuedTo,
  isTerminalStatus,
  normalizeHandle,
  normalizeTags,
  parseLinkSpec,
  parseSeq,
  renderItemSnapshotMarkdown,
  resolveEffectiveCueTargetId,
  slugifySpaceName,
  statusToGitIssueState,
} from '../src/index.ts';

describe('常量与基础标量 Schema', () => {
  test('看板列与状态集合定义准确', () => {
    expect(BOARD_COLUMNS).toEqual(['todo', 'doing', 'cue', 'done']);
    expect(ACTIVE_ITEM_STATUSES).toEqual(['todo', 'doing', 'cue']);
    expect(ITEM_STATUSES).toEqual(['todo', 'doing', 'cue', 'done', 'canceled']);
    expect(MCP_TOOL_NAMES).toEqual([
      'list_tasks',
      'get_task',
      'create_task',
      'update_task',
      'cue_task',
    ]);
  });

  test('四级优先级常量、权重、自解释元数据与校验 Schema 准确', () => {
    expect(ITEM_PRIORITIES).toEqual(['urgent', 'high', 'normal', 'low']);
    expect(PRIORITY_WEIGHT).toEqual({
      urgent: 0,
      high: 1,
      normal: 2,
      low: 3,
    });

    // 元数据与代号映射（P0 / P1 / P2 / P3）
    expect(ITEM_PRIORITY_META.urgent.code).toBe('P0');
    expect(ITEM_PRIORITY_META.high.code).toBe('P1');
    expect(ITEM_PRIORITY_META.normal.code).toBe('P2');
    expect(ITEM_PRIORITY_META.low.code).toBe('P3');
    expect(getPriorityMeta('high')).toEqual(ITEM_PRIORITY_META.high);
    expect(getPriorityMeta('high').label).toBe('高');
    expect(getPriorityMeta('high').shortLabel).toBe('P1 高');

    // 排序比较工具：urgent < high < normal < low
    const shuffled = ['low', 'normal', 'urgent', 'high'] as const;
    expect([...shuffled].sort(comparePriority)).toEqual(['urgent', 'high', 'normal', 'low']);

    // 所有派生 Schema 均支持 'high' 且拒绝非法优先级
    expect(ItemPrioritySchema.parse('high')).toBe('high');
    expect(() => ItemPrioritySchema.parse('critical')).toThrow();
    expect(CreateItemRequestSchema.parse({ title: '高优需求', priority: 'high' }).priority).toBe(
      'high',
    );
    expect(
      McpCreateTaskInputSchema.parse({ title: 'MCP 高优任务', priority: 'high' }).priority,
    ).toBe('high');
    expect(
      McpUpdateTaskInputSchema.parse({ seq: 1, expected_version: 1, priority: 'high' }).priority,
    ).toBe('high');
    expect(McpListTasksInputSchema.parse({ priority: 'high' }).priority).toBe('high');

    // JSON Schema 导出包含完整 4 档优先级枚举
    const priorityJsonSchema = z.toJSONSchema(ItemPrioritySchema);
    expect(priorityJsonSchema.enum).toEqual(['urgent', 'high', 'normal', 'low']);
  });

  test('HandleSchema 与 SlugSchema 校验与规范化', () => {
    expect(HandleSchema.parse('  Zed_01 ')).toBe('zed_01');
    expect(() => HandleSchema.parse('a')).toThrow();
    expect(() => HandleSchema.parse('-bad')).toThrow();

    expect(SlugSchema.parse(' CueDo-V1 ')).toBe('cuedo-v1');
    expect(SlugSchema.parse('x')).toBe('x');
    expect(() => SlugSchema.parse('bad_slug')).toThrow();
  });

  test('ItemSnapshotSchema 默认值与完整结构校验', () => {
    const empty = ItemSnapshotSchema.parse({});
    expect(empty).toEqual(createEmptySnapshot());

    const now = '2026-12-07T02:00:00.000Z';
    const item = ItemSchema.parse({
      id: '01JEXAMPLE0000000000000001',
      space_id: '01JSPACE000000000000000001',
      seq: 1,
      title: '实现 SQLite WAL 持久化',
      status: 'cue',
      priority: 'urgent',
      tags: ['backend', 'db'],
      creator_id: '01JACTOR000000000000000001',
      assignee_id: '01JACTOR000000000000000002',
      cue_to_id: '01JACTOR000000000000000001',
      parent_seq: null,
      snapshot: {
        body: '采用 Drizzle ORM + WAL 模式',
        notes: ['开启 foreign_keys = ON'],
        progress: '已完成迁移脚本，请验收',
        links: [{ label: 'PR #12', uri: 'https://github.com/zed/cuedo/pull/12', kind: 'pr' }],
        attachment_ids: ['01JATT00000000000000000001'],
      },
      version: 2,
      due_at: null,
      created_at: now,
      updated_at: now,
      completed_at: null,
    });
    expect(item.seq).toBe(1);
    expect(item.snapshot.links).toHaveLength(1);
  });
});

describe('无状态决策模型 6 个正交动作 Schema', () => {
  test('支持 $new_1 临时引用串联、多模态 caption、query、undo 与 clarify', () => {
    const output = RouterOutputSchema.parse({
      confidence: 'high',
      reply: '已创建登录修复任务并分配给 @cc，同时附加了截图说明',
      actions: [
        {
          type: 'create',
          temp_ref: '$new_1',
          title: '修复 OAuth 回调 500',
          priority: 'urgent',
          tags: ['auth'],
          assignee: 'cc',
          attachment_ids: ['att_01'],
          attachment_captions: { att_01: '控制台报错栈截图：NullPointerException at auth.ts:88' },
        },
        {
          type: 'update',
          target_seq: '$new_1',
          add_notes: ['不需要兼容旧版 v1 Token'],
        },
        {
          type: 'set_status',
          target_seq: 42,
          status: 'cue',
          cue_to: 'zed',
          progress: '等待确认接口错误码规范',
        },
        {
          type: 'query',
          statuses: ['cue', 'doing'],
          assignee: 'cc',
          limit: 20,
        },
        {
          type: 'undo',
          target_seq: 42,
        },
        {
          type: 'clarify',
          reason: '存在多条包含“登录”的活跃任务，请点选具体目标',
          candidates: [
            { seq: 12, title: '登录页样式调整', status: 'todo' },
            { seq: 18, title: '登录 Token 刷新逻辑', status: 'doing' },
          ],
          allow_create_new: true,
          pending_action: {
            type: 'update',
            target_seq: 0,
            add_notes: ['增加过期提醒'],
          },
        },
      ],
    });

    expect(output.actions).toHaveLength(6);
    expect(output.actions[0]?.type).toBe('create');
    expect(output.actions[5]?.type).toBe('clarify');
  });

  test('CommandRequestSchema 拒绝完全空请求，允许纯贴图或纯 resolved_action', () => {
    expect(() => CommandRequestSchema.parse({})).toThrow();
    expect(() => CommandRequestSchema.parse({ text: '   ' })).toThrow();

    expect(CommandRequestSchema.parse({ attachment_ids: ['att_1'] }).attachment_ids).toEqual([
      'att_1',
    ]);
    expect(
      CommandRequestSchema.parse({
        resolved_action: { type: 'set_status', target_seq: 12, status: 'done' },
      }).resolved_action?.type,
    ).toBe('set_status');
  });

  test('Zod v4 原生 toJSONSchema 可直接导出 RouterOutputSchema 给 LLM', () => {
    const jsonSchema = z.toJSONSchema(RouterOutputSchema);
    expect(jsonSchema.type).toBe('object');
    expect(jsonSchema.properties).toBeDefined();
    // 确认 RouterOutput JSON Schema 中已导出 4 级优先级（含 high）
    const serialized = JSON.stringify(jsonSchema);
    expect(serialized).toContain('"urgent","high","normal","low"');
  });

  test('RouterOutputSchema 支持 high 优先级的 create / update / query 动作', () => {
    const output = RouterOutputSchema.parse({
      confidence: 'high',
      reply: '已创建并筛选 P1 高优先级任务',
      actions: [
        { type: 'create', title: '优化首页加载耗时', priority: 'high' },
        { type: 'update', target_seq: 12, priority: 'high' },
        { type: 'query', priority: 'high', limit: 10 },
      ],
    });
    expect(output.actions).toHaveLength(3);
    expect(output.actions[0]?.type === 'create' && output.actions[0].priority).toBe('high');
    expect(output.actions[1]?.type === 'update' && output.actions[1].priority).toBe('high');
    expect(output.actions[2]?.type === 'query' && output.actions[2].priority).toBe('high');
  });
});

describe('MCP 5 个正交工具与 API / SSE 契约', () => {
  test('MCP 工具强制校验乐观锁与默认参数', () => {
    const listArgs = McpListTasksInputSchema.parse({});
    expect(listArgs.limit).toBe(30);

    // update_task 缺少 expected_version 必须失败
    expect(() => McpUpdateTaskInputSchema.parse({ seq: 5, status: 'doing' })).toThrow();
    const upd = McpUpdateTaskInputSchema.parse({
      space: 'cuedo-v1',
      seq: 5,
      expected_version: 3,
      claim: true,
    });
    expect(upd.expected_version).toBe(3);

    // cue_task 缺少 progress 或 expected_version 必须失败
    expect(() => McpCueTaskInputSchema.parse({ seq: 5, expected_version: 3 })).toThrow();
    const cue = McpCueTaskInputSchema.parse({
      seq: 5,
      expected_version: 3,
      progress: 'PR #19 已提，单测全绿，请验收',
      cue_to: 'zed',
    });
    expect(cue.cue_to).toBe('zed');
  });

  test('API 校验规则与 SSE 事件判别联合', () => {
    expect(() =>
      SetupRequestSchema.parse({ handle: 'zed', name: 'Zed', password: 'short' }),
    ).toThrow();
    expect(() => AddSpaceMemberRequestSchema.parse({ role: 'member' })).toThrow();
    expect(() => CreateExternalLinkRequestSchema.parse({ integration_id: 'int_1' })).toThrow();
    expect(
      CreateExternalLinkRequestSchema.parse({ integration_id: 'int_1', create_remote: true })
        .create_remote,
    ).toBe(true);

    const sse = SseEventSchema.parse({
      event: 'connected',
      data: {
        actor_id: 'act_1',
        space_ids: ['spc_1'],
        server_time: '2026-12-07T02:00:00.000Z',
      },
    });
    expect(sse.event).toBe('connected');
  });
});

describe('共享纯函数工具', () => {
  test('短号、handle、标签与 slug 处理', () => {
    expect(formatSeq(42)).toBe('#42');
    expect(parseSeq('#42')).toBe(42);
    expect(parseSeq('42')).toBe(42);
    expect(parseSeq(42)).toBe(42);
    expect(parseSeq('#0')).toBeNull();
    expect(parseSeq('abc')).toBeNull();

    expect(normalizeHandle(' @@CC ')).toBe('cc');
    expect(normalizeTags(['#Auth', ' auth ', 'API  V1', '', 'backend'])).toEqual([
      'auth',
      'api-v1',
      'backend',
    ]);

    expect(slugifySpaceName('CueDo V1 主仓')).toBe('cuedo-v1');
    expect(slugifySpaceName('个人收件箱', 'abc123')).toBe('space-abc123');
  });

  test('cue 状态目标推断与 Git Issue 状态映射', () => {
    const baseItem = {
      status: 'cue' as const,
      cue_to_id: null,
      creator_id: 'actor_creator',
    };
    expect(resolveEffectiveCueTargetId(baseItem)).toBe('actor_creator');
    expect(isItemCuedTo(baseItem, 'actor_creator')).toBe(true);
    expect(isItemCuedTo({ ...baseItem, cue_to_id: 'actor_reviewer' }, 'actor_reviewer')).toBe(true);
    expect(isItemCuedTo({ ...baseItem, status: 'doing' }, 'actor_creator')).toBe(false);

    expect(isTerminalStatus('done')).toBe(true);
    expect(isTerminalStatus('canceled')).toBe(true);
    expect(isTerminalStatus('cue')).toBe(false);
    expect(statusToGitIssueState('todo')).toBe('open');
    expect(statusToGitIssueState('doing')).toBe('open');
    expect(statusToGitIssueState('cue')).toBe('open');
    expect(statusToGitIssueState('done')).toBe('closed');
    expect(statusToGitIssueState('canceled')).toBe('closed');
  });

  test('链接解析、资源 URI、单行索引与活快照 Markdown 渲染', () => {
    expect(parseLinkSpec('pr:https://github.com/zed/cuedo/pull/19')).toEqual({
      kind: 'pr',
      uri: 'https://github.com/zed/cuedo/pull/19',
      label: 'PR #19',
    });
    expect(parseLinkSpec('https://example.com/docs/spec')).toEqual({
      kind: 'url',
      uri: 'https://example.com/docs/spec',
      label: 'spec',
    });
    expect(parseLinkSpec('packages/server/src/index.ts')).toEqual({
      kind: 'file',
      uri: 'packages/server/src/index.ts',
      label: 'index.ts',
    });

    expect(buildSpaceActiveResourceUri('cuedo-v1')).toBe('cuedo://spaces/cuedo-v1/active');
    expect(buildTaskSnapshotResourceUri('cuedo-v1', 42)).toBe('cuedo://spaces/cuedo-v1/tasks/42');

    const line = formatItemCompactLine({
      seq: 42,
      title: '修复 OAuth 登录回调 500',
      status: 'cue',
      priority: 'urgent',
      tags: ['auth', 'backend'],
      assignee_handle: 'cc',
      cue_to_handle: 'zed',
      due_at: '2026-12-10T00:00:00.000Z',
    });
    expect(line).toBe(
      '#42 [cue->@zed|@cc|urgent] 修复 OAuth 登录回调 500 | tags:auth,backend | due:2026-12-10',
    );

    const md = renderItemSnapshotMarkdown(
      {
        seq: 42,
        title: '修复 OAuth 登录回调 500',
        status: 'cue',
        priority: 'urgent',
        tags: ['auth'],
        version: 3,
        assignee_handle: 'cc',
        cue_to_handle: 'zed',
        snapshot: {
          body: '排查回调参数空指针问题',
          notes: ['不兼容旧版 v1 Token'],
          progress: '已修复并提交 PR，请验收',
          links: [{ kind: 'pr', label: 'PR #19', uri: 'https://github.com/zed/cuedo/pull/19' }],
          attachment_ids: ['att_1'],
        },
      },
      [
        {
          id: 'att_1',
          filename: 'error.png',
          mime_type: 'image/png',
          caption: '登录回调 500 截图',
          url: '/api/v1/attachments/att_1',
        },
      ],
    );
    expect(md).toContain('# #42 修复 OAuth 登录回调 500');
    expect(md).toContain('## 最新进展 / Cue 说明');
    expect(md).toContain('登录回调 500 截图');
  });
});
