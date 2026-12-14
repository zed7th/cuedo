// CueDo CLI 与本地 stdio MCP 代理完整单元测试（基于本地 mock Bun.serve）
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type {
  Attachment,
  CommandResponse,
  GlobalCueResponse,
  ItemEvent,
  ItemWithRelations,
  SpaceSummary,
  UndoResponse,
} from '@cuedo/shared';
import { maskToken, resolveConfig } from '../src/config.ts';
import { formatPriorityBadge, setFormatEnv } from '../src/format.ts';
import { runCli } from '../src/program.ts';

/** 构造模拟 Actor 摘要 */
const ACTOR_HUMAN = {
  id: '01J000000000000000000HUMAN',
  handle: 'zed',
  name: 'Zed',
  kind: 'human' as const,
  description: null,
  owner_id: null,
};

const ACTOR_AGENT = {
  id: '01J000000000000000000AGENT',
  handle: 'cc',
  name: 'Claude Code',
  kind: 'agent' as const,
  description: '后端研发代理',
  owner_id: ACTOR_HUMAN.id,
};

const NOW_ISO = '2026-12-07T02:00:00.000Z';

/** Mock 服务器内部状态（每个测试前重置，保证用例完全隔离） */
interface MockState {
  spaces: SpaceSummary[];
  itemsBySpace: Map<string, ItemWithRelations[]>;
  eventsByKey: Map<string, ItemEvent[]>;
  attachments: Map<string, { meta: Attachment; data: Uint8Array; redirectToPresigned?: boolean }>;
  lastAuthHeader: string | null;
  lastCommandBody: unknown;
  presignedAuthHeader: string | null;
  nextSeqBySpace: Map<string, number>;
  nextAttIdx: number;
  clarifyMode: boolean;
}

let state: MockState;
let server: ReturnType<typeof Bun.serve>;
let baseUrl: string;
let tempRoot: string;

const TEST_TOKEN = 'cd_test_secret_token_9876543210';

function createInitialState(): MockState {
  const spaceInbox: SpaceSummary = {
    id: '01J0000000000000000SPACE01',
    slug: 'inbox',
    name: '默认收件箱',
    description: '个人与研发主空间',
    next_seq: 3,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    member_count: 2,
    active_count: 2,
    cue_count: 1,
    my_role: 'owner',
  };

  const spaceOps: SpaceSummary = {
    id: '01J0000000000000000SPACE02',
    slug: 'ops',
    name: '运维与发布',
    description: 'Docker 与发布流水线',
    next_seq: 2,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    member_count: 2,
    active_count: 1,
    cue_count: 0,
    my_role: 'member',
  };

  const att1: Attachment = {
    id: '01J000000000000000000ATT01',
    space_id: spaceInbox.id,
    item_id: '01J00000000000000000ITEM01',
    uploader_id: ACTOR_HUMAN.id,
    filename: 'oauth-500.png',
    mime_type: 'image/png',
    size_bytes: 12,
    storage_driver: 'local',
    storage_key: 'inbox/2026/12/01_oauth-500.png',
    caption: '登录回调 500 堆栈截图',
    url: '/api/v1/attachments/01J000000000000000000ATT01',
    created_at: NOW_ISO,
  };

  const attS3: Attachment = {
    id: '01J000000000000000000ATT02',
    space_id: spaceInbox.id,
    item_id: '01J00000000000000000ITEM01',
    uploader_id: ACTOR_HUMAN.id,
    filename: 'trace.log',
    mime_type: 'text/plain',
    size_bytes: 14,
    storage_driver: 's3',
    storage_key: 'inbox/2026/12/02_trace.log',
    caption: '服务端报错日志',
    url: '/api/v1/attachments/01J000000000000000000ATT02',
    created_at: NOW_ISO,
  };

  const item1: ItemWithRelations = {
    id: '01J00000000000000000ITEM01',
    space_id: spaceInbox.id,
    space_slug: 'inbox',
    space_name: spaceInbox.name,
    seq: 1,
    title: '修复 OAuth 回调 500',
    status: 'doing',
    priority: 'urgent',
    tags: ['auth', 'bug'],
    creator_id: ACTOR_HUMAN.id,
    assignee_id: ACTOR_AGENT.id,
    cue_to_id: null,
    parent_seq: null,
    snapshot: {
      body: '用户从 GitHub OAuth 跳回时触发 500',
      notes: ['无需兼容旧版 JWT Token'],
      progress: '正在定位 state 校验失败原因',
      links: [{ kind: 'file', label: 'auth.ts', uri: 'src/auth.ts' }],
      attachment_ids: [att1.id],
    },
    version: 3,
    due_at: '2026-12-10T23:59:59.000Z',
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    completed_at: null,
    creator: ACTOR_HUMAN,
    assignee: ACTOR_AGENT,
    cue_to: null,
    attachments: [att1],
    external_links: [],
  };

  const item2: ItemWithRelations = {
    id: '01J00000000000000000ITEM02',
    space_id: spaceInbox.id,
    space_slug: 'inbox',
    space_name: spaceInbox.name,
    seq: 2,
    title: '数据库迁移脚本待过目',
    status: 'cue',
    priority: 'normal',
    tags: ['db'],
    creator_id: ACTOR_HUMAN.id,
    assignee_id: ACTOR_AGENT.id,
    cue_to_id: ACTOR_HUMAN.id,
    parent_seq: null,
    snapshot: {
      body: '新增索引迁移脚本',
      notes: [],
      progress: 'PR #12 已提，请确认索引名规范',
      links: [{ kind: 'pr', label: 'PR #12', uri: 'https://github.com/acme/cuedo/pull/12' }],
      attachment_ids: [],
    },
    version: 2,
    due_at: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    completed_at: null,
    creator: ACTOR_HUMAN,
    assignee: ACTOR_AGENT,
    cue_to: ACTOR_HUMAN,
    attachments: [],
    external_links: [],
  };

  const opsItem1: ItemWithRelations = {
    id: '01J00000000000000000ITEM03',
    space_id: spaceOps.id,
    space_slug: 'ops',
    space_name: spaceOps.name,
    seq: 1,
    title: '补齐 Docker Healthcheck',
    status: 'todo',
    priority: 'low',
    tags: ['docker'],
    creator_id: ACTOR_HUMAN.id,
    assignee_id: null,
    cue_to_id: null,
    parent_seq: null,
    snapshot: {
      body: '探测 /api/v1/health',
      notes: [],
      progress: null,
      links: [],
      attachment_ids: [],
    },
    version: 1,
    due_at: null,
    created_at: NOW_ISO,
    updated_at: NOW_ISO,
    completed_at: null,
    creator: ACTOR_HUMAN,
    assignee: null,
    cue_to: null,
    attachments: [],
    external_links: [],
  };

  const ev1: ItemEvent = {
    id: '01J0000000000000000EVENT01',
    space_id: spaceInbox.id,
    item_id: item1.id,
    item_seq: 1,
    item_version: 3,
    actor_id: ACTOR_HUMAN.id,
    actor: ACTOR_HUMAN,
    source: 'web_chat',
    type: 'item.updated',
    raw_input: '补充：无需兼容旧版 JWT Token',
    diff: {
      'snapshot.notes': { from: [], to: ['无需兼容旧版 JWT Token'] },
    },
    prev_state: null,
    created_at: NOW_ISO,
  };

  return {
    spaces: [spaceInbox, spaceOps],
    itemsBySpace: new Map([
      ['inbox', [item1, item2]],
      ['ops', [opsItem1]],
    ]),
    eventsByKey: new Map([['inbox:1', [ev1]]]),
    attachments: new Map([
      [att1.id, { meta: att1, data: new TextEncoder().encode('PNG_FAKE_BIN') }],
      [
        attS3.id,
        {
          meta: attS3,
          data: new TextEncoder().encode('S3_TRACE_LINE\n'),
          redirectToPresigned: true,
        },
      ],
    ]),
    lastAuthHeader: null,
    lastCommandBody: null,
    presignedAuthHeader: null,
    nextSeqBySpace: new Map([
      ['inbox', 3],
      ['ops', 2],
    ]),
    nextAttIdx: 3,
    clarifyMode: false,
  };
}

