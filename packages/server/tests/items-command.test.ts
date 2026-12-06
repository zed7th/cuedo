import { afterEach, describe, expect, test } from 'bun:test';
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

describe('任务 CRUD、CAS 409、Cue 聚合、Undo 与无状态决策路由', () => {
  test('Item 乐观锁 CAS 409 Diff、Cue 状态机、全局 Cue 聚合与完整一键 Undo', async () => {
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

    // 5. 一键撤销最近一次 cue 变更（从 v3 还原回 v2 的 doing 状态并追加 item.reverted）
    const undoRes = await reqJson(app, `/api/v1/spaces/${space.slug}/undo`, {
      method: 'POST',
      cookie,
      body: { event_id: v3.event_id },
    });
    expect(undoRes.status).toBe(200);
    const undone = (await undoRes.json()) as {
      reverted_event_id: string;
      new_event_id: string;
      item: {
        version: number;
        status: string;
        cue_to_id: string | null;
        snapshot: { progress: string };
      };
    };
    expect(undone.reverted_event_id).toBe(v3.event_id);
    expect(undone.item.version).toBe(4);
    expect(undone.item.status).toBe('doing');
    expect(undone.item.cue_to_id).toBeNull();
    expect(undone.item.snapshot.progress).toBe('定位到 cookie 解析问题');

    // 审计事件流水按版本倒序包含 item.reverted
    const evRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items/1/events`,
      { cookie },
    );
    const { events } = (await evRes.json()) as {
      events: Array<{ type: string; item_version: number }>;
    };
    expect(events[0]?.type).toBe('item.reverted');
    expect(events[0]?.item_version).toBe(4);
  });

  test('无 LLM API Key 时的确定性降级 Fallback（建单、中文改状态、查询、撤销）', async () => {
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

    // 4. 撤销：还原回 todo
    const cmdUndo = await reqJson(app, `/api/v1/spaces/${space.slug}/command`, {
      method: 'POST',
      cookie,
      body: { text: '撤销' },
    });
    const undoResp = (await cmdUndo.json()) as {
      executed_actions: Array<{ item?: { status: string } }>;
    };
    expect(undoResp.executed_actions[0]?.item?.status).toBe('todo');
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
});
