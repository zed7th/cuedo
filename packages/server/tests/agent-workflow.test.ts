import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { runCli } from '../../cli/src/program.ts';
import { createTestServer, reqJson, setupAdmin, type TestServerHandle } from './helpers.ts';

let server: TestServerHandle;
let cookie: string;
let token: string;
const requests: string[] = [];

beforeEach(async () => {
  server = createTestServer();
  const { app } = server;
  const admin = await setupAdmin(app);
  cookie = admin.cookie;
  const post = async <T>(path: string, body: unknown) => {
    const result = await reqJson(app, '/api/v1/' + path, { cookie, body, method: 'POST' });
    expect(result.ok).toBe(true);
    return result.json() as Promise<T>;
  };
  const { actor } = await post<{ actor: { id: string } }>('actors/agents', {
    handle: 'cc',
    name: '测试助手',
  });
  const { space } = await post<{ space: { id: string } }>('spaces', {
    name: '独立空间',
    slug: 'private',
  });
  for (const id of [admin.space.id, space.id]) {
    await post('spaces/' + id + '/members', { actor_id: actor.id, role: 'member' });
  }
  token = (
    await post<{ plain_token: string }>('tokens', {
      actor_id: actor.id,
      name: '仅收件箱',
      allowed_space_ids: [admin.space.id],
    })
  ).plain_token;
  requests.length = 0;
});

afterEach(() => server.cleanup());

async function create(fields: Record<string, unknown>) {
  const response = await reqJson(server.app, '/api/v1/spaces/inbox/items', {
    cookie,
    method: 'POST',
    body: { title: '测试任务', ...fields },
  });
  expect(response.status).toBe(201);
}

/** 使用实际 CLI 和内存 Hono 应用，避免 mock 丢失鉴权或版本检查。 */
async function execute(args: string[]) {
  let stdout = '',
    stderr = '';
  const code = await runCli(['bun', 'cuedo', ...args], {
    env: {
      CUEDO_URL: 'http://localhost',
      CUEDO_TOKEN: token,
      CUEDO_SPACE: 'inbox',
      CUEDO_CONFIG_PATH: join(server.dataDir, 'config.json'),
    },
    fetchImpl: (async (input: string, init: RequestInit) => {
      requests.push(init.method + ' ' + new URL(input).pathname);
      return server.app.request(input, init);
    }) as typeof fetch,
    stdout: (s) => {
      stdout += s;
    },
    stderr: (s) => {
      stderr += s;
    },
  });
  expect(code === 0 ? stderr : stdout).toBe('');
  return code === 0 ? stdout : stderr;
}

async function cli(...args: string[]) {
  return JSON.parse(await execute([...args, '--json']));
}

