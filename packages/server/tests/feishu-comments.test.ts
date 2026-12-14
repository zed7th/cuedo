import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { extractMentions } from '@cuedo/shared/markdown';
import {
  CreateCommentResponseSchema,
  ListCommentsResponseSchema,
  MyConnectionsSchema,
  type AuthorizationResponse,
  type SseEvent,
} from '@cuedo/shared';
import { feishuDeliveries, identities, spaceMembers } from '../src/db/schema.ts';
import {
  createTestServer,
  extractSessionCookie,
  reqJson,
  setupAdmin,
  type TestServerHandle,
} from './helpers.ts';

let server: TestServerHandle;
afterEach(() => server?.cleanup());
const api = '/api/v1';
const list = api + '/spaces/inbox/items';
const origin = 'https://tasks.example.test';
const env = {
  CUEDO_FEISHU_APP_ID: 'cli_demo',
  CUEDO_FEISHU_APP_SECRET: 'local-test-only',
  CUEDO_PUBLIC_URL: origin,
  CUEDO_FEISHU_TENANT_KEY: 'tenant',
};
const root = 'https://open.feishu.cn/open-apis/';

async function setup(dbPath = ':memory:', useSettings = false) {
  const sent: { uuid: string; receive_id: string; msg_type: string; content: string }[] = [];
  let tokens = 0,
    challenge = '',
    tenant = 'tenant',
    openId = 'ou_recipient';
  const failures: number[] = [];
  const fetchFn = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}'));
    const headers = new Headers(init?.headers);
    if (url === root + 'authen/v2/oauth/token') {
      expect(body).toMatchObject({
        grant_type: 'authorization_code',
        code: 'grant',
        client_id: env.CUEDO_FEISHU_APP_ID,
        client_secret: env.CUEDO_FEISHU_APP_SECRET,
        redirect_uri: origin + '/api/v1/auth/feishu/callback',
      });
      expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(challenge);
      return Response.json({
        code: 0,
        access_token: 'individual',
        token_type: 'Bearer',
        expires_in: 7200,
      });
    }
    if (url === root + 'authen/v1/user_info') {
      expect(headers.get('authorization')).toBe('Bearer individual');
      return Response.json({ code: 0, data: { open_id: openId, name: '小林', tenant_key: tenant } });
    }
    if (url === root + 'auth/v3/tenant_access_token/internal') {
      expect(body).toEqual({
        app_id: env.CUEDO_FEISHU_APP_ID,
        app_secret: env.CUEDO_FEISHU_APP_SECRET,
      });
      tokens++;
      return Response.json({ code: 0, expire: 7200, tenant_access_token: 'app-token' + tokens });
    }
    if (url === root + 'im/v1/messages?receive_id_type=open_id') {
      expect(headers.get('authorization')).toBe('Bearer app-token' + tokens);
      sent.push(body);
      const failure = failures.shift();
      if (failure === 429) return new Response(null, { status: 429 });
      return Response.json(
        failure
          ? { code: failure, msg: '敏感供应商响应' }
          : { code: 0, data: { message_id: 'message' } },
      );
    }
    throw Error('意外出站请求');
  };
  server = createTestServer({ dbPath, env: useSettings ? {} : env, fetchFn: fetchFn as typeof fetch });
  const { app, ctx } = server;
  const admin = await setupAdmin(app);
  const post = (path: string, body: unknown, cookie = admin.cookie) =>
    reqJson(app, path, { method: 'POST', cookie, body });
  const invite = await post(api + '/spaces/inbox/invites', {});
  const { token } = ((await invite.json()) as { invite: { token: string } }).invite;
  const joined = await post(
    api + '/invites/' + token + '/accept',
    { handle: 'lin', name: '小林', password: 'password-test' },
    '',
  );
  const cookie = extractSessionCookie(joined);
  const { actor } = (await joined.json()) as { actor: { id: string } };
  async function link(session = cookie) {
    const start = await post(api + '/auth/start', { provider: 'feishu', intent: 'link' }, session);
    const auth = new URL(((await start.json()) as AuthorizationResponse).url);
    expect(auth.origin + auth.pathname).toBe(
      'https://accounts.feishu.cn/open-apis/authen/v1/authorize',
    );
    expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
    expect(auth.searchParams.get('client_id')).toBe(env.CUEDO_FEISHU_APP_ID);
    expect(auth.searchParams.get('scope')).toBe('contact:user.base:readonly');
    challenge = auth.searchParams.get('code_challenge')!;
    const callback = await reqJson(
      app,
      api + '/auth/feishu/callback?state=' + auth.searchParams.get('state') + '&code=grant',
      { cookie: session + '; ' + extractSessionCookie(start) },
    );
    return callback.headers.get('location');
  }
  const status = async () =>
    MyConnectionsSchema.parse(await (await reqJson(app, api + '/me/connections', { cookie })).json());
  const retry = async () => {
    ctx.db
      .update(feishuDeliveries)
      .set({ nextAt: new Date(0).toISOString() })
      .run();
    await ctx.feishu.drain();
  };
  return {
    admin,
    actor,
    app,
    ctx,
    link,
    sent,
    cookie,
    post,
    failures,
    retry,
    status,
    tokens: () => tokens,
    tenant: (t: string) => (tenant = t),
    as: (id: string) => (openId = id),
  };
}