/** 快捷执行 CLI 并捕获 stdout / stderr 与退出码 */
async function execCli(
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    promptLine?: (q: string) => Promise<string | null>;
  } = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const code = await runCli(['bun', 'cuedo', ...args], {
    stdout: (s) => {
      stdout += s;
    },
    stderr: (s) => {
      stderr += s;
    },
    env: options.env ?? {
      NO_COLOR: '1',
      CUEDO_URL: baseUrl,
      CUEDO_TOKEN: TEST_TOKEN,
      CUEDO_SPACE: 'inbox',
      CUEDO_CONFIG_PATH: join(tempRoot, 'default-config.json'),
    },
    promptLine: options.promptLine,
  });
  return { code, stdout, stderr };
}

beforeAll(() => {
  tempRoot = mkdtempSync(join(tmpdir(), 'cuedo-cli-test-'));
  state = createInitialState();

  server = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const pathname = url.pathname;

      // 模拟 S3 预签名下载端点（严禁收到 CueDo Authorization 头）
      if (pathname.startsWith('/s3-presigned/')) {
        state.presignedAuthHeader = req.headers.get('authorization');
        const attId = pathname.slice('/s3-presigned/'.length);
        const rec = state.attachments.get(attId);
        if (!rec) return new Response('Not Found', { status: 404 });
        return new Response(new Uint8Array(rec.data), {
          status: 200,
          headers: {
            'Content-Type': rec.meta.mime_type,
            'Content-Disposition': `attachment; filename="${rec.meta.filename}"`,
          },
        });
      }

      // 校验 Bearer Token
      const auth = req.headers.get('authorization');
      state.lastAuthHeader = auth;
      if (pathname !== '/api/v1/health' && auth !== `Bearer ${TEST_TOKEN}`) {
        return Response.json(
          { error: { code: 'UNAUTHORIZED', message: '无效或缺失 API Token' } },
          { status: 401 },
        );
      }

      // GET /api/v1/spaces
      if (req.method === 'GET' && pathname === '/api/v1/spaces') {
        return Response.json({ spaces: state.spaces });
      }

      // GET /api/v1/me/cue
      if (req.method === 'GET' && pathname === '/api/v1/me/cue') {
        const allItems = [...state.itemsBySpace.values()].flat();
        const payload: GlobalCueResponse = {
          cue_items: allItems.filter((i) => i.status === 'cue'),
          doing_items: allItems.filter((i) => i.status === 'doing'),
          todo_items: allItems.filter((i) => i.status === 'todo' && i.assignee_id === ACTOR_HUMAN.id),
        };
        return Response.json(payload);
      }

      // GET /api/v1/attachments/:id
      const attDownloadMatch = /^\/api\/v1\/attachments\/([^/]+)$/.exec(pathname);
      if (req.method === 'GET' && attDownloadMatch?.[1]) {
        const rec = state.attachments.get(decodeURIComponent(attDownloadMatch[1]));
        if (!rec) {
          return Response.json(
            { error: { code: 'NOT_FOUND', message: '附件不存在' } },
            { status: 404 },
          );
        }
        if (rec.redirectToPresigned) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: `${baseUrl}/s3-presigned/${rec.meta.id}`,
            },
          });
        }
        return new Response(new Uint8Array(rec.data), {
          status: 200,
          headers: {
            'Content-Type': rec.meta.mime_type,
            'Content-Disposition': `attachment; filename="${rec.meta.filename}"`,
          },
        });
      }

      // POST /api/v1/spaces/:space/attachments
      const attUploadMatch = /^\/api\/v1\/spaces\/([^/]+)\/attachments$/.exec(pathname);
      if (req.method === 'POST' && attUploadMatch?.[1]) {
        const space = decodeURIComponent(attUploadMatch[1]);
        const form = await req.formData();
        const file = form.get('file');
        const caption = form.get('caption');
        if (!(file instanceof File)) {
          return Response.json(
            { error: { code: 'VALIDATION_ERROR', message: '缺少 file 字段' } },
            { status: 400 },
          );
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const id = `01J000000000000000000ATT0${state.nextAttIdx++}`;
        const meta: Attachment = {
          id,
          space_id: space,
          item_id: null,
          uploader_id: ACTOR_HUMAN.id,
          filename: file.name,
          mime_type: file.type || 'application/octet-stream',
          size_bytes: bytes.byteLength,
          storage_driver: 'local',
          storage_key: `${space}/2026/12/${id}_${file.name}`,
          caption: typeof caption === 'string' && caption ? caption : null,
          url: `/api/v1/attachments/${id}`,
          created_at: NOW_ISO,
        };
        state.attachments.set(id, { meta, data: bytes });
        return Response.json({ attachment: meta }, { status: 201 });
      }

      // GET/POST /api/v1/spaces/:space/items
      const itemsMatch = /^\/api\/v1\/spaces\/([^/]+)\/items$/.exec(pathname);
      if (itemsMatch?.[1]) {
        const space = decodeURIComponent(itemsMatch[1]);
        const list = state.itemsBySpace.get(space) ?? [];

        if (req.method === 'GET') {
          let filtered = [...list];
          const statusesParam = url.searchParams.get('statuses');
          if (statusesParam) {
            const allowed = new Set(statusesParam.split(','));
            filtered = filtered.filter((i) => allowed.has(i.status));
          }
          const parent = url.searchParams.get('parent_seq');
          if (parent) filtered = filtered.filter((i) => i.parent_seq === Number(parent));
          const priority = url.searchParams.get('priority');
          if (priority) filtered = filtered.filter((i) => i.priority === priority);
          const tag = url.searchParams.get('tag');
          if (tag) filtered = filtered.filter((i) => i.tags.includes(tag));
          const keyword = url.searchParams.get('keyword');
          if (keyword) {
            filtered = filtered.filter(
              (i) => i.title.includes(keyword) || i.snapshot.body.includes(keyword),
            );
          }
          return Response.json({ items: filtered, total: filtered.length });
        }

        if (req.method === 'POST') {
          const body = (await req.json()) as Record<string, unknown>;
          const seq = state.nextSeqBySpace.get(space) ?? 1;
          state.nextSeqBySpace.set(space, seq + 1);
          const newItem: ItemWithRelations = {
            id: `01J0000000000000000ITEM_${seq}`,
            space_id: space,
            space_slug: space,
            space_name: space,
            seq,
            title: String(body.title),
            status: (body.status as ItemWithRelations['status']) ?? 'todo',
            priority: (body.priority as ItemWithRelations['priority']) ?? 'normal',
            tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
            creator_id: ACTOR_HUMAN.id,
            assignee_id: body.assignee_handle === 'cc' ? ACTOR_AGENT.id : null,
            cue_to_id: null,
            parent_seq: typeof body.parent_seq === 'number' ? body.parent_seq : null,
            snapshot: {
              body: typeof body.body === 'string' ? body.body : '',
              notes: Array.isArray(body.notes) ? (body.notes as string[]) : [],
              progress: typeof body.progress === 'string' ? body.progress : null,
              links: Array.isArray(body.links) ? (body.links as ItemWithRelations['snapshot']['links']) : [],
              attachment_ids: [],
            },
            version: 1,
            due_at: typeof body.due_at === 'string' ? body.due_at : null,
            created_at: NOW_ISO,
            updated_at: NOW_ISO,
            completed_at: null,
            creator: ACTOR_HUMAN,
            assignee: body.assignee_handle === 'cc' ? ACTOR_AGENT : null,
            cue_to: null,
            attachments: [],
            external_links: [],
          };
          list.push(newItem);
          state.itemsBySpace.set(space, list);
          return Response.json({ item: newItem, event_id: `ev_create_${seq}` }, { status: 201 });
        }
      }

      // GET /api/v1/spaces/:space/items/:seq/events
      const eventsMatch = /^\/api\/v1\/spaces\/([^/]+)\/items\/(\d+)\/events$/.exec(pathname);
      if (req.method === 'GET' && eventsMatch?.[1] && eventsMatch[2]) {
        const key = `${decodeURIComponent(eventsMatch[1])}:${eventsMatch[2]}`;
        return Response.json({ events: state.eventsByKey.get(key) ?? [] });
      }

      // POST /api/v1/spaces/:space/items/:seq/cue
      const cueMatch = /^\/api\/v1\/spaces\/([^/]+)\/items\/(\d+)\/cue$/.exec(pathname);
      if (req.method === 'POST' && cueMatch?.[1] && cueMatch[2]) {
        const space = decodeURIComponent(cueMatch[1]);
        const seq = Number.parseInt(cueMatch[2], 10);
        const list = state.itemsBySpace.get(space) ?? [];
        const item = list.find((i) => i.seq === seq);
        if (!item) {
          return Response.json(
            { error: { code: 'NOT_FOUND', message: '任务不存在' } },
            { status: 404 },
          );
        }
        const body = (await req.json()) as Record<string, unknown>;
        if (
          typeof body.expected_version === 'number' &&
          body.expected_version !== item.version
        ) {
          return Response.json(
            {
              error: {
                code: 'VERSION_CONFLICT',
                message: '任务版本已过期，请基于最新版本重试',
                details: {
                  expected_version: body.expected_version,
                  current_version: item.version,
                  latest_item: item,
                  diff_since_expected: {
                    'snapshot.notes': { from: [], to: item.snapshot.notes },
                  },
                },
              },
            },
            { status: 409 },
          );
        }
        item.status = 'cue';
        item.cue_to_id = ACTOR_HUMAN.id;
        item.cue_to = ACTOR_HUMAN;
        item.snapshot.progress = String(body.progress);
        if (Array.isArray(body.add_links)) {
          item.snapshot.links.push(...(body.add_links as ItemWithRelations['snapshot']['links']));
        }
        if (Array.isArray(body.add_notes)) {
          item.snapshot.notes.push(...(body.add_notes as string[]));
        }
        item.version += 1;
        return Response.json({ item, event_id: `ev_cue_${item.version}` });
      }

      // GET / PATCH /api/v1/spaces/:space/items/:seq
      const itemMatch = /^\/api\/v1\/spaces\/([^/]+)\/items\/(\d+)$/.exec(pathname);
      if (itemMatch?.[1] && itemMatch[2]) {
        const space = decodeURIComponent(itemMatch[1]);
        const seq = Number.parseInt(itemMatch[2], 10);
        const list = state.itemsBySpace.get(space) ?? [];
        const item = list.find((i) => i.seq === seq);
        if (!item) {
          return Response.json(
            { error: { code: 'NOT_FOUND', message: '任务不存在' } },
            { status: 404 },
          );
        }
        if (req.method === 'GET') {
          return Response.json({ item });
        }
        if (req.method === 'PATCH') {
          const body = (await req.json()) as Record<string, unknown>;
          if (
            typeof body.expected_version === 'number' &&
            body.expected_version !== item.version
          ) {
            return Response.json(
              {
                error: {
                  code: 'VERSION_CONFLICT',
                  message: '任务已被人类补充新约束，请先对齐最新快照后重试',
                  details: {
                    expected_version: body.expected_version,
                    current_version: item.version,
                    latest_item: item,
                    diff_since_expected: {
                      'snapshot.notes': {
                        from: [],
                        to: item.snapshot.notes,
                      },
                    },
                  },
                },
              },
              { status: 409 },
            );
          }

          const diff: Record<string, { from: unknown; to: unknown }> = {};
          if (typeof body.priority === 'string' && body.priority !== item.priority) {
            diff.priority = { from: item.priority, to: body.priority };
            item.priority = body.priority as ItemWithRelations['priority'];
          }
          if (typeof body.status === 'string' && body.status !== item.status) {
            diff.status = { from: item.status, to: body.status };
            item.status = body.status as ItemWithRelations['status'];
          }
          if (body.claim) {
            diff.assignee = { from: item.assignee?.handle ?? null, to: 'cc' };
            item.assignee = ACTOR_AGENT;
            item.assignee_id = ACTOR_AGENT.id;
            if (item.status === 'todo') {
              diff.status = { from: 'todo', to: 'doing' };
              item.status = 'doing';
            }
          }
          if (typeof body.progress === 'string') {
            diff.progress = { from: item.snapshot.progress, to: body.progress };
            item.snapshot.progress = body.progress;
          }
          if (Array.isArray(body.add_notes)) {
            item.snapshot.notes.push(...(body.add_notes as string[]));
            diff['snapshot.notes'] = { from: [], to: item.snapshot.notes };
          }
          if (Array.isArray(body.add_links)) {
            item.snapshot.links.push(...(body.add_links as ItemWithRelations['snapshot']['links']));
            diff['snapshot.links'] = { from: [], to: item.snapshot.links };
          }
          item.version += 1;
          return Response.json({ item, event_id: `ev_patch_${item.version}`, diff });
        }
      }

      // POST /api/v1/spaces/:space/undo
      const undoMatch = /^\/api\/v1\/spaces\/([^/]+)\/undo$/.exec(pathname);
      if (req.method === 'POST' && undoMatch?.[1]) {
        const space = decodeURIComponent(undoMatch[1]);
        const item = (state.itemsBySpace.get(space) ?? [])[0]!;
        const body = (await req.json()) as Record<string, unknown>;
        item.version += 1;
        const resp: UndoResponse = {
          reverted_event_id: typeof body.event_id === 'string' ? body.event_id : 'ev_prev_1',
          new_event_id: 'ev_reverted_99',
          item,
        };
        return Response.json(resp);
      }

      // POST /api/v1/spaces/:space/command
      const cmdMatch = /^\/api\/v1\/spaces\/([^/]+)\/command$/.exec(pathname);
      if (req.method === 'POST' && cmdMatch?.[1]) {
        const space = decodeURIComponent(cmdMatch[1]);
        const body = (await req.json()) as Record<string, unknown>;
        state.lastCommandBody = body;
        const item1 = (state.itemsBySpace.get(space) ?? [])[0]!;

        // 模拟 clarify 返回与后续 resolved_action 确认
        if (state.clarifyMode && !body.resolved_action) {
          const clarResp: CommandResponse = {
            reply: '有两条任务都涉及登录/迁移，请确认目标任务',
            confidence: 'low',
            executed_actions: [],
            clarification: {
              type: 'clarify',
              reason: '匹配到多个相近的活跃任务',
              candidates: [
                { seq: 1, title: '修复 OAuth 回调 500', status: 'doing' },
                { seq: 2, title: '数据库迁移脚本待过目', status: 'cue' },
              ],
              allow_create_new: true,
              pending_action: {
                type: 'set_status',
                target_seq: 0,
                status: 'done',
              },
            },
            undoable_event_ids: [],
          };
          return Response.json(clarResp);
        }

        const resp: CommandResponse = {
          reply: body.resolved_action
            ? '已根据你的选择直接完成 #1'
            : `已处理指令：${String(body.text ?? '(图片)')}`,
          confidence: 'high',
          executed_actions: [
            {
              type: 'update',
              item: item1,
              event_id: 'ev_cmd_1',
              diff: { status: { from: 'todo', to: 'doing' } },
            },
          ],
          undoable_event_ids: ['ev_cmd_1'],
        };
        return Response.json(resp);
      }

      return Response.json({ error: { code: 'NOT_FOUND', message: pathname } }, { status: 404 });
    },
  });

  baseUrl = `http://127.0.0.1:${server.port}`;
});