describe('Agent 在不同会话间接续任务', () => {
  test('个人上下文只读、分组互斥、分页稳定，排除他人和未指派任务', async () => {
    await create({ assignee_handle: 'cc', priority: 'urgent', body: '不要带入摘要' });
    await create({ assignee_handle: 'cc', priority: 'low' });
    await create({ assignee_handle: 'cc', status: 'doing', progress: '一行\n' + '测'.repeat(300) });
    await create({ assignee_handle: 'cc', status: 'cue', cue_to_handle: 'cc' });
    await create({ assignee_handle: 'cc', status: 'cue' });
    await create({ assignee_handle: 'zed' });
    await create({});
    expect((await cli('me')).spaces).toEqual(['inbox']);
    const ctx = await cli('context', '--limit', '1');
    expect(ctx.actor.handle).toBe('cc');
    expect(ctx.doing.items[0].progress).toHaveLength(160);
    expect(ctx.todo.total).toBe(2);
    expect(ctx.todo.items[0].ref).toBe('inbox:1@1');
    expect(ctx.todo.items[0].snapshot).toBeUndefined();
    expect(ctx.cue.items[0].seq).toBe(4);
    expect(ctx.waiting.items[0].seq).toBe(5);
    expect((await cli('todo', '--offset', '1')).todo.items[0].seq).toBe(2);
    expect((await cli('current')).doing.total).toBe(1);
    expect((await cli('next')).ref).toBe('inbox:3@1');
    expect((await cli('context', '-s', 'private')).error.code).toBe('FORBIDDEN_SPACE');
    expect(requests.every((r) => r.startsWith('GET '))).toBe(true);
  });

  test('人类可读输出保留可复制引用，读取旧引用返回最新版本', async () => {
    await create({ assignee_handle: 'cc', title: '确认登录流程' });
    const output = await execute(['context']);
    expect(output).toContain('inbox  @cc');
    expect(output).toContain('inbox:1@1  P2  确认登录流程');
    expect(await execute(['start', 'inbox:1@1'])).toContain('inbox:1@2');
    expect((await cli('get', 'inbox:1@1')).ref).toBe('inbox:1@2');
    expect(await execute(['cue', 'inbox:1@2', '请求验收'])).toContain('@zed');
  });

  test('认领、回报、验收连续传递版本，过期版本返回差异且不自动重试', async () => {
    await create({ assignee_handle: 'cc', body: '目标' });
    const next = await cli('next');
    expect(next.ref).toBe('inbox:1@1');
    const detail = await cli('get', next.ref);
    expect(detail.item.snapshot.body).toBe('目标');
    const start = await cli('start', detail.ref, '开始处理');
    expect(start.ref).toBe('inbox:1@2');
    expect(start.item.status).toBe('doing');
    const changed = await cli('progress', start.ref, '已补测试');
    expect(changed.ref).toBe('inbox:1@3');
    const stale = await cli('progress', start.ref, '错误覆盖');
    expect(stale.error.code).toBe('VERSION_CONFLICT');
    expect(stale.error.details.latest_item.snapshot.progress).toBe('已补测试');
    expect(requests.filter((r) => r.startsWith('PATCH'))).toHaveLength(3);
    const delivery = await cli('cue', changed.ref, '请验收', '--link', 'pr:https://example.org/42');
    expect(delivery.ref).toBe('inbox:1@4');
    expect(delivery.item.cue_to_handle).toBe('zed');
    expect((await cli('context')).waiting.total).toBe(1);
    expect((await cli('next')).item).toBeNull();
    expect((await cli('cue')).doing_items).toEqual([]);
    expect((await cli('get', '1')).item.snapshot.links[0].kind).toBe('pr');
  });

  test('版本或空间不明确时拒绝写入，保留老命令与显式版本参数', async () => {
    for (const args of [
      ['start', '1'],
      ['progress', '1@1'],
      ['progress', '1@1', 'x', '--version', '2'],
      ['start', 'private:1@2', '-s', 'inbox'],
      ['cue', '1@1'],
      ['update', '1', '--claim'],
      ['context', '--limit', '0'],
    ]) {
      expect((await cli(...args)).error.code).toBe('USAGE_ERROR');
    }
    expect(requests).toEqual([]);
    await create({});
    expect((await cli('ls', '--compact')).items[0].ref).toBe('inbox:1@1');
    expect((await cli('start', '1', '--version', '1')).item.assignee_handle).toBe('cc');
    expect((await cli('update', '1', '--version', '2', '--progress', '兼容')).ref).toBe(
      'inbox:1@3',
    );
    expect((await cli('cue-task', '1@3', '--progress', '验收')).item.status).toBe('cue');
  });

  test('即使读到最新版本也不能抢占他人、重复认领或重开已完成的任务', async () => {
    await create({ assignee_handle: 'zed' });
    await create({ status: 'doing', assignee_handle: 'cc' });
    await create({ status: 'done' });
    for (const ref of ['1@1', '2@1', '3@1']) {
      expect((await cli('start', ref)).error.code).toBe('CONFLICT');
      expect((await cli('get', ref)).item.version).toBe(1);
    }
    const res = await reqJson(server.app, '/api/v1/spaces/inbox/items/1', {
      method: 'PATCH',
      token,
      body: { claim: true },
    });
    expect(res.status).toBe(400);
    await create({});
    for (const fields of [{ assignee_handle: 'cc' }, { status: 'done' }]) {
      const bad = await reqJson(server.app, '/api/v1/spaces/inbox/items/4', {
        token,
        method: 'PATCH',
        body: { claim: true, expected_version: 1, ...fields },
      });
      expect(bad.status).toBe(400);
    }
    expect((await cli('get', '4')).item.version).toBe(1);
  });

  test('自建子任务需明确验收人，避免默认发回给 Agent', async () => {
    await create({});
    const child = await cli('add', '子任务', '--parent', '1', '--assignee', 'me');
    expect(child.ref).toBe('inbox:2@1');
    const started = await cli('start', child.ref);
    expect((await cli('cue', started.ref, '待复核')).error.code).toBe('USAGE_ERROR');
    expect((await cli('cue', started.ref, '待复核', '--to', '@zed')).item.cue_to_handle).toBe(
      'zed',
    );
  });
});
