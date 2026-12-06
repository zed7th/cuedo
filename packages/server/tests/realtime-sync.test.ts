import { afterEach, describe, expect, test } from 'bun:test';
import { WEBHOOK_HEADERS } from '@cuedo/shared';
import { hmacSha256Hex } from '../src/crypto.ts';
import { signWebhookPayload } from '../src/services/webhook-service.ts';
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

describe('SSE 实时流、Outgoing Webhook 签名重试与 Git Issue 双向同步防回环', () => {
  test('SSE 实时事件流：接收 connected 首帧、推送有权空间事件、屏蔽未订阅空间', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, space: spaceA } = await setupAdmin(app);

    const spaceB = (
      (await (
        await reqJson(app, '/api/v1/spaces', {
          method: 'POST',
          cookie,
          body: { name: 'Other Space', slug: 'other' },
        })
      ).json()) as { space: { id: string; slug: string } }
    ).space;

    const abortController = new AbortController();
    const sseRes = await app.request(
      `/api/v1/stream?space_id=${spaceA.slug}`,
      {
        headers: { Cookie: cookie },
        signal: abortController.signal,
      },
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // 1. 读首帧 connected
    const first = await reader.read();
    const firstText = decoder.decode(first.value);
    expect(firstText).toContain('event: connected');
    expect(firstText).toContain(spaceA.id);

    // 2. 在未订阅的 Space B 建单（不应推送到此流），再在 Space A 建单（应实时推送）
    await reqJson(app, `/api/v1/spaces/${spaceB.slug}/items`, {
      method: 'POST',
      cookie,
      body: { title: 'Space B 静默任务' },
    });
    await reqJson(app, `/api/v1/spaces/${spaceA.slug}/items`, {
      method: 'POST',
      cookie,
      body: { title: 'Space A 实时广播任务' },
    });

    const second = await reader.read();
    const secondText = decoder.decode(second.value);
    expect(secondText).toContain('event: item.created');
    expect(secondText).toContain('Space A 实时广播任务');
    expect(secondText).not.toContain('Space B 静默任务');

    abortController.abort();
    await reader.cancel().catch(() => {});
  });

  test('Outgoing Webhook：HMAC-SHA256 验签、手动 test、deliveries 日志与失败指数退避', async () => {
    const receivedRequests: Array<{
      headers: Headers;
      rawBody: string;
    }> = [];
    let shouldFail = false;

    const mockFetch: typeof fetch = (async (_input, init) => {
      const headers = new Headers(init?.headers);
      const rawBody = String(init?.body ?? '');
      receivedRequests.push({ headers, rawBody });
      if (shouldFail) {
        return new Response('downstream unavailable', { status: 503 });
      }
      return new Response('ok', { status: 200 });
    }) as typeof fetch;

    handle = createTestServer({ fetchFn: mockFetch });
    const { app, ctx } = handle;
    const { cookie, space } = await setupAdmin(app);

    // 创建 Outgoing Webhook
    const createHookRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/webhooks`,
      {
        method: 'POST',
        cookie,
        body: {
          name: 'Bot Notifier',
          url: 'https://bot.example.com/hook',
          events: ['item.created', 'item.cued'],
        },
      },
    );
    expect(createHookRes.status).toBe(201);
    const { webhook } = (await createHookRes.json()) as {
      webhook: { id: string; secret: string };
    };
    expect(webhook.secret.length).toBeGreaterThanOrEqual(16);

    // 1. 手动测试投递并校验 HMAC-SHA256 签名
    const testRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/webhooks/${webhook.id}/test`,
      { method: 'POST', cookie },
    );
    expect(testRes.status).toBe(200);
    expect(((await testRes.json()) as { ok: boolean }).ok).toBe(true);
    expect(receivedRequests).toHaveLength(1);

    const req0 = receivedRequests[0]!;
    const ts0 = req0.headers.get(WEBHOOK_HEADERS.TIMESTAMP)!;
    const sig0 = req0.headers.get(WEBHOOK_HEADERS.SIGNATURE)!;
    expect(req0.headers.get(WEBHOOK_HEADERS.EVENT)).toBe('webhook.test');
    expect(sig0).toBe(signWebhookPayload(webhook.secret, ts0, req0.rawBody));

    // 2. 创建任务触发真实 item.created 入队与异步投递
    await reqJson(app, `/api/v1/spaces/${space.slug}/items`, {
      method: 'POST',
      cookie,
      body: { title: '触发 Webhook 的任务' },
    });
    await ctx.webhookService.processPendingDeliveries();

    const delivRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/webhooks/${webhook.id}/deliveries`,
      { cookie },
    );
    const { deliveries } = (await delivRes.json()) as {
      deliveries: Array<{ status: string; attempt: number; response_status: number }>;
    };
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]?.status).toBe('success');
    expect(deliveries[0]?.attempt).toBe(1);
    expect(deliveries[0]?.response_status).toBe(200);

    // 3. 模拟下游 503 故障，验证进入指数退避重试（pending + next_retry_at）
    shouldFail = true;
    await reqJson(app, `/api/v1/spaces/${space.slug}/items/1/cue`, {
      method: 'POST',
      cookie,
      body: { progress: '需要人工确认' },
    });
    // 等待微任务投递完成
    await new Promise((r) => setTimeout(r, 30));
    await ctx.webhookService.processPendingDeliveries();

    const delivAfterFail = (await (
      await reqJson(
        app,
        `/api/v1/spaces/${space.slug}/webhooks/${webhook.id}/deliveries`,
        { cookie },
      )
    ).json()) as {
      deliveries: Array<{
        status: string;
        attempt: number;
        next_retry_at: string | null;
        response_status: number | null;
      }>;
    };
    const latest = delivAfterFail.deliveries[0]!;
    expect(latest.status).toBe('pending');
    expect(latest.attempt).toBe(1);
    expect(latest.response_status).toBe(503);
    expect(latest.next_retry_at).not.toBeNull();
  });

  test('Git Issue 双向同步：推送新建 Issue、GitHub/GitLab/Gitea 验签与哈希防回环', async () => {
    const outboundCalls: Array<{ method: string; url: string; body: unknown }> = [];
    const mockFetch: typeof fetch = (async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      outboundCalls.push({ method, url, body });

      if (method === 'POST' && url.endsWith('/repos/acme/cuedo/issues')) {
        return new Response(
          JSON.stringify({
            number: 88,
            html_url: 'https://github.com/acme/cuedo/issues/88',
            title: (body as { title?: string })?.title ?? 'Issue',
            body: (body as { body?: string })?.body ?? '',
            state: 'open',
            labels: [],
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    handle = createTestServer({ fetchFn: mockFetch });
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);

    // 1. 新增 GitHub 仓库集成
    const intRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/git-integrations`,
      {
        method: 'POST',
        cookie,
        body: {
          provider: 'github',
          repo: 'acme/cuedo',
          access_token: 'ghp_secret_token',
          cue_label: 'cue',
          sync_direction: 'bidirectional',
        },
      },
    );
    expect(intRes.status).toBe(201);
    const { integration } = (await intRes.json()) as {
      integration: {
        id: string;
        webhook_secret: string;
        webhook_url: string;
        access_token?: string;
      };
    };
    expect(integration.access_token).toBeUndefined();
    expect(integration.webhook_secret.length).toBeGreaterThan(10);

    // 2. 创建本地任务并一键推送新建远程 GitHub Issue
    await reqJson(app, `/api/v1/spaces/${space.slug}/items`, {
      method: 'POST',
      cookie,
      body: { title: '双向同步测试任务', body: '初始正文' },
    });

    const linkRes = await reqJson(
      app,
      `/api/v1/spaces/${space.slug}/items/1/external-links`,
      {
        method: 'POST',
        cookie,
        body: {
          integration_id: integration.id,
          create_remote: true,
        },
      },
    );
    expect(linkRes.status).toBe(201);
    const { external_link } = (await linkRes.json()) as {
      external_link: { id: string; external_id: string };
    };
    expect(external_link.external_id).toBe('88');

    // 3. 模拟 GitHub 入站 Webhook：错误签名返回 401
    const webhookPath = `/api/v1/webhooks/git/${integration.id}`;
    const ghPayload = JSON.stringify({
      action: 'labeled',
      issue: {
        number: 88,
        html_url: 'https://github.com/acme/cuedo/issues/88',
        title: '双向同步测试任务（已加 cue 标签）',
        body: '远端更新正文',
        state: 'open',
        labels: [{ name: 'cue' }],
      },
    });

    const badSigRes = await app.request(webhookPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': 'sha256=deadbeef',
      },
      body: ghPayload,
    });
    expect(badSigRes.status).toBe(401);

    // 4. 正确签名推送 -> 本地任务状态自动切为 cue、标题同步更新
    const goodSig = `sha256=${hmacSha256Hex(integration.webhook_secret, ghPayload)}`;
    const okHookRes = await app.request(webhookPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': goodSig,
      },
      body: ghPayload,
    });
    expect(okHookRes.status).toBe(200);
    const hookData = (await okHookRes.json()) as { handled: boolean; item_seq: number };
    expect(hookData.handled).toBe(true);
    expect(hookData.item_seq).toBe(1);

    const itemAfterPull = (await (
      await reqJson(app, `/api/v1/spaces/${space.slug}/items/1`, { cookie })
    ).json()) as { item: { status: string; title: string; version: number } };
    expect(itemAfterPull.item.status).toBe('cue');
    expect(itemAfterPull.item.title).toBe('双向同步测试任务（已加 cue 标签）');
    const verAfterPull = itemAfterPull.item.version;

    // 5. 防回环核心验证：重放完全相同内容的 Webhook，命中 last_synced_hash 直接跳过，版本号不变！
    const echoRes = await app.request(webhookPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': goodSig,
      },
      body: ghPayload,
    });
    expect(echoRes.status).toBe(200);
    const echoData = (await echoRes.json()) as {
      handled: boolean;
      skipped_reason: string;
    };
    expect(echoData.handled).toBe(false);
    expect(echoData.skipped_reason).toBe('echo_loop_hash_matched');

    const itemAfterEcho = (await (
      await reqJson(app, `/api/v1/spaces/${space.slug}/items/1`, { cookie })
    ).json()) as { item: { version: number } };
    expect(itemAfterEcho.item.version).toBe(verAfterPull);

    // 6. 验证 GitLab (X-Gitlab-Token) 与 Gitea (X-Gitea-Signature) 入站验签并自动建单
    const gitlabInt = (
      (await (
        await reqJson(app, `/api/v1/spaces/${space.slug}/git-integrations`, {
          method: 'POST',
          cookie,
          body: {
            provider: 'gitlab',
            repo: 'team/app',
            access_token: 'glpat_mock',
          },
        })
      ).json()) as { integration: { id: string; webhook_secret: string } }
    ).integration;

    const glBody = JSON.stringify({
      object_kind: 'issue',
      object_attributes: {
        iid: 19,
        url: 'https://gitlab.com/team/app/-/issues/19',
        title: '来自 GitLab 的 Issue',
        description: '需要排查',
        state: 'closed',
      },
      labels: [],
    });
    const glRes = await app.request(
      `/api/v1/webhooks/git/${gitlabInt.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gitlab-Token': gitlabInt.webhook_secret,
        },
        body: glBody,
      },
    );
    expect(glRes.status).toBe(200);
    const glData = (await glRes.json()) as { handled: boolean; item_seq: number };
    expect(glData.handled).toBe(true);
    const glItem = (await (
      await reqJson(
        app,
        `/api/v1/spaces/${space.slug}/items/${glData.item_seq}`,
        { cookie },
      )
    ).json()) as { item: { status: string; title: string } };
    expect(glItem.item.status).toBe('done');
    expect(glItem.item.title).toBe('来自 GitLab 的 Issue');

    const giteaInt = (
      (await (
        await reqJson(app, `/api/v1/spaces/${space.slug}/git-integrations`, {
          method: 'POST',
          cookie,
          body: {
            provider: 'gitea',
            repo: 'self/repo',
            access_token: 'gt_mock',
          },
        })
      ).json()) as { integration: { id: string; webhook_secret: string } }
    ).integration;

    const gtBody = JSON.stringify({
      action: 'opened',
      issue: {
        number: 5,
        html_url: 'https://git.local/self/repo/issues/5',
        title: '来自 Gitea 的 Issue',
        body: '自建仓库问题',
        state: 'open',
        labels: [{ name: 'cue' }],
      },
    });
    const gtSig = hmacSha256Hex(giteaInt.webhook_secret, gtBody);
    const gtRes = await app.request(
      `/api/v1/webhooks/git/${giteaInt.id}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gitea-Signature': gtSig,
        },
        body: gtBody,
      },
    );
    expect(gtRes.status).toBe(200);
    expect(((await gtRes.json()) as { handled: boolean }).handled).toBe(true);
  });
});
