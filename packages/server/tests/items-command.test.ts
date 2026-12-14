import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import { createDatabase } from '../src/db/index.ts';
import { parseFallbackCommand } from '../src/services/llm-router.ts';
import {
  createTestServer,
  reqJson,
  setupAdmin,
  type TestServerHandle,
} from './helpers.ts';

let handle: TestServerHandle | null = null;

afterEach(() => {
  handle?.cleanup();
  handle = null;
});

describe('任务 CRUD、CAS 409、Cue 聚合与无状态决策路由', () => {
  test('Item 乐观锁 CAS 409 Diff、Cue 状态机、全局 Cue 聚合与只读活动历史', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, actor: zed, space } = await setupAdmin(app);

    // 1. 建单
    const createRes = await reqJson(app, `/api/v1/spaces/${space.slug}/items`, {
      method: 'POST',
      cookie,
      body: {
        title: '修复 OAuth 回调 500',
        priority: 'urgent',
        tags: ['Auth', '#Backend', 'auth'],
        body: '老版本解析 state 失败',
        notes: ['补充回归测试'],
      },
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      item: {
        seq: number;
        version: number;
        tags: string[];
        status: string;
        snapshot: { body: string; notes: string[] };
      };
      event_id: string;
    };
    expect(created.item.seq).toBe(1);
    expect(created.item.version).toBe(1);
    expect(created.item.tags).toEqual(['auth', 'backend']);

    // 2. 认领推进至 doing (v1 -> v2)
    const claimRes = await reqJson(
      app,
      `/api/v1/spaces/${space.id}/items/1`,
      {
        method: 'PATCH',
        cookie,
        body: {
          expected_version: 1,
          claim: true,
          add_notes: ['先不兼容旧 Token'],
          progress: '定位到 cookie 解析问题',
        },
      },
    );
    expect(claimRes.status).toBe(200);
    const v2 = (await claimRes.json()) as {
      item: {
        version: number;
        status: string;
        assignee_id: string;
        snapshot: { notes: string[]; progress: string };
      };
      event_id: string;
    };
    expect(v2.item.version).toBe(2);
    expect(v2.item.status).toBe('doing');
    expect(v2.item.assignee_id).toBe(zed.id);
    expect(v2.item.snapshot.notes).toEqual(['补充回归测试', '先不兼容旧 Token']);

    // 全局 Cue 聚合此时应含 1 条 doing
    const cueDoing = (await (
      await reqJson(app, '/api/v1/me/cue', { cookie })
    ).json()) as { cue_items: unknown[]; doing_items: Array<{ seq: number }> };
    expect(cueDoing.doing_items).toHaveLength(1);
    expect(cueDoing.cue_items).toHaveLength(0);

    // 3. 语义化 Cue 呼叫（省略 cue_to 默认呼叫 creator，v2 -> v3）
    const cueRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items/1/cue`,
      {
        method: 'POST',
        cookie,
        body: {
          expected_version: 2,
          progress: 'PR #42 已就绪请过目',
          add_links: [
            { label: 'PR #42', uri: 'https://github.com/org/repo/pull/42', kind: 'pr' },
          ],
        },
      },
    );
    expect(cueRes.status).toBe(200);
    const v3 = (await cueRes.json()) as {
      item: {
        version: number;
        status: string;
        cue_to_id: string;
        snapshot: { progress: string; links: unknown[] };
      };
      event_id: string;
    };
    expect(v3.item.version).toBe(3);
    expect(v3.item.status).toBe('cue');
    expect(v3.item.cue_to_id).toBe(zed.id);

    // 全局 Cue 聚合现在应命中 cue_items
    const cueGlobal = (await (
      await reqJson(app, '/api/v1/me/cue', { cookie })
    ).json()) as {
      cue_items: Array<{ seq: number; space_slug: string }>;
      doing_items: unknown[];
    };
    expect(cueGlobal.cue_items).toHaveLength(1);
    expect(cueGlobal.cue_items[0]?.space_slug).toBe('inbox');

    // 4. 用过期版本 expected_version=1 更新 -> 触发 409 VERSION_CONFLICT + 增量 Diff
    const conflictRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items/1`,
      {
        method: 'PATCH',
        cookie,
        body: { expected_version: 1, title: '旧版本盲目覆盖' },
      },
    );
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as {
      error: {
        code: string;
        details: {
          expected_version: number;
          current_version: number;
          latest_item: { version: number; status: string };
          diff_since_expected: Record<string, { from: unknown; to: unknown }>;
        };
      };
    };
    expect(conflictBody.error.code).toBe('VERSION_CONFLICT');
    expect(conflictBody.error.details.expected_version).toBe(1);
    expect(conflictBody.error.details.current_version).toBe(3);
    expect(conflictBody.error.details.latest_item.status).toBe('cue');
    expect(conflictBody.error.details.diff_since_expected.status).toEqual({
      from: 'todo',
      to: 'cue',
    });

    // 旧写入口已移除，历史仍按版本倒序返回字段差异。
    const removed = await reqJson(app, `/api/v1/spaces/${space.slug}/undo`, {
      method: 'POST',
      cookie,
      body: { event_id: v3.event_id },
    });
    expect(removed.status).toBe(404);
    const evRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items/1/events`,
      { cookie },
    );
    const { events } = (await evRes.json()) as {
      events: Array<{ type: string; item_version: number }>;
    };
    expect(events.map((event) => event.item_version)).toEqual([3, 2, 1]);
    expect(events[0]).toMatchObject({
      type: 'item.cued',
      diff: { status: { from: 'doing', to: 'cue' } },
    });
    for (const event of events) expect(event).not.toHaveProperty('prev_state');
  });

  test('无 LLM API Key 时的确定性降级 Fallback（建单、中文改状态、查询）', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);

    // 1. 普通建单（首行标题 + 多行正文 + 标签 + 紧急）
    const cmdCreate = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/command`,
      {
        method: 'POST',
        cookie,
        body: { text: '紧急 修复账单导出 #billing @zed\n导出 CSV 缺少表头' },
      },
    );
    expect(cmdCreate.status).toBe(200);
    const createResp = (await cmdCreate.json()) as {
      used_fallback: boolean;
      executed_actions: Array<{
        type: string;
        item?: {
          seq: number;
          priority: string;
          tags: string[];
          snapshot: { body: string };
        };
      }>;
    };
    expect(createResp.used_fallback).toBe(true);
    expect(createResp.executed_actions[0]?.type).toBe('create');
    expect(createResp.executed_actions[0]?.item?.priority).toBe('urgent');
    expect(createResp.executed_actions[0]?.item?.tags).toContain('billing');
    expect(createResp.executed_actions[0]?.item?.snapshot.body).toBe(
      '导出 CSV 缺少表头',
    );

    // 2. 中文快捷改状态：#1 过了 -> done
    const cmdDone = await reqJson(app, `/api/v1/spaces/${space.slug}/command`, {
      method: 'POST',
      cookie,
      body: { text: '#1 过了' },
    });
    const doneResp = (await cmdDone.json()) as {
      executed_actions: Array<{ item?: { status: string; completed_at: string | null } }>;
    };
    expect(doneResp.executed_actions[0]?.item?.status).toBe('done');
    expect(doneResp.executed_actions[0]?.item?.completed_at).not.toBeNull();

    // 3. 查询：?账单
    const cmdQuery = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/command`,
      {
        method: 'POST',
        cookie,
        body: { text: '?账单' },
      },
    );
    const queryResp = (await cmdQuery.json()) as {
      query_result: Array<{ seq: number }>;
    };
    expect(queryResp.query_result).toHaveLength(1);
    expect(queryResp.query_result[0]?.seq).toBe(1);

    expect(doneResp).not.toHaveProperty('undoable_event_ids');
    for (const body of [{ text: '撤销' }, { resolved_action: { type: 'undo' } }]) {
      const res = await reqJson(app, `/api/v1/spaces/${space.slug}/command`, {
        method: 'POST',
        cookie,
        body,
      });
      expect(res.status).toBe(400);
    }
  });

  test('Mock OpenAI LLM：复合 $new_1 动作、多模态图片回填 caption、body_mode merge 与 Clarify 零二次调用', async () => {
    const llmCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    let nextLlmOutput: string | (() => string) = '';

    const mockFetch: typeof fetch = (async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      llmCalls.push({ url, body });
      const content =
        typeof nextLlmOutput === 'function' ? nextLlmOutput() : nextLlmOutput;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    handle = createTestServer({
      env: {
        CUEDO_LLM_PROVIDER: 'openai_compatible',
        CUEDO_LLM_BASE_URL: 'https://mock-llm.local/v1',
        CUEDO_LLM_MODEL: 'gpt-4o-mini',
        CUEDO_LLM_API_KEY: 'sk-test',
      },
      fetchFn: mockFetch,
    });
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);

    // 上传一张 PNG 截图用于多模态 Command
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    const form = new FormData();
    form.append(
      'file',
      new File([pngBytes], 'error-shot.png', { type: 'image/png' }),
    );
    const uploadRes = await app.request(
      `/api/v1/spaces/${space.slug}/attachments`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: form,
      },
    );
    expect(uploadRes.status).toBe(201);
    const { attachment } = (await uploadRes.json()) as {
      attachment: { id: string };
    };

    // 1. 复合动作 $new_1 + 多模态图片自动回填 caption
    nextLlmOutput = JSON.stringify({
      confidence: 'high',
      reply: '已创建主任务及子任务，并提取截图说明',
      actions: [
        {
          type: 'create',
          temp_ref: '$new_1',
          title: '排查登录页 502 错误',
          body: 'Nginx 上游超时',
          attachment_ids: [attachment.id],
          attachment_captions: {
            [attachment.id]: '浏览器报错 502 Bad Gateway 截图',
          },
        },
        {
          type: 'create',
          title: '补充上游健康检查超时配置',
          parent_seq: '$new_1',
        },
      ],
    });

    const multiRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/command`,
      {
        method: 'POST',
        cookie,
        body: {
          text: '看图建一个排查任务并拆一个超时配置子任务',
          attachment_ids: [attachment.id],
        },
      },
    );
    expect(multiRes.status).toBe(200);
    const multiData = (await multiRes.json()) as {
      executed_actions: Array<{
        item?: {
          seq: number;
          parent_seq: number | null;
          attachments?: Array<{ id: string; caption: string | null }>;
        };
      }>;
    };
    expect(multiData.executed_actions).toHaveLength(2);
    expect(multiData.executed_actions[0]?.item?.seq).toBe(1);
    expect(multiData.executed_actions[1]?.item?.parent_seq).toBe(1);
    expect(multiData.executed_actions[0]?.item?.attachments?.[0]?.caption).toBe(
      '浏览器报错 502 Bad Gateway 截图',
    );

    // 验证发给 LLM 的消息含 image_url base64 多模态块
    const firstCallMessages = llmCalls[0]?.body.messages as Array<{
      content: unknown;
    }>;
    expect(Array.isArray(firstCallMessages[1]?.content)).toBe(true);

    // 2. body_mode: 'merge' 单步零历史归并
    let callStep = 0;
    nextLlmOutput = () => {
      callStep++;
      if (callStep === 1) {
        return JSON.stringify({
          confidence: 'high',
          reply: '已融合补充背景说明',
          actions: [
            {
              type: 'update',
              target_seq: 1,
              body_mode: 'merge',
              body: '同时检查 Cloudflare 60 秒超时阈值',
            },
          ],
        });
      }
      return 'Nginx 上游超时，同时需检查 Cloudflare 60 秒超时阈值。';
    };

    const mergeRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/command`,
      {
        method: 'POST',
        cookie,
        body: { text: '给 #1 补充一下检查 Cloudflare 60 秒超时' },
      },
    );
    expect(mergeRes.status).toBe(200);
    const mergeData = (await mergeRes.json()) as {
      executed_actions: Array<{ item?: { snapshot: { body: string } } }>;
    };
    expect(mergeData.executed_actions[0]?.item?.snapshot.body).toBe(
      'Nginx 上游超时，同时需检查 Cloudflare 60 秒超时阈值。',
    );

    // 3. Clarify 模糊指代 -> 返回候选卡片 -> 点选 resolved_action 零二次 LLM 直达落库
    nextLlmOutput = JSON.stringify({
      confidence: 'low',
      reply: '有多条相关任务，请点选要完成的那一条',
      actions: [
        {
          type: 'clarify',
          reason: '有两条排查相关任务',
          candidates: [
            { seq: 1, title: '排查登录页 502 错误', status: 'todo' },
            { seq: 2, title: '补充上游健康检查超时配置', status: 'todo' },
          ],
          allow_create_new: false,
          pending_action: {
            type: 'set_status',
            target_seq: 0,
            status: 'done',
          },
        },
      ],
    });

    const clarifyRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/command`,
      {
        method: 'POST',
        cookie,
        body: { text: '把那个超时的标完成' },
      },
    );
    const clarifyData = (await clarifyRes.json()) as {
      clarification: { candidates: unknown[]; pending_action: Record<string, unknown> };
    };
    expect(clarifyData.clarification.candidates).toHaveLength(2);

    const callsBeforeResolved = llmCalls.length;
    const resolvedRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/command`,
      {
        method: 'POST',
        cookie,
        body: {
          resolved_action: {
            type: 'set_status',
            target_seq: 2,
            status: 'done',
          },
        },
      },
    );
    expect(resolvedRes.status).toBe(200);
    const resolvedData = (await resolvedRes.json()) as {
      executed_actions: Array<{ item?: { seq: number; status: string } }>;
    };
    expect(resolvedData.executed_actions[0]?.item?.seq).toBe(2);
    expect(resolvedData.executed_actions[0]?.item?.status).toBe('done');
    // 严格验证零二次 LLM 调用
    expect(llmCalls.length).toBe(callsBeforeResolved);
  });

  test('Mock Anthropic Provider 连通性探测（POST /api/v1/settings/test-llm）', async () => {
    let capturedHeaders: Headers | null = null;
    const mockFetch: typeof fetch = (async (_input, init) => {
      capturedHeaders = new Headers(init?.headers);
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: 'pong' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    handle = createTestServer({
      env: {
        CUEDO_LLM_PROVIDER: 'anthropic',
        CUEDO_LLM_BASE_URL: 'https://api.anthropic.com',
        CUEDO_LLM_MODEL: 'claude-3-5-haiku-latest',
        CUEDO_LLM_API_KEY: 'sk-ant-mock',
      },
      fetchFn: mockFetch,
    });
    const { app } = handle;
    const { cookie } = await setupAdmin(app);

    const testRes = await reqJson(app, '/api/v1/settings/test-llm', {
      method: 'POST',
      cookie,
    });
    expect(testRes.status).toBe(200);
    const testData = (await testRes.json()) as { ok: boolean; model: string };
    expect(testData.ok).toBe(true);
    expect(testData.model).toBe('claude-3-5-haiku-latest');
    expect(capturedHeaders!.get('x-api-key')).toBe('sk-ant-mock');
    expect(capturedHeaders!.get('anthropic-version')).toBe('2023-06-01');
  });

  test('子任务查询限定当前空间和直接父任务，分页前筛选', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);
    const other = await reqJson(app, '/api/v1/spaces', {
      method: 'POST', cookie, body: { name: '另一个空间', slug: 'other-tasks' },
    });
    expect(other.status).toBe(201);
    for (const slug of [space.slug, 'other-tasks']) {
      const url = `/api/v1/spaces/${slug}/items`;
      for (const [index, parent_seq] of [null, 1, 2, 1].entries()) {
        const response = await reqJson(app, url, {
          method: 'POST', cookie, body: { title: slug + index, parent_seq },
        });
        expect(response.status).toBe(201);
      }
    }
    const url = `/api/v1/spaces/${space.slug}/items`;
    const result = await reqJson(app, url + '?parent_seq=1&limit=1', { cookie });
    expect(await result.json()).toMatchObject({total:2,items:[{space_id:space.id,parent_seq:1}]});
    expect((await reqJson(app, url+'?parent_seq=-1', {cookie})).status).toBe(400);
    expect((await reqJson(app, url+'?parent_seq=1', {})).status).toBe(401);
    expect((await reqJson(app,url,{method:'POST',cookie,body:{title:'缺少父任务',parent_seq:99}})).status).toBe(400);
    const reparent=(seq:number,parent_seq:number|null)=>reqJson(app,url+'/'+seq,{method:'PATCH',cookie,body:{parent_seq}});
    expect((await reparent(1,3)).status).toBe(400);
    expect((await reparent(2,2)).status).toBe(400);
    expect((await reparent(1,99)).status).toBe(400);
    const moved=await reparent(2,null);
    expect(moved.status).toBe(200);
    expect((await reparent(1,3)).status).toBe(200);
    expect((await reparent(2, 1)).status).toBe(400);
  });

  test('四级优先级创建、列表/Cue/上下文排序（urgent -> high -> normal -> low）与 ?priority=high 筛选', async () => {
    handle = createTestServer();
    const { app, ctx } = handle;
    const { cookie, space } = await setupAdmin(app);

    // 故意以乱序（low -> normal -> high -> urgent）创建 4 条 cue 任务
    const priorities = ['low', 'normal', 'high', 'urgent'] as const;
    for (const p of priorities) {
      const res = await reqJson(app, `/api/v1/spaces/${space.slug}/items`, {
        method: 'POST',
        cookie,
        body: {
          title: `Cue 任务 (${p})`,
          status: 'cue',
          priority: p,
        },
      });
      expect(res.status).toBe(201);
      const created = (await res.json()) as { item: { priority: string } };
      expect(created.item.priority).toBe(p);
    }

    // 再以乱序创建 4 条 doing 并指派给自己的任务，验证 doing_items 排序
    for (const p of ['normal', 'low', 'urgent', 'high'] as const) {
      const res = await reqJson(app, `/api/v1/spaces/${space.slug}/items`, {
        method: 'POST',
        cookie,
        body: {
          title: `Doing 任务 (${p})`,
          status: 'doing',
          assignee_handle: 'zed',
          priority: p,
        },
      });
      expect(res.status).toBe(201);
    }

    // 1. 空间列表排序应严格为 urgent -> high -> normal -> low
    const listRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items?statuses=cue`,
      { cookie },
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as {
      items: Array<{ priority: string }>;
      total: number;
    };
    expect(listData.total).toBe(4);
    expect(listData.items.map((i) => i.priority)).toEqual([
      'urgent',
      'high',
      'normal',
      'low',
    ]);

    // 2. ?priority=high 筛选只返回 high 任务，非法优先级返回 400
    const highOnlyRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items?priority=high`,
      { cookie },
    );
    expect(highOnlyRes.status).toBe(200);
    const highOnly = (await highOnlyRes.json()) as {
      items: Array<{ priority: string; title: string }>;
      total: number;
    };
    expect(highOnly.total).toBe(2);
    expect(highOnly.items.every((i) => i.priority === 'high')).toBe(true);

    const invalidPrioRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items?priority=critical`,
      { cookie },
    );
    expect(invalidPrioRes.status).toBe(400);

    // 3. 全局 /api/v1/me/cue 的 cue_items 与 doing_items 均按四级优先级排序
    const globalCueRes = await reqJson(app, '/api/v1/me/cue', { cookie });
    expect(globalCueRes.status).toBe(200);
    const globalCue = (await globalCueRes.json()) as {
      cue_items: Array<{ priority: string }>;
      doing_items: Array<{ priority: string }>;
    };
    expect(globalCue.cue_items.map((i) => i.priority)).toEqual([
      'urgent',
      'high',
      'normal',
      'low',
    ]);
    expect(globalCue.doing_items.map((i) => i.priority)).toEqual([
      'urgent',
      'high',
      'normal',
      'low',
    ]);

    // 4. 无状态决策上下文活跃任务排序同样遵循四级优先级
    const compact = ctx.itemService.getCompactContextItems(space.id);
    expect(compact.map((i) => i.priority)).toEqual([
      'urgent',
      'urgent',
      'high',
      'high',
      'normal',
      'normal',
      'low',
      'low',
    ]);
  });

  test('无 LLM Fallback 规则精准识别四级优先级，Mock LLM Prompt 包含 4 级指引并支持 high 动作', async () => {
    const members = new Set(['zed', 'cc']);

    // 1. 直接单测 parseFallbackCommand 的四级关键词映射与边界防误伤
    const p0 = parseFallbackCommand({ text: 'P0 线上支付回调失败' }, members);
    expect(p0.actions[0]?.type === 'create' && p0.actions[0].priority).toBe('urgent');

    const p1a = parseFallbackCommand({ text: 'P1 高优：优化看板拖拽性能' }, members);
    expect(p1a.actions[0]?.type === 'create' && p1a.actions[0].priority).toBe('high');

    const p1b = parseFallbackCommand({ text: '高优先级 补齐审计日志导出' }, members);
    expect(p1b.actions[0]?.type === 'create' && p1b.actions[0].priority).toBe('high');

    const p3a = parseFallbackCommand({ text: 'P3 低优 调整空状态插画间距' }, members);
    expect(p3a.actions[0]?.type === 'create' && p3a.actions[0].priority).toBe('low');

    const p3b = parseFallbackCommand({ text: '低优先级 整理旧版文档注释' }, members);
    expect(p3b.actions[0]?.type === 'create' && p3b.actions[0].priority).toBe('low');

    const p2 = parseFallbackCommand({ text: 'P2 常规依赖小版本升级' }, members);
    expect(p2.actions[0]?.type === 'create' && p2.actions[0].priority).toBe('normal');

    // 包含“优先级”字样但未指定档位时，不得误判为 high
    const neutral = parseFallbackCommand({ text: '调整任务优先级徽章样式' }, members);
    expect(neutral.actions[0]?.type === 'create' && neutral.actions[0].priority).toBeUndefined();

    // 2. 端到端通过 /command 无 LLM 模式创建 P1 高优任务
    handle = createTestServer();
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);

    const fbRes = await reqJson(app, `/api/v1/spaces/${space.slug}/command`, {
      method: 'POST',
      cookie,
      body: { text: 'P1 高优 修复 WebSocket 断线重连 #realtime' },
    });
    expect(fbRes.status).toBe(200);
    const fbData = (await fbRes.json()) as {
      used_fallback: boolean;
      executed_actions: Array<{ item?: { priority: string; tags: string[] } }>;
    };
    expect(fbData.used_fallback).toBe(true);
    expect(fbData.executed_actions[0]?.item?.priority).toBe('high');
    expect(fbData.executed_actions[0]?.item?.tags).toContain('realtime');

    handle.cleanup();
    handle = null;

    // 3. Mock LLM 校验 System Prompt 含 4 级分级说明，且支持 create / query priority='high'
    let capturedSystemPrompt = '';
    let mockReply = '';
    const mockFetch: typeof fetch = (async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: Array<{ role: string; content: string }>;
      };
      capturedSystemPrompt =
        body.messages?.find((m) => m.role === 'system')?.content ?? '';
      return new Response(
        JSON.stringify({ choices: [{ message: { content: mockReply } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    handle = createTestServer({
      env: {
        CUEDO_LLM_PROVIDER: 'openai_compatible',
        CUEDO_LLM_BASE_URL: 'https://mock-llm.local/v1',
        CUEDO_LLM_MODEL: 'gpt-4o-mini',
        CUEDO_LLM_API_KEY: 'sk-test-priority',
      },
      fetchFn: mockFetch,
    });
    const admin2 = await setupAdmin(handle.app);

    mockReply = JSON.stringify({
      confidence: 'high',
      reply: '已创建 P1 高优任务并查询全部高优项',
      actions: [
        { type: 'create', title: 'P1 性能压测与限流', priority: 'high' },
        { type: 'query', priority: 'high', limit: 20 },
      ],
    });
    const llmRes = await reqJson(
      handle.app,
      `/api/v1/spaces/${admin2.space.slug}/command`,
      {
        method: 'POST',
        cookie: admin2.cookie,
        body: { text: '记一个 P1 高优的性能压测任务，然后查一下所有高优任务' },
      },
    );
    expect(llmRes.status).toBe(200);
    const llmData = (await llmRes.json()) as {
      executed_actions: Array<{ item?: { priority: string } }>;
      query_result?: Array<{ priority: string; title: string }>;
    };
    expect(capturedSystemPrompt).toContain('"urgent"|"high"|"normal"|"low"');
    expect(capturedSystemPrompt).toContain('P1');
    expect(llmData.executed_actions[0]?.item?.priority).toBe('high');
    expect(llmData.query_result).toHaveLength(1);
    expect(llmData.query_result?.[0]?.priority).toBe('high');
  });

  test('旧库升级优先级和只读活动历史，保留任务、附件与投递关联', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cuedo-priority-migration-'));
    const dbPath = join(dir, 'legacy.db');
    try {
      // 1. 构造旧版 3 档 CHECK 约束数据库与历史任务、审计事件、附件
      const legacy = new Database(dbPath, { create: true });
      legacy.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE actors (
          id TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
          description TEXT, owner_id TEXT, password_hash TEXT, created_at TEXT NOT NULL
        );
        CREATE TABLE spaces (
          id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
          description TEXT, next_seq INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        );
        CREATE TABLE items (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          seq INTEGER NOT NULL,
          title TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'cue', 'done', 'canceled')),
          priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('urgent', 'normal', 'low')),
          tags TEXT NOT NULL DEFAULT '[]',
          creator_id TEXT NOT NULL REFERENCES actors(id),
          assignee_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
          cue_to_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
          parent_seq INTEGER,
          snapshot TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          due_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT
        );
        CREATE TABLE events (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
          item_seq INTEGER NOT NULL,
          item_version INTEGER NOT NULL,
          actor_id TEXT NOT NULL REFERENCES actors(id),
          source TEXT NOT NULL CHECK (source IN ('web_chat', 'ui', 'mcp', 'cli', 'git_sync', 'api')),
          type TEXT NOT NULL CHECK (type IN (
            'item.created', 'item.updated', 'item.status_changed',
            'item.cued', 'item.assigned', 'item.reverted', 'external.synced'
          )),
          raw_input TEXT,
          diff TEXT NOT NULL,
          prev_state TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE webhooks (
          id TEXT PRIMARY KEY, space_id TEXT REFERENCES spaces(id), events TEXT, enabled INTEGER
        );
        CREATE TABLE webhook_deliveries (
          id TEXT PRIMARY KEY, webhook_id TEXT REFERENCES webhooks(id),
          event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
          status TEXT, next_retry_at TEXT, created_at TEXT, error_message TEXT
        );
        CREATE TABLE attachments (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          item_id TEXT REFERENCES items(id) ON DELETE SET NULL,
          uploader_id TEXT NOT NULL REFERENCES actors(id),
          filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          storage_driver TEXT NOT NULL CHECK (storage_driver IN ('local', 's3')),
          storage_key TEXT NOT NULL,
          caption TEXT,
          created_at TEXT NOT NULL
        );
      `);

      const now = '2026-12-01T00:00:00.000Z';
      const emptySnap = JSON.stringify({
        body: '',
        notes: [],
        progress: null,
        links: [],
        attachment_ids: [],
      });
      legacy.exec(`
        INSERT INTO actors (id, handle, name, kind, created_at) VALUES ('act_1', 'zed', 'Zed', 'human', '${now}');
        INSERT INTO spaces (id, slug, name, next_seq, created_at, updated_at) VALUES ('spc_1', 'inbox', 'Inbox', 4, '${now}', '${now}');
        INSERT INTO items (id, space_id, seq, title, status, priority, creator_id, snapshot, created_at, updated_at)
        VALUES
          ('itm_1', 'spc_1', 1, '历史紧急任务', 'todo', 'urgent', 'act_1', '${emptySnap}', '${now}', '${now}'),
          ('itm_2', 'spc_1', 2, '历史普通任务', 'doing', 'normal', 'act_1', '${emptySnap}', '${now}', '${now}'),
          ('itm_3', 'spc_1', 3, '历史低优任务', 'done', 'low', 'act_1', '${emptySnap}', '${now}', '${now}');
        INSERT INTO events (id, space_id, item_id, item_seq, item_version, actor_id, source, type, diff, created_at)
        VALUES ('ev_1', 'spc_1', 'itm_1', 1, 1, 'act_1', 'api', 'item.created', '{}', '${now}');
        UPDATE items SET version = 2 WHERE id = 'itm_1';
        INSERT INTO events (id, space_id, item_id, item_seq, item_version, actor_id, source, type, diff, prev_state, created_at)
        VALUES ('ev_2', 'spc_1', 'itm_1', 1, 2, 'act_1', 'ui', 'item.reverted',
                '{"status":{"from":"doing","to":"todo"}}', '{"status":"doing"}', '${now}');
        INSERT INTO webhooks VALUES
          ('h1', 'spc_1', '["item.created","item.reverted"]', 1),
          ('h2', 'spc_1', '["item.reverted"]', 1);
        INSERT INTO webhook_deliveries VALUES
          ('d1', 'h1', 'ev_1', 'pending', '${now}', '${now}', NULL),
          ('d2', 'h1', 'ev_2', 'pending', '${now}', '${now}', NULL);
        INSERT INTO attachments (id, space_id, item_id, uploader_id, filename, mime_type, size_bytes, storage_driver, storage_key, created_at)
        VALUES ('att_1', 'spc_1', 'itm_1', 'act_1', 'shot.png', 'image/png', 128, 'local', 'k1', '${now}');
      `);

      // 验证迁移前旧库确实会拒绝 priority='high'
      expect(() =>
        legacy.exec(
          `INSERT INTO items (id, space_id, seq, title, status, priority, creator_id, snapshot, created_at, updated_at)
           VALUES ('itm_fail', 'spc_1', 99, '旧库不支持 high', 'todo', 'high', 'act_1', '${emptySnap}', '${now}', '${now}')`,
        ),
      ).toThrow();
      legacy.close();

      // 2. 通过 createDatabase 打开旧库，自动执行无损迁移
      const migrated = createDatabase(dbPath);
      try {
        const legacyItems = migrated.sqlite
          .prepare('SELECT id, priority FROM items ORDER BY seq ASC')
          .all() as Array<{ id: string; priority: string }>;
        expect(legacyItems).toEqual([
          { id: 'itm_1', priority: 'urgent' },
          { id: 'itm_2', priority: 'normal' },
          { id: 'itm_3', priority: 'low' },
        ]);

        const { sqlite } = migrated;
        expect(sqlite.prepare("SELECT 1 FROM pragma_table_info('events') WHERE name='prev_state'").all()).toEqual([]);
        expect(sqlite.prepare('SELECT id, type, diff FROM events ORDER BY item_version').all()).toEqual([
          { id: 'ev_1', type: 'item.created', diff: '{}' },
          { id: 'ev_2', type: 'item.updated', diff: '{"status":{"from":"doing","to":"todo"}}' },
        ]);
        expect(sqlite.prepare('SELECT events, enabled FROM webhooks ORDER BY id').all()).toEqual([
          { events: '["item.created"]', enabled: 1 },
          { events: '["item.updated"]', enabled: 0 },
        ]);
        expect(sqlite.prepare('SELECT event_id, status FROM webhook_deliveries ORDER BY id').all()).toEqual([
          { event_id: 'ev_1', status: 'pending' },
          { event_id: 'ev_2', status: 'failed' },
        ]);
        expect(sqlite.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
        expect(
          (migrated.sqlite.prepare('SELECT item_id FROM attachments WHERE id = ?').all('att_1') as Array<{ item_id: string }>)[0]?.item_id,
        ).toBe('itm_1');
        expect(migrated.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

        // 迁移后可正常写入与更新 priority='high'，且非法值仍被 CHECK 约束拒绝
        migrated.sqlite.exec(
          `INSERT INTO items (id, space_id, seq, title, status, priority, creator_id, snapshot, created_at, updated_at)
           VALUES ('itm_4', 'spc_1', 4, '新 P1 高优任务', 'todo', 'high', 'act_1', '${emptySnap}', '${now}', '${now}')`,
        );
        expect(() =>
          migrated.sqlite.exec(
            `UPDATE items SET priority = 'critical' WHERE id = 'itm_4'`,
          ),
        ).toThrow();
      } finally {
        migrated.sqlite.close();
      }

      // 3. 再次打开确认迁移幂等且数据完好
      const reopened = createDatabase(dbPath);
      try {
        const count = (
          reopened.sqlite.prepare('SELECT COUNT(*) AS c FROM items').all() as Array<{
            c: number;
          }>
        )[0]?.c;
        expect(count).toBe(4);
        expect(reopened.sqlite.prepare("SELECT version FROM items WHERE id='itm_1'").get()).toEqual({ version: 2 });
        expect(reopened.sqlite.prepare("SELECT count(*) AS n FROM events").get()).toEqual({ n: 2 });
      } finally {
        reopened.sqlite.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