test('Markdown 提及保留中文语境、列表和表格，忽略链接、代码、转义、邮箱与重复', () => {
  expect(
    extractMentions('请@Lin 看一下，**@dev-2** @lin\n\n- [ ] @pm_3\n\n|人|\n|---|\n|@user4|'),
  ).toEqual(['lin', 'dev-2', 'pm_3', 'user4']);
  expect(
    extractMentions(
      'a@lin.com `@lin` [@lin](https://site.test/@lin) https://site.test/@lin \\@lin\n\n~~~js\n@lin\n~~~',
    ),
  ).toEqual([]);
});

test('飞书本人授权绑定、租户与唯一性校验、私聊自测和解绑', async () => {
  const t = await setup();
  t.tenant('other');
  expect(await t.link()).toContain('invalid');
  t.tenant('tenant');
  expect(await t.link()).toBe('/cue?connection=feishu_linked');
  expect(await t.link(t.admin.cookie)).toContain('taken');
  const status = await t.status();
  expect(status.feishu.linked).toBe(true);
  expect(JSON.stringify(status)).not.toContain('ou_recipient');
  expect((await t.post(api + '/me/feishu/test', {}, t.cookie)).status).toBe(200);
  expect(t.sent[0]?.receive_id).toBe('ou_recipient');
  await t.post(list, { title: '@lin 看一下' });
  expect(t.ctx.db.select().from(feishuDeliveries).all()).toHaveLength(1);
  expect(
    (await t.post(api + '/me/connections/disconnect', { provider: 'feishu' }, t.cookie)).status,
  ).toBe(200);
  expect(t.ctx.db.select().from(feishuDeliveries).all()).toHaveLength(0);
  expect(t.ctx.db.select().from(identities).all()).toHaveLength(0);
});

test('新建、正文、进展、要点和 Cue 使用应用凭据定向提醒，不重复发送或通知自己', async () => {
  const t = await setup();
  await t.link();
  await t.post(list, {
    title: '排查回归',
    body: '@lin @Lin @none 仅内部可见',
    notes: ['@lin'],
    status: 'cue',
    cue_to_id: t.actor.id,
  });
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(1);
  expect(t.sent[0]).toMatchObject({ receive_id: 'ou_recipient', msg_type: 'text' });
  const text = JSON.parse(t.sent[0]!.content).text;
  expect(text).toContain('Zed 在「Inbox」提到了你');
  expect(text).toContain(origin + '/spaces/inbox?item=1');
  expect(text).not.toContain('仅内部可见');
  const patch = async (body: object) => {
    const res = await reqJson(t.app, list + '/1', { method: 'PATCH', cookie: t.admin.cookie, body });
    expect(res.status).toBe(200);
    await t.ctx.feishu.drain();
  };
  await patch({ body: '仍然是 @lin，补充说明', status: 'doing' });
  expect(t.sent).toHaveLength(1);
  await patch({ progress: '请 @lin 看进度' });
  await patch({ add_notes: ['@lin 更新要点'] });
  await patch({ body: '不再提及' });
  await patch({ body: '重新 @lin' });
  await patch({ status: 'cue', cue_to_id: t.actor.id });
  await t.post(list, { title: '@lin 自己的任务' }, t.cookie);
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(5);
  expect(t.sent.at(-1)?.content).toContain('验收或决策');
  expect(t.tokens()).toBe(1);
  expect((await t.status()).feishu.last_delivery?.status).toBe('sent');
  expect(
    (
      await reqJson(t.app, api + '/me/feishu', {
        method: 'PATCH',
        body: { mentions: false, cue: false, assignments: true },
        cookie: t.cookie,
      })
    ).status,
  ).toBe(200);
  await patch({ title: '新标题 @lin' });
  expect(t.sent).toHaveLength(5);
  await patch({ assignee_id: t.actor.id });
  expect(t.sent.at(-1)?.content).toContain('指派给你');
});

