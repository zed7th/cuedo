import { afterEach, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlobStore } from '../src/services/blob-store.ts';
import { LocalBlobStore } from '../src/services/blob-store.ts';
import {
  createTestServer,
  reqJson,
  setupAdmin,
  type TestServerHandle,
} from './helpers.ts';

let handle: TestServerHandle | null = null;
const extraTmpDirs: string[] = [];

afterEach(() => {
  handle?.cleanup();
  handle = null;
  while (extraTmpDirs.length > 0) {
    const dir = extraTmpDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** 发送 JSON-RPC POST 到 /mcp 端点 */
async function callMcp(
  app: TestServerHandle['app'],
  token: string,
  method: string,
  params?: Record<string, unknown>,
  id = 1,
) {
  return app.request('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      ...(params ? { params } : {}),
    }),
  });
}

describe('BlobStore 附件存储、MCP Streamable HTTP 与静态 SPA 托管', () => {
  test('正文图片可通过会话直接读取，移除关联或删除文件后不再重复挂载', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);
    const base = `/api/v1/spaces/${space.slug}`;
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64',
    );
    const form = new FormData();
    form.append('file', new File([png], 'image.png', { type: 'image/png' }));
    const uploaded = await app.request(base + '/attachments', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: form,
    });
    expect(uploaded.status).toBe(201);
    const { attachment } = (await uploaded.json()) as { attachment: { url: string; id: string } };
    const { url, id } = attachment;
    const body = '![截图](' + url + ')\n\n正文';
    const created = await reqJson(app, base + '/items', {
      cookie,
      method: 'POST',
      body: { title: '查看附件', body, attachment_ids: [id] },
    });
    expect(await created.json()).toMatchObject({
      item: { version: 1, attachments: [{ id, url }] },
    });
    const picture = await app.request(url, { headers: { Cookie: cookie, Accept: 'image/*' } });
    expect(picture.headers.get('Content-Type')).toBe('image/png');
    expect(Buffer.from(await picture.arrayBuffer())).toEqual(png);
    const path = base + '/items/1';
    const unlinked = await reqJson(app, path, {
      cookie,
      method: 'PATCH',
      body: { expected_version: 1, body: '正文', remove_attachment_ids: [id] },
    });
    expect(await unlinked.json()).toMatchObject({ item: { version: 2, attachments: [] } });
    const linked = await reqJson(app, path, {
      cookie,
      method: 'PATCH',
      body: { expected_version: 2, body, add_attachment_ids: [id] },
    });
    expect(await linked.json()).toMatchObject({ item: { version: 3, attachments: [{ id }] } });
    expect((await reqJson(app, url, { cookie, method: 'DELETE' })).status).toBe(200);
    expect(await (await reqJson(app, path, { cookie })).json()).toMatchObject({
      item: { version: 4, snapshot: { body: '正文', attachment_ids: [] }, attachments: [] },
    });
    expect((await reqJson(app, url, { cookie })).status).toBe(404);
  });

  test('Local BlobStore：上传、Range 206 播放、ETag 304、防路径穿越、空间鉴权与删除', async () => {
    handle = createTestServer({
      env: { CUEDO_MAX_UPLOAD_MB: '1' },
    });
    const { app, dataDir } = handle;
    const { cookie, space: spaceA } = await setupAdmin(app);

    // 1. 直接验证 LocalBlobStore 拒绝路径穿越
    const directStore = new LocalBlobStore(dataDir);
    await expect(directStore.get('../etc/passwd')).rejects.toThrow();
    await expect(directStore.get('a/../../secret.txt')).rejects.toThrow();

    // 2. 上传模拟视频文件（故意传入带 ../ 的危险文件名测试清洗）
    const payloadStr = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const form = new FormData();
    form.append(
      'file',
      new File([payloadStr], '../../demo-clip.mp4', { type: 'video/mp4' }),
    );
    form.append('caption', '复现录屏');

    const upRes = await app.request(
      `/api/v1/spaces/${spaceA.slug}/attachments`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: form,
      },
    );
    expect(upRes.status).toBe(201);
    const { attachment } = (await upRes.json()) as {
      attachment: {
        id: string;
        filename: string;
        storage_key: string;
        size_bytes: number;
        url: string;
      };
    };
    expect(attachment.filename).not.toContain('..');
    expect(attachment.storage_key).not.toContain('..');
    expect(attachment.size_bytes).toBe(payloadStr.length);

    // 3. 完整下载返回 200 + ETag + Accept-Ranges
    const fullRes = await app.request(attachment.url, {
      headers: { Cookie: cookie },
    });
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get('accept-ranges')).toBe('bytes');
    const etag = fullRes.headers.get('etag');
    expect(etag).toBeTruthy();
    expect(await fullRes.text()).toBe(payloadStr);

    // 4. 条件缓存 If-None-Match 返回 304
    const notModRes = await app.request(attachment.url, {
      headers: { Cookie: cookie, 'If-None-Match': etag! },
    });
    expect(notModRes.status).toBe(304);

    // 5. HTTP Range 请求返回 206 Partial Content（流畅播视频核心能力）
    const rangeRes = await app.request(attachment.url, {
      headers: { Cookie: cookie, Range: 'bytes=10-19' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-range')).toBe(
      `bytes 10-19/${payloadStr.length}`,
    );
    expect(rangeRes.headers.get('content-length')).toBe('10');
    expect(await rangeRes.text()).toBe('ABCDEFGHIJ');

    // 6. 越界 Range 返回 416
    const badRange = await app.request(attachment.url, {
      headers: { Cookie: cookie, Range: 'bytes=999-1000' },
    });
    expect(badRange.status).toBe(416);

    // 7. 超出 1MB 大小限制返回 413 PAYLOAD_TOO_LARGE
    const bigForm = new FormData();
    bigForm.append(
      'file',
      new File([new Uint8Array(1024 * 1024 + 10)], 'too-big.bin'),
    );
    const bigRes = await app.request(
      `/api/v1/spaces/${spaceA.slug}/attachments`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: bigForm,
      },
    );
    expect(bigRes.status).toBe(413);

    // 8. 跨空间无权 Agent 访问该附件返回 403 FORBIDDEN_SPACE
    const spaceB = (
      (await (
        await reqJson(app, '/api/v1/spaces', {
          method: 'POST',
          cookie,
          body: { name: 'Other', slug: 'other' },
        })
      ).json()) as { space: { id: string } }
    ).space;
    const { actor: bot } = (await (
      await reqJson(app, '/api/v1/actors/agents', {
        method: 'POST',
        cookie,
        body: { handle: 'bot', name: 'Bot' },
      })
    ).json()) as { actor: { id: string } };
    await reqJson(app, `/api/v1/spaces/${spaceB.id}/members`, {
      method: 'POST',
      cookie,
      body: { actor_id: bot.id, role: 'member' },
    });
    const { plain_token: botToken } = (await (
      await reqJson(app, '/api/v1/tokens', {
        method: 'POST',
        cookie,
        body: {
          actor_id: bot.id,
          name: 'Bot B Only',
          allowed_space_ids: [spaceB.id],
        },
      })
    ).json()) as { plain_token: string };

    const denyAtt = await app.request(attachment.url, {
      headers: { Authorization: `Bearer ${botToken}` },
    });
    expect(denyAtt.status).toBe(403);

    // 9. 删除附件后再次获取返回 404
    const delRes = await app.request(attachment.url, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    expect(delRes.status).toBe(200);

    const afterDel = await app.request(attachment.url, {
      headers: { Cookie: cookie },
    });
    expect(afterDel.status).toBe(404);
  });

  test('S3 BlobStore 驱动：鉴权通过后 302 重定向到预签名 URL', async () => {
    const putKeys: string[] = [];
    const mockS3Store: BlobStore = {
      driver: 's3',
      async put(key) {
        putKeys.push(key);
      },
      async get() {
        return null;
      },
      async presignGet(key, expiresInSec) {
        return `https://s3.mock.local/bucket/${encodeURIComponent(key)}?exp=${expiresInSec}`;
      },
      async delete() {},
    };

    handle = createTestServer({
      env: { CUEDO_STORAGE_DRIVER: 's3' },
      s3StoreOverride: mockS3Store,
    });
    const { app } = handle;
    const { cookie, space } = await setupAdmin(app);

    const form = new FormData();
    form.append('file', new File(['hello s3'], 'doc.txt', { type: 'text/plain' }));
    const upRes = await app.request(
      `/api/v1/spaces/${space.slug}/attachments`,
      {
        method: 'POST',
        headers: { Cookie: cookie },
        body: form,
      },
    );
    expect(upRes.status).toBe(201);
    const { attachment } = (await upRes.json()) as {
      attachment: { url: string; storage_driver: string };
    };
    expect(attachment.storage_driver).toBe('s3');
    expect(putKeys).toHaveLength(1);

    const getRes = await app.request(attachment.url, {
      headers: { Cookie: cookie },
    });
    expect(getRes.status).toBe(302);
    expect(getRes.headers.get('location')).toContain(
      'https://s3.mock.local/bucket/',
    );
  });

  test('MCP Server（/mcp）：5 工具全流程、409 CAS Diff、2 只读 Resource 与空间白名单隔离', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, space: spaceA } = await setupAdmin(app);

    // 创建隔离空间 Space B 并建一条机密任务
    const spaceB = (
      (await (
        await reqJson(app, '/api/v1/spaces', {
          method: 'POST',
          cookie,
          body: { name: 'Private Finance', slug: 'finance' },
        })
      ).json()) as { space: { id: string; slug: string } }
    ).space;

    await reqJson(app, `/api/v1/spaces/${spaceB.slug}/items`, {
      method: 'POST',
      cookie,
      body: { title: '机密财务报表' },
    });

    // 创建 Agent @cc，仅授权 Space A 的 Token
    const { actor: cc } = (await (
      await reqJson(app, '/api/v1/actors/agents', {
        method: 'POST',
        cookie,
        body: { handle: 'cc', name: 'Claude Code' },
      })
    ).json()) as { actor: { id: string } };
    await reqJson(app, `/api/v1/spaces/${spaceA.id}/members`, {
      method: 'POST',
      cookie,
      body: { actor_id: cc.id, role: 'member' },
    });
    await reqJson(app, `/api/v1/spaces/${spaceB.id}/members`, {
      method: 'POST',
      cookie,
      body: { actor_id: cc.id, role: 'member' },
    });
    const { plain_token: ccToken } = (await (
      await reqJson(app, '/api/v1/tokens', {
        method: 'POST',
        cookie,
        body: {
          actor_id: cc.id,
          name: 'CC Inbox Only',
          allowed_space_ids: [spaceA.id],
        },
      })
    ).json()) as { plain_token: string };

    // 0. 无 Token 访问 /mcp 返回 401
    const unauth = await app.request('/mcp', { method: 'POST' });
    expect(unauth.status).toBe(401);

    // 1. tools/list 校验 5 个正交工具全部就绪
    const toolsRes = await callMcp(app, ccToken, 'tools/list');
    expect(toolsRes.status).toBe(200);
    const toolsJson = (await toolsRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    const toolNames = toolsJson.result.tools.map((t) => t.name).sort();
    expect(toolNames).toEqual([
      'create_task',
      'cue_task',
      'get_task',
      'list_tasks',
      'update_task',
    ]);

    // 2. create_task（仅 1 个授权空间，省略 space 参数自动定位 inbox）
    const createRes = await callMcp(app, ccToken, 'tools/call', {
      name: 'create_task',
      arguments: {
        title: '接入 MCP 协议',
        priority: 'urgent',
        tags: ['mcp'],
        body: '暴露 5 个工具和 2 个资源',
      },
    });
    const createPayload = (await createRes.json()) as {
      result: { structuredContent: { space_slug: string; item: { seq: number; version: number } } };
    };
    expect(createPayload.result.structuredContent.space_slug).toBe('inbox');
    expect(createPayload.result.structuredContent.item.seq).toBe(1);

    // 3. list_tasks（省略 space 时仅返回 inbox 任务，绝不泄露 finance 机密任务）
    const listRes = await callMcp(app, ccToken, 'tools/call', {
      name: 'list_tasks',
      arguments: {},
    });
    const listPayload = (await listRes.json()) as {
      result: { structuredContent: { items: Array<{ space_slug: string; title: string }> } };
    };
    expect(listPayload.result.structuredContent.items).toHaveLength(1);
    expect(listPayload.result.structuredContent.items[0]?.space_slug).toBe('inbox');

    // 跨空间强查 finance 被空间白名单拒绝
    const forbiddenList = await callMcp(app, ccToken, 'tools/call', {
      name: 'list_tasks',
      arguments: { space: 'finance' },
    });
    const forbiddenPayload = (await forbiddenList.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(forbiddenPayload.result.isError).toBe(true);
    expect(forbiddenPayload.result.content[0]?.text).toContain('FORBIDDEN_SPACE');

    // 4. update_task 认领 + 推进
    const updRes = await callMcp(app, ccToken, 'tools/call', {
      name: 'update_task',
      arguments: {
        seq: 1,
        expected_version: 1,
        claim: true,
        progress: '正在编写 MCP 测试',
      },
    });
    const updPayload = (await updRes.json()) as {
      result: { structuredContent: { item: { version: number; status: string } } };
    };
    expect(updPayload.result.structuredContent.item.version).toBe(2);
    expect(updPayload.result.structuredContent.item.status).toBe('doing');

    // 5. cue_task 呼叫验收（省略 cue_to 默认呼叫 creator）
    const cueRes = await callMcp(app, ccToken, 'tools/call', {
      name: 'cue_task',
      arguments: {
        seq: 1,
        expected_version: 2,
        progress: '全部 5 工具已实现请验收',
      },
    });
    const cuePayload = (await cueRes.json()) as {
      result: { structuredContent: { item: { version: number; status: string }; cue_to_handle: string } };
    };
    expect(cuePayload.result.structuredContent.item.version).toBe(3);
    expect(cuePayload.result.structuredContent.item.status).toBe('cue');
    expect(cuePayload.result.structuredContent.cue_to_handle).toBe('cc');

    // 6. 传过期 expected_version=1 触发 409 VERSION_CONFLICT 含 latest_item 与 diff
    const casErrRes = await callMcp(app, ccToken, 'tools/call', {
      name: 'update_task',
      arguments: { seq: 1, expected_version: 1, title: '旧版本写入' },
    });
    const casErrPayload = (await casErrRes.json()) as {
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(casErrPayload.result.isError).toBe(true);
    const parsedErr = JSON.parse(casErrPayload.result.content[0]!.text) as {
      error: {
        code: string;
        details: { current_version: number; latest_item: { version: number } };
      };
    };
    expect(parsedErr.error.code).toBe('VERSION_CONFLICT');
    expect(parsedErr.error.details.current_version).toBe(3);
    expect(parsedErr.error.details.latest_item.version).toBe(3);

    // 版本正确也不能用认领把等待验收的任务改回进行中。
    const reclaim = await callMcp(app, ccToken, 'tools/call', {
      name: 'update_task',
      arguments: { seq: 1, expected_version: 3, claim: true },
    });
    const rejected = (await reclaim.json()) as { result: { isError: boolean } };
    expect(rejected.result.isError).toBe(true);

    const children = await callMcp(app, ccToken, 'tools/call', {
      name: 'list_tasks',
      arguments: { space: 'inbox', parent_seq: 1 },
    });
    const filtered = (await children.json()) as { result: { structuredContent: { total: number } } };
    expect(filtered.result.structuredContent.total).toBe(0);

    // 7. get_task 获取完整活快照
    const getRes = await callMcp(app, ccToken, 'tools/call', {
      name: 'get_task',
      arguments: { seq: 1 },
    });
    const getPayload = (await getRes.json()) as {
      result: { structuredContent: { item: { title: string; version: number } } };
    };
    expect(getPayload.result.structuredContent.item.title).toBe('接入 MCP 协议');
    expect(getPayload.result.structuredContent.item.version).toBe(3);

    // 8. 读取 2 个只读 Resource：active 索引与 task 活快照 Markdown
    const activeRes = await callMcp(app, ccToken, 'resources/read', {
      uri: 'cuedo://spaces/inbox/active',
    });
    const activeJson = (await activeRes.json()) as {
      result: { contents: Array<{ text: string; mimeType: string }> };
    };
    expect(activeJson.result.contents[0]?.mimeType).toBe('text/markdown');
    expect(activeJson.result.contents[0]?.text).toContain('#1');
    expect(activeJson.result.contents[0]?.text).toContain('接入 MCP 协议');

    const taskRes = await callMcp(app, ccToken, 'resources/read', {
      uri: 'cuedo://spaces/inbox/tasks/1',
    });
    const taskJson = (await taskRes.json()) as {
      result: { contents: Array<{ text: string }> };
    };
    expect(taskJson.result.contents[0]?.text).toContain('# #1 接入 MCP 协议');
    expect(taskJson.result.contents[0]?.text).toContain('全部 5 工具已实现请验收');

    // 读取未授权空间的 Resource 被拦截报错
    const forbiddenRes = await callMcp(app, ccToken, 'resources/read', {
      uri: 'cuedo://spaces/finance/active',
    });
    const forbiddenResJson = (await forbiddenRes.json()) as {
      error?: { message: string };
    };
    expect(forbiddenResJson.error).toBeDefined();
  });

  test('生产静态资源托管与 SPA History Fallback（不拦截 /api/* 与 /mcp）', async () => {
    const staticDir = mkdtempSync(join(tmpdir(), 'cuedo-static-test-'));
    extraTmpDirs.push(staticDir);
    mkdirSync(join(staticDir, 'assets'), { recursive: true });
    writeFileSync(
      join(staticDir, 'index.html'),
      '<!doctype html><html><body>CueDo SPA</body></html>',
    );
    writeFileSync(
      join(staticDir, 'assets/app.js'),
      'console.log("cuedo");',
    );

    handle = createTestServer({ staticDir });
    const { app } = handle;

    // 根路径与前端路由均返回 index.html
    const rootRes = await app.request('/');
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toContain('CueDo SPA');

    const spaRouteRes = await app.request('/invite/some-token');
    expect(spaRouteRes.status).toBe(200);
    expect(await spaRouteRes.text()).toContain('CueDo SPA');

    // 静态构建产物命中文件并带长缓存
    const jsRes = await app.request('/assets/app.js');
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get('content-type')).toContain('javascript');
    expect(jsRes.headers.get('cache-control')).toContain('immutable');

    // 不存在的 /api/* 返回 404 JSON，不被 SPA 吞掉
    const api404 = await app.request('/api/v1/does-not-exist');
    expect(api404.status).toBe(404);
    expect(((await api404.json()) as { error: { code: string } }).error.code).toBe(
      'NOT_FOUND',
    );
  });

  test('真实 Bun.serve + 官方 MCP SDK Client (StreamableHTTPClientTransport) 完整握手与工具/资源调用', async () => {
    handle = createTestServer();
    const { app } = handle;
    const { cookie, actor, space } = await setupAdmin(app);

    const { plain_token: token } = (await (
      await reqJson(app, '/api/v1/tokens', {
        method: 'POST',
        cookie,
        body: {
          actor_id: actor.id,
          name: 'SDK E2E Token',
          allowed_space_ids: [space.id],
        },
      })
    ).json()) as { plain_token: string };

    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: app.fetch,
    });

    const client = new Client({ name: 'test-e2e-client', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${server.port}/mcp`),
      {
        requestInit: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    );

    try {
      await client.connect(transport);

      const tools = await client.listTools();
      expect(tools.tools.map((t) => t.name).sort()).toEqual([
        'create_task',
        'cue_task',
        'get_task',
        'list_tasks',
        'update_task',
      ]);

      const created = await client.callTool({
        name: 'create_task',
        arguments: { title: 'MCP SDK E2E 验证任务', priority: 'normal' },
      });
      expect(created.isError).not.toBe(true);

      // 验证 MCP create_task 与 update_task / list_tasks 完整支持 'high'（P1）优先级
      const createdHigh = await client.callTool({
        name: 'create_task',
        arguments: { title: 'MCP P1 高优验证任务', priority: 'high' },
      });
      expect(createdHigh.isError).not.toBe(true);
      const createdHighJson = JSON.parse(
        (createdHigh.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { item: { seq: number; priority: string; version: number } };
      expect(createdHighJson.item.priority).toBe('high');

      // 将第一条 normal 任务通过 MCP update_task 升级为 high
      const upgraded = await client.callTool({
        name: 'update_task',
        arguments: {
          seq: 1,
          expected_version: 1,
          priority: 'high',
        },
      });
      expect(upgraded.isError).not.toBe(true);
      const upgradedJson = JSON.parse(
        (upgraded.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { item: { priority: string }; diff: Record<string, { from: unknown; to: unknown }> };
      expect(upgradedJson.item.priority).toBe('high');
      expect(upgradedJson.diff.priority).toEqual({ from: 'normal', to: 'high' });

      // 验证 MCP list_tasks 支持按 priority: 'high' 精确筛选
      const listedHigh = await client.callTool({
        name: 'list_tasks',
        arguments: { priority: 'high' },
      });
      expect(listedHigh.isError).not.toBe(true);
      const listedHighJson = JSON.parse(
        (listedHigh.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { items: Array<{ priority: string }>; total: number };
      expect(listedHighJson.total).toBe(2);
      expect(listedHighJson.items.every((it) => it.priority === 'high')).toBe(true);

      const resources = await client.listResources();
      expect(resources.resources.some((r) => r.uri === 'cuedo://spaces/inbox/active')).toBe(
        true,
      );

      const readActive = await client.readResource({
        uri: 'cuedo://spaces/inbox/active',
      });
      const firstContent = readActive.contents[0];
      expect(firstContent && 'text' in firstContent ? firstContent.text : '').toContain(
        'MCP SDK E2E 验证任务',
      );
    } finally {
      await client.close().catch(() => {});
      server.stop(true);
    }
  });
});