beforeEach(() => {
  state = createInitialState();
});

afterAll(() => {
  server.stop(true);
  if (existsSync(tempRoot)) {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

describe('配置读写、0600 权限与优先级合并', () => {
  test('config set 写入 0600 权限文件，config show 脱敏展示且遵循 flags > env > file', async () => {
    const cfgPath = join(tempRoot, 'isolated', 'config.json');

    const setRes = await execCli(
      ['config', 'set', '--url', baseUrl, '--token', TEST_TOKEN, '--space', 'inbox', '--json'],
      { env: { NO_COLOR: '1', CUEDO_CONFIG_PATH: cfgPath } },
    );
    expect(setRes.code).toBe(0);
    const setJson = JSON.parse(setRes.stdout) as Record<string, unknown>;
    expect(setJson.url).toBe(baseUrl);
    expect(setJson.space).toBe('inbox');
    expect(setJson.has_token).toBe(true);
    // 确保未输出明文 Token
    expect(String(setJson.token)).not.toContain('9876543210');
    expect(setJson.token).toBe(maskToken(TEST_TOKEN));

    // 校验文件权限为 0600
    const mode = statSync(cfgPath).mode & 0o777;
    expect(mode).toBe(0o600);

    // 验证优先级：CLI flag > 环境变量 > 配置文件
    const merged = resolveConfig(
      { space: 'flag-space' },
      {
        CUEDO_CONFIG_PATH: cfgPath,
        CUEDO_URL: 'https://env.example.com',
        CUEDO_SPACE: 'env-space',
      },
    );
    expect(merged.url).toBe('https://env.example.com');
    expect(merged.sources.url).toBe('env');
    expect(merged.token).toBe(TEST_TOKEN);
    expect(merged.sources.token).toBe('file');
    expect(merged.space).toBe('flag-space');
    expect(merged.sources.space).toBe('flag');

    // 验证 config show --json
    const showRes = await execCli(['config', 'show', '--url', 'https://flag.example.com', '--json'], {
      env: { NO_COLOR: '1', CUEDO_CONFIG_PATH: cfgPath },
    });
    expect(showRes.code).toBe(0);
    const showJson = JSON.parse(showRes.stdout) as {
      url: string;
      token: string;
      sources: Record<string, string>;
    };
    expect(showJson.url).toBe('https://flag.example.com');
    expect(showJson.sources.url).toBe('flag');
    expect(showJson.token).toBe(maskToken(TEST_TOKEN));
  });
});

describe('核心 CLI 命令与 --json 输出', () => {
  test('spaces / cue / ls / show / get 全链路正常', async () => {
    const spacesRes = await execCli(['spaces', '--json']);
    expect(spacesRes.code).toBe(0);
    expect(JSON.parse(spacesRes.stdout).spaces).toHaveLength(2);

    const cueRes = await execCli(['cue', '--json']);
    expect(cueRes.code).toBe(0);
    const cueJson = JSON.parse(cueRes.stdout) as GlobalCueResponse;
    expect(cueJson.cue_items).toHaveLength(1);
    expect(cueJson.doing_items).toHaveLength(1);

    const lsRes = await execCli(['ls', '--status', 'doing,cue', '--tag', 'auth', '--json']);
    expect(lsRes.code).toBe(0);
    const lsJson = JSON.parse(lsRes.stdout) as { items: ItemWithRelations[]; total: number };
    expect(lsJson.total).toBe(1);
    expect(lsJson.items[0]?.seq).toBe(1);

    const showRes = await execCli(['show', '#1', '--events', '--json']);
    expect(showRes.code).toBe(0);
    const showJson = JSON.parse(showRes.stdout) as {
      item: ItemWithRelations;
      events: ItemEvent[];
    };
    expect(showJson.item.seq).toBe(1);
    expect(showJson.events).toHaveLength(1);

    // 人类可读模式校验活快照 Markdown 渲染
    const showHuman = await execCli(['show', '1']);
    expect(showHuman.code).toBe(0);
    expect(showHuman.stdout).toContain('# #1 修复 OAuth 回调 500');
    expect(showHuman.stdout).toContain('cuedo download 01J000000000000000000ATT01');

    const getRes = await execCli(['get', '1', '--json']);
    expect(getRes.code).toBe(0);
    const getJson = JSON.parse(getRes.stdout) as {
      item: ItemWithRelations;
      attachments: Attachment[];
    };
    expect(getJson.item.version).toBe(3);
    expect(getJson.attachments).toHaveLength(1);
  });

  test('create / update / cue-task / done / undo 确定性写操作与 CAS 版本流转', async () => {
    const createRes = await execCli([
      'create',
      '编写 CLI 单元测试',
      '--body',
      '覆盖全命令',
      '--note',
      '使用本地 mock Bun.serve',
      '--priority',
      'urgent',
      '--tag',
      'cli,test',
      '--assignee',
      '@cc',
      '--link',
      'pr:https://github.com/acme/cuedo/pull/88',
      '--json',
    ]);
    expect(createRes.code).toBe(0);
    const created = JSON.parse(createRes.stdout) as { item: ItemWithRelations };
    expect(created.item.seq).toBe(3);
    expect(created.item.tags).toEqual(['cli', 'test']);
    expect(created.item.snapshot.links[0]?.kind).toBe('pr');

    // update 推进至 doing 并写进展
    const updateRes = await execCli([
      'update',
      '3',
      '--version',
      '1',
      '--claim',
      '--progress',
      '已完成 80% 用例',
      '--add-note',
      '不修改 shared 包',
      '--json',
    ]);
    expect(updateRes.code).toBe(0);
    const updated = JSON.parse(updateRes.stdout) as { item: ItemWithRelations };
    expect(updated.item.version).toBe(2);
    expect(updated.item.status).toBe('doing');

    // cue-task 推入 cue 呼叫人类验收
    const cueTaskRes = await execCli([
      'cue-task',
      '3',
      '--version',
      '2',
      '--progress',
      '单测全绿，请验收 PR #88',
      '--cue-to',
      '@zed',
      '--add-link',
      'commit:abcdef1234567',
      '--json',
    ]);
    expect(cueTaskRes.code).toBe(0);
    const cued = JSON.parse(cueTaskRes.stdout) as {
      item: ItemWithRelations;
      cue_to_handle: string;
    };
    expect(cued.item.status).toBe('cue');
    expect(cued.item.version).toBe(3);
    expect(cued.cue_to_handle).toBe('zed');

    // done 验收完成
    const doneRes = await execCli(['done', '3', '--version', '3', '--progress', '验收通过', '--json']);
    expect(doneRes.code).toBe(0);
    expect(JSON.parse(doneRes.stdout).item.status).toBe('done');

    // undo 一键撤销
    const undoRes = await execCli(['undo', '1', '--event-id', 'ev_test_9', '--json']);
    expect(undoRes.code).toBe(0);
    expect(JSON.parse(undoRes.stdout).reverted_event_id).toBe('ev_test_9');
  });

  test('ls --parent 只列出指定父任务的直接子任务', async () => {
    const created = await execCli(['create', '核对导航图标', '--parent', '1', '--json']);
    expect(created.code).toBe(0);
    const result = await execCli(['ls', '--parent', '1', '--all', '--json']);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      total: 1,
      items: [{ parent_seq: 1, title: '核对导航图标' }],
    });
  });

  test('四级优先级徽章格式化（P0 红 / P1 黄 / P2 默认 / P3 灰）与 --priority high 建单/更新/筛选', async () => {
    // 1. 彩色与无色模式下的 P0/P1/P2/P3 徽章输出
    setFormatEnv({ FORCE_COLOR: '1' });
    try {
      expect(formatPriorityBadge('urgent')).toBe('\x1b[31m\x1b[1m[P0]\x1b[0m\x1b[0m');
      expect(formatPriorityBadge('high')).toBe('\x1b[33m\x1b[1m[P1]\x1b[0m\x1b[0m');
      expect(formatPriorityBadge('normal')).toBe('[P2]');
      expect(formatPriorityBadge('low')).toBe('\x1b[2m[P3]\x1b[0m');
    } finally {
      setFormatEnv({ NO_COLOR: '1' });
    }
    expect(formatPriorityBadge('urgent')).toBe('[P0]');
    expect(formatPriorityBadge('high')).toBe('[P1]');
    expect(formatPriorityBadge('normal')).toBe('[P2]');
    expect(formatPriorityBadge('low')).toBe('[P3]');

    // 2. create --priority high
    const createHigh = await execCli([
      'create',
      '优化看板拖拽帧率',
      '--priority',
      'high',
      '--json',
    ]);
    expect(createHigh.code).toBe(0);
    const createdHigh = JSON.parse(createHigh.stdout) as { item: ItemWithRelations };
    expect(createdHigh.item.priority).toBe('high');

    // 3. update --priority high（将 #2 从 normal 升级为 high）
    const updateHigh = await execCli([
      'update',
      '2',
      '--version',
      '2',
      '--priority',
      'high',
      '--json',
    ]);
    expect(updateHigh.code).toBe(0);
    const updatedHigh = JSON.parse(updateHigh.stdout) as {
      item: ItemWithRelations;
      diff: Record<string, { from: unknown; to: unknown }>;
    };
    expect(updatedHigh.item.priority).toBe('high');
    expect(updatedHigh.diff.priority).toEqual({ from: 'normal', to: 'high' });

    // 4. ls --priority high 筛选与人类可读输出展示 [P1] 徽章
    const lsHighJson = await execCli(['ls', '--priority', 'high', '--json']);
    expect(lsHighJson.code).toBe(0);
    const parsedLs = JSON.parse(lsHighJson.stdout) as { items: ItemWithRelations[]; total: number };
    expect(parsedLs.total).toBe(2);
    expect(parsedLs.items.every((i) => i.priority === 'high')).toBe(true);

    const lsHuman = await execCli(['ls']);
    expect(lsHuman.code).toBe(0);
    expect(lsHuman.stdout).toContain('[P0]');
    expect(lsHuman.stdout).toContain('[P1]');

    // 5. ops 空间包含 low 优先级任务，列表人类输出展示 [P3]
    const lsOpsHuman = await execCli(['ls', '-s', 'ops']);
    expect(lsOpsHuman.code).toBe(0);
    expect(lsOpsHuman.stdout).toContain('[P3]');

    // 6. 非法优先级参数给出 4 级可选值提示
    const badPrio = await execCli(['ls', '--priority', 'critical']);
    expect(badPrio.code).toBe(1);
    expect(badPrio.stderr).toContain('urgent | high | normal | low');
  });

  test('遇 409 VERSION_CONFLICT 清晰展示最新版本、Diff 与最新活快照', async () => {
    // 人类模式：携带过期版本 v1（最新为 v3）
    const conflictHuman = await execCli([
      'update',
      '1',
      '--version',
      '1',
      '--progress',
      '尝试写入过期版本',
    ]);
    expect(conflictHuman.code).toBe(1);
    expect(conflictHuman.stderr).toContain('409 VERSION_CONFLICT');
    expect(conflictHuman.stderr).toContain('期望 v1，当前最新 v3');
    expect(conflictHuman.stderr).toContain('无需兼容旧版 JWT Token');
    expect(conflictHuman.stderr).toContain('--version 3');

    // JSON 模式：输出结构化冲突体供外部 Agent 解析
    const conflictJson = await execCli([
      'cue-task',
      '1',
      '--version',
      '2',
      '--progress',
      '请求验收',
      '--json',
    ]);
    expect(conflictJson.code).toBe(1);
    const parsed = JSON.parse(conflictJson.stderr) as {
      error: {
        status: number;
        code: string;
        details: { expected_version: number; current_version: number; latest_item: ItemWithRelations };
      };
    };
    expect(parsed.error.status).toBe(409);
    expect(parsed.error.code).toBe('VERSION_CONFLICT');
    expect(parsed.error.details.current_version).toBe(3);
    expect(parsed.error.details.latest_item.seq).toBe(1);
  });

  test('自然语言入口支持 --file 先上传后发 command，并处理 clarification 交互确认', async () => {
    const imgPath = join(tempRoot, 'bug-screen.png');
    writeFileSync(imgPath, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));

    const cmdRes = await execCli([
      '修一下登录 500 顺便看图',
      '--focus',
      '1',
      '--file',
      imgPath,
      '--json',
    ]);
    expect(cmdRes.code).toBe(0);
    const reqSent = state.lastCommandBody as {
      text: string;
      attachment_ids: string[];
      focused_item_seq: number;
      source: string;
    };
    expect(reqSent.text).toBe('修一下登录 500 顺便看图');
    expect(reqSent.attachment_ids).toHaveLength(1);
    expect(reqSent.focused_item_seq).toBe(1);
    expect(reqSent.source).toBe('cli');

    // 测试 clarification：用户选择候选 [1] 后直接发送 resolved_action
    state.clarifyMode = true;
    const clarRes = await execCli(['把那个标完成'], {
      promptLine: async () => '1',
    });
    expect(clarRes.code).toBe(0);
    expect(clarRes.stdout).toContain('需要确认目标任务');
    expect(clarRes.stdout).toContain('[1] #1');
    expect(clarRes.stdout).toContain('已根据你的选择直接完成 #1');
    const resolvedSent = state.lastCommandBody as {
      resolved_action: { type: string; target_seq: number; status: string };
    };
    expect(resolvedSent.resolved_action).toEqual({
      type: 'set_status',
      target_seq: 1,
      status: 'done',
    });
  });

  test('upload 上传附件与 download 拉取本地/302 预签名附件（且不向 S3 泄漏 Token）', async () => {
    const sampleFile = join(tempRoot, 'report.txt');
    writeFileSync(sampleFile, 'hello cuedo attachment', 'utf8');

    const upRes = await execCli([
      'upload',
      sampleFile,
      '--item',
      '1',
      '--caption',
      '本地测试日志',
      '--json',
    ]);
    expect(upRes.code).toBe(0);
    const uploaded = JSON.parse(upRes.stdout) as { attachment: Attachment };
    expect(uploaded.attachment.filename).toBe('report.txt');
    expect(uploaded.attachment.caption).toBe('本地测试日志');

    // 下载 local 驱动附件
    const localOut = join(tempRoot, 'dl', 'saved-oauth.png');
    const dlLocal = await execCli([
      'download',
      '01J000000000000000000ATT01',
      '-o',
      localOut,
      '--json',
    ]);
    expect(dlLocal.code).toBe(0);
    expect(readFileSync(localOut, 'utf8')).toBe('PNG_FAKE_BIN');

    // 下载 S3 302 预签名附件：验证文件内容正确且 S3 请求未携带 CueDo Bearer Token
    const s3Out = join(tempRoot, 'dl-s3');
    const dlS3 = await execCli(['download', '01J000000000000000000ATT02', '-o', s3Out, '--json']);
    expect(dlS3.code).toBe(0);
    expect(readFileSync(s3Out, 'utf8')).toBe('S3_TRACE_LINE\n');
    expect(state.presignedAuthHeader).toBeNull();
  });
});