test('限流和失效凭据延迟重试并复用 uuid，永久错误脱敏，成员移除后停止投递', async () => {
  const t = await setup();
  await t.link();
  t.failures.push(429, 99991663);
  await t.post(list, { title: '请求 @lin' });
  await Promise.all([t.ctx.feishu.drain(), t.ctx.feishu.drain()]);
  expect(t.sent).toHaveLength(1);
  expect((await t.status()).feishu.last_delivery?.status).toBe('pending');
  await t.retry();
  await t.retry();
  expect(new Set(t.sent.map((m) => m.uuid)).size).toBe(1);
  expect(t.tokens()).toBe(2);
  expect(t.sent).toHaveLength(3);
  t.failures.push(230013);
  await t.post(list, { title: '请求二 @lin' });
  await t.ctx.feishu.drain();
  const last = t.ctx.db
    .select()
    .from(feishuDeliveries)
    .where(eq(feishuDeliveries.status, 'failed'))
    .get();
  expect(last?.error).toBe('飞书错误码 230013');
  await t.post(list, { title: '请求三 @lin' });
  t.ctx.db
    .delete(spaceMembers)
    .where(and(eq(spaceMembers.actorId, t.actor.id), eq(spaceMembers.spaceId, t.admin.space.id)))
    .run();
  await t.retry();
  await t.post(list, { title: '请求四 @lin' });
  await t.retry();
  expect(t.sent).toHaveLength(4);
});

test('评论独立于任务版本，按空间鉴权，仅作者能删除，待发提醒和 SSE 一致', async () => {
  const t = await setup();
  await t.link();
  await t.post(list, { title: '需要确认' });
  const path = list + '/1/comments';
  const changes: SseEvent[] = [];
  const unsub = t.ctx.eventBus.subscribe(({ payload }) => changes.push(payload));
  expect((await t.post(path, { body: '  ' })).status).toBe(400);
  const response = await t.post(path, { body: '**请确认** @lin' });
  const { comment } = CreateCommentResponseSchema.parse(await response.json());
  expect(comment.actor.id).toBe(t.admin.actor.id);
  expect(changes[0]).toMatchObject({
    event: 'item.comment_changed',
    data: { space_id: t.admin.space.id, item_seq: 1 },
  });
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(1);
  expect(
    ListCommentsResponseSchema.parse(await (await reqJson(t.app, path, { cookie: t.cookie })).json())
      .comments,
  ).toHaveLength(1);
  expect(
    (await reqJson(t.app, path + '/' + comment.id, { method: 'DELETE', cookie: t.cookie })).status,
  ).toBe(404);
  expect(
    (await reqJson(t.app, path + '/' + comment.id, { method: 'DELETE', cookie: t.admin.cookie }))
      .status,
  ).toBe(200);
  const second = CreateCommentResponseSchema.parse(
    await (await t.post(path, { body: '撤回 @lin' })).json(),
  );
  await reqJson(t.app, path + '/' + second.comment.id, { method: 'DELETE', cookie: t.admin.cookie });
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(1);
  expect(t.ctx.itemService.getItemBySeq(t.admin.space.id, 1).version).toBe(1);
  t.ctx.db.delete(spaceMembers).where(eq(spaceMembers.actorId, t.actor.id)).run();
  expect((await reqJson(t.app, path, { cookie: t.cookie })).status).toBe(403);
  expect((await t.post(path, { body: '无权写入' }, t.cookie)).status).toBe(403);
  unsub();
});