describe('cuedo mcp serve 本地 stdio MCP 代理端到端验证', () => {
  test('暴露全部 5 个 Tool、2 个只读 Resource，并正确返回 409 冲突详情', async () => {
    const cliEntry = join(import.meta.dir, '..', 'src', 'index.ts');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [cliEntry, 'mcp', 'serve'],
      env: {
        ...process.env,
        CUEDO_URL: baseUrl,
        CUEDO_TOKEN: TEST_TOKEN,
        CUEDO_SPACE: 'inbox',
      },
      stderr: 'pipe',
    });

    const mcpClient = new Client({
      name: 'cuedo-cli-test-client',
      version: '0.1.0',
    });

    await mcpClient.connect(transport);
    try {
      // 1. 校验 5 个正交 Tool 名称完整
      const toolsResp = await mcpClient.listTools();
      const toolNames = toolsResp.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        'create_task',
        'cue_task',
        'get_task',
        'list_tasks',
        'update_task',
      ]);

      // 2. list_tasks 省略 space 时聚合全部授权空间（inbox + ops = 3 条活跃任务）
      const listAll = await mcpClient.callTool({
        name: 'list_tasks',
        arguments: {},
      });
      expect(listAll.isError).toBeFalsy();
      const listPayload = JSON.parse(
        (listAll.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { items: Array<{ space_slug: string; seq: number }>; total: number };
      expect(listPayload.total).toBe(3);
      expect(listPayload.items.map((i) => `${i.space_slug}#${i.seq}`).sort()).toEqual([
        'inbox#1',
        'inbox#2',
        'ops#1',
      ]);

      // 3. get_task 获取单条任务活快照
      const got = await mcpClient.callTool({
        name: 'get_task',
        arguments: { space: 'inbox', seq: 1 },
      });
      const gotPayload = JSON.parse(
        (got.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { item: ItemWithRelations; attachments: Attachment[] };
      expect(gotPayload.item.version).toBe(3);
      expect(gotPayload.attachments).toHaveLength(1);

      // 4. create_task + update_task + cue_task 正常闭环（含 high 优先级创建与跨空间排序验证）
      const created = await mcpClient.callTool({
        name: 'create_task',
        arguments: {
          space: 'inbox',
          title: 'MCP 新建高优任务',
          priority: 'high',
          assignee: '@cc',
        },
      });
      const createdPayload = JSON.parse(
        (created.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { item: ItemWithRelations };
      expect(createdPayload.item.seq).toBe(3);
      expect(createdPayload.item.priority).toBe('high');

      // 跨空间 list_tasks 应按 urgent (inbox#1) -> high (inbox#3) -> normal (inbox#2) -> low (ops#1) 排序
      const listSorted = await mcpClient.callTool({
        name: 'list_tasks',
        arguments: {},
      });
      const listSortedPayload = JSON.parse(
        (listSorted.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { items: Array<{ space_slug: string; seq: number; priority: string }> };
      expect(listSortedPayload.items.map((i) => i.priority)).toEqual([
        'urgent',
        'high',
        'normal',
        'low',
      ]);

      const cued = await mcpClient.callTool({
        name: 'cue_task',
        arguments: {
          space: 'inbox',
          seq: 3,
          expected_version: 1,
          progress: 'MCP 实现已完成，请人类验收',
          cue_to: 'zed',
        },
      });
      expect(cued.isError).toBeFalsy();
      const cuedPayload = JSON.parse(
        (cued.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { item: ItemWithRelations; cue_to_handle: string };
      expect(cuedPayload.item.status).toBe('cue');
      expect(cuedPayload.cue_to_handle).toBe('zed');

      // 5. update_task 传入过期 expected_version 返回 isError=true 与 409 Diff
      const conflict = await mcpClient.callTool({
        name: 'update_task',
        arguments: {
          space: 'inbox',
          seq: 1,
          expected_version: 1,
          progress: '过期写入',
        },
      });
      expect(conflict.isError).toBe(true);
      const conflictPayload = JSON.parse(
        (conflict.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as { error: { code: string; details: { current_version: number } } };
      expect(conflictPayload.error.code).toBe('VERSION_CONFLICT');
      expect(conflictPayload.error.details.current_version).toBe(3);

      // 6. 校验 2 个只读 Resource 模板与内容读取
      const templates = await mcpClient.listResourceTemplates();
      const uris = templates.resourceTemplates.map((r) => r.uriTemplate).sort();
      expect(uris).toEqual([
        'cuedo://spaces/{slug}/active',
        'cuedo://spaces/{slug}/tasks/{seq}',
      ]);

      const activeRes = await mcpClient.readResource({
        uri: 'cuedo://spaces/inbox/active',
      });
      const activeText = (activeRes.contents[0] as { text: string }).text;
      expect(activeText).toContain('#1 [doing|@cc|urgent] 修复 OAuth 回调 500');

      const taskRes = await mcpClient.readResource({
        uri: 'cuedo://spaces/inbox/tasks/1',
      });
      const taskText = (taskRes.contents[0] as { text: string }).text;
      expect(taskText).toContain('# #1 修复 OAuth 回调 500');
      expect(taskText).toContain('无需兼容旧版 JWT Token');
    } finally {
      await mcpClient.close();
    }
  });
});