test('我的待办仅包括当前账号负责的任务，开始处理后移入进行中', async () => {
  const t = await setup();
  await t.post(list, { title: '团队未分配任务' });
  await t.post(list, { title: '分派任务', assignee_id: t.actor.id });
  await t.post(list, { title: '尽快复核', assignee_id: t.actor.id, priority: 'high' });
  const mine = async (cookie: string) => (await reqJson(t.app, api + '/me/cue', { cookie })).json();
  expect(await mine(t.admin.cookie)).toMatchObject({ todo_items: [], doing_items: [] });
  expect(await mine(t.cookie)).toMatchObject({ todo_items: [{ seq: 3 }, { seq: 2 }] });
  expect(
    (
      await reqJson(t.app, list + '/3', {
        cookie: t.cookie,
        method: 'PATCH',
        body: { status: 'doing', expected_version: 1 },
      })
    ).status,
  ).toBe(200);
  expect(await mine(t.cookie)).toMatchObject({ todo_items: [{ seq: 2 }], doing_items: [{ seq: 3 }] });
  expect(t.ctx.itemService.getGlobalCue(t.actor.id, [])).toEqual({
    todo_items: [],
    doing_items: [],
    cue_items: [],
  });
});

test('重启后保留绑定、评论和待发提醒，已送达的提醒不会重发', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'cuedo-feishu-'));
  try {
    const dbPath = join(folder, 'test.db');
    const t = await setup(dbPath);
    await t.link();
    await t.post(list, { title: '服务重启后的提醒' });
    await t.post(list + '/1/comments', { body: '@lin 请验收' });
    const resume = () => {
      server.cleanup();
      server = createTestServer({ env, dbPath, fetchFn: t.ctx.fetchFn });
    };
    resume();
    const comments = await reqJson(server.app, list + '/1/comments', { cookie: t.cookie });
    expect(ListCommentsResponseSchema.parse(await comments.json()).comments[0]?.body).toBe(
      '@lin 请验收',
    );
    await server.ctx.feishu.drain();
    expect(t.sent).toHaveLength(1);
    resume();
    await server.ctx.feishu.drain();
    expect(t.sent).toHaveLength(1);
    expect(server.ctx.db.select().from(feishuDeliveries).get()?.status).toBe('sent');
  } finally {
    server?.ctx.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('后台配置的飞书可立即绑定、收件、停用，切换企业后旧绑定失效', async () => {
  const t = await setup(':memory:', true);
  const save = (feishu: object) =>
    reqJson(t.app, api + '/settings', {
      method: 'PATCH',
      cookie: t.admin.cookie,
      body: { instance: { public_url: origin }, feishu },
    });
  const res = await save({
    enabled: true,
    app_id: env.CUEDO_FEISHU_APP_ID,
    app_secret: env.CUEDO_FEISHU_APP_SECRET,
  });
  expect(res.status).toBe(200);
  expect(await t.link()).toContain('feishu_linked');
  await t.post(list, { title: '请 @lin 确认' });
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(1);
  expect(t.sent[0]!.content).toContain(origin + '/spaces/inbox?item=1');
  expect((await save({ enabled: false })).status).toBe(200);
  expect((await t.post(api + '/me/feishu/test', {}, t.cookie)).status).toBe(400);
  await t.post(list, { title: '停用期间 @lin' });
  expect((await save({ enabled: true, tenant_key: 'other' })).status).toBe(200);
  expect((await t.status()).feishu.issue).toContain('解除原绑定');
  await t.post(list, { title: '更换企业 @lin' });
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(1);
  expect((await save({ tenant_key: 'tenant' })).status).toBe(200);
  await t.post(list, { title: '重新启用 @lin' });
  await t.ctx.feishu.drain();
  expect(t.sent).toHaveLength(2);
  expect(t.tokens()).toBe(2);
});
