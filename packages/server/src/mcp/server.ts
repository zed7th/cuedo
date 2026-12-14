import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  ACTIVE_ITEM_STATUSES,
  MCP_RESOURCE_TEMPLATES,
  McpCreateTaskInputSchema,
  McpCueTaskInputSchema,
  McpGetTaskInputSchema,
  McpListTasksInputSchema,
  McpUpdateTaskInputSchema,
  buildSpaceActiveResourceUri,
  formatItemCompactLine,
  renderItemSnapshotMarkdown,
  type McpCreateTaskOutput,
  type McpCueTaskOutput,
  type McpGetTaskOutput,
  type McpListTasksOutput,
  type McpUpdateTaskOutput,
} from '@cuedo/shared';
import { SERVER_VERSION, type AppContext } from '../context.ts';
import { spaces } from '../db/schema.ts';
import { AppError, Errors } from '../errors.ts';
import {
  resolveAuthFromRequest,
  resolveSpaceOrThrow,
  type AppEnv,
  type AuthIdentity,
} from '../middleware/auth.ts';

/** 将业务异常转换为规范的 MCP Tool 错误结果（完整保留 409 VERSION_CONFLICT 的 latest_item 与 diff） */
function toMcpToolError(err: unknown) {
  if (err instanceof AppError) {
    return {
      isError: true as const,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: {
                code: err.code,
                message: err.message,
                ...(err.details !== undefined ? { details: err.details } : {}),
              },
            },
            null,
            2,
          ),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          { error: { code: 'INTERNAL_ERROR', message } },
          null,
          2,
        ),
      },
    ],
  };
}

/** 构造成功 JSON 文本 + structuredContent 的 MCP Tool 响应 */
function toMcpToolSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
    structuredContent: data,
  };
}

/** 按规格 6.1 解析单空间写/查工具的目标空间（单授权空间允许省略，多授权空间必填） */
function resolveSingleTargetSpace(
  ctx: AppContext,
  auth: AuthIdentity,
  spaceParam?: string,
): typeof spaces.$inferSelect {
  if (spaceParam && spaceParam.trim().length > 0) {
    return resolveSpaceOrThrow(ctx.db, spaceParam, auth).space;
  }

  const allowedIds = Array.from(auth.effectiveSpaceIds);
  if (allowedIds.length === 0) {
    throw Errors.forbiddenSpace('当前凭证没有任何可访问的空间');
  }
  if (allowedIds.length === 1) {
    return resolveSpaceOrThrow(ctx.db, allowedIds[0]!, auth).space;
  }

  const visibleSpaces = ctx.db
    .select({ slug: spaces.slug })
    .from(spaces)
    .where(inArray(spaces.id, allowedIds))
    .all();
  const slugHint = visibleSpaces.map((s) => s.slug).join(', ');
  throw Errors.validation(
    `当前凭证授权了多个空间，必须显式传入 space 参数（可选：${slugHint}）`,
  );
}

/**
 * 为已鉴权的请求主体构造专属 MCP Server 实例（天然绑定该请求的 AuthIdentity 与空间白名单）
 */
export function buildScopedMcpServer(
  ctx: AppContext,
  auth: AuthIdentity,
): McpServer {
  const server = new McpServer(
    {
      name: 'cuedo',
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    },
  );

  // --- Tool 1: list_tasks ---
  server.registerTool(
    'list_tasks',
    {
      title: '列出任务索引',
      description:
        '按空间、状态、负责人、呼叫对象、标签、优先级或关键词检索紧凑任务索引（默认返回 todo/doing/cue 活跃任务）。省略 space 时汇总当前凭证授权的全部空间。',
      inputSchema: McpListTasksInputSchema,
    },
    async (args) => {
      try {
        let targetSpaceIds: string[];
        if (args.space) {
          const { space } = resolveSpaceOrThrow(ctx.db, args.space, auth);
          targetSpaceIds = [space.id];
        } else {
          targetSpaceIds = Array.from(auth.effectiveSpaceIds);
        }

        const statuses =
          args.statuses && args.statuses.length > 0
            ? args.statuses
            : [...ACTIVE_ITEM_STATUSES];

        const { items: list, total } = ctx.itemService.listItems(
          targetSpaceIds,
          auth.actor.id,
          {
            statuses,
            assignee: args.assignee,
            parent_seq: args.parent_seq,
            cue_to: args.cue_to,
            tag: args.tag,
            priority: args.priority,
            keyword: args.keyword,
            limit: args.limit ?? 30,
          },
        );

        const output: McpListTasksOutput = {
          items: ctx.itemService.toIndexEntries(list),
          total,
        };
        return toMcpToolSuccess(output);
      } catch (err) {
        return toMcpToolError(err);
      }
    },
  );

  // --- Tool 2: get_task ---
  server.registerTool(
    'get_task',
    {
      title: '获取任务活快照',
      description:
        '读取单条任务的完整活快照（含 body、notes、progress、links、附件摘要与 caption、关联 Git Issue 与当前 version）。',
      inputSchema: McpGetTaskInputSchema,
    },
    async (args) => {
      try {
        const space = resolveSingleTargetSpace(ctx, auth, args.space);
        const item = ctx.itemService.getItemBySeq(space.id, args.seq);
        const output: McpGetTaskOutput = {
          space_slug: space.slug,
          item,
          attachments: item.attachments ?? [],
          external_links: item.external_links ?? [],
        };
        return toMcpToolSuccess(output);
      } catch (err) {
        return toMcpToolError(err);
      }
    },
  );

  // --- Tool 3: create_task ---
  server.registerTool(
    'create_task',
    {
      title: '创建任务',
      description: '在指定空间内创建新任务并返回完整活快照与短号。',
      inputSchema: McpCreateTaskInputSchema,
    },
    async (args) => {
      try {
        const space = resolveSingleTargetSpace(ctx, auth, args.space);
        const created = ctx.itemService.createItem(
          space,
          auth.actor.id,
          {
            title: args.title,
            body: args.body,
            notes: args.notes,
            priority: args.priority,
            tags: args.tags,
            assignee_handle: args.assignee,
            status: args.status,
            cue_to_handle: args.cue_to,
            parent_seq: args.parent_seq,
            due_at: args.due_at,
            links: args.links,
            source: 'mcp',
          },
          'mcp',
        );

        const output: McpCreateTaskOutput = {
          space_slug: space.slug,
          item: created.item,
          event_id: created.event_id,
        };
        return toMcpToolSuccess(output);
      } catch (err) {
        return toMcpToolError(err);
      }
    },
  );

  // --- Tool 4: update_task（强制 expected_version 乐观锁） ---
  server.registerTool(
    'update_task',
    {
      title: '更新任务（CAS 乐观锁）',
      description:
        '增量更新任务活快照或状态，必须传入 expected_version 防止并发覆写；发生 409 版本冲突时返回最新快照与增量 Diff。',
      inputSchema: McpUpdateTaskInputSchema,
    },
    async (args) => {
      try {
        const space = resolveSingleTargetSpace(ctx, auth, args.space);
        const updated = ctx.itemService.updateItem(
          space,
          args.seq,
          auth.actor.id,
          {
            expected_version: args.expected_version,
            title: args.title,
            status: args.status,
            assignee_handle: args.assignee,
            claim: args.claim,
            cue_to_handle: args.cue_to,
            priority: args.priority,
            body: args.body,
            add_notes: args.add_notes,
            remove_notes: args.remove_notes,
            progress: args.progress,
            add_links: args.add_links,
            remove_link_uris: args.remove_link_uris,
            tags_add: args.tags_add,
            tags_remove: args.tags_remove,
            due_at: args.due_at,
            source: 'mcp',
          },
          'mcp',
        );

        const output: McpUpdateTaskOutput = {
          space_slug: space.slug,
          item: updated.item,
          event_id: updated.event_id,
          diff: updated.diff,
        };
        return toMcpToolSuccess(output);
      } catch (err) {
        return toMcpToolError(err);
      }
    },
  );

  // --- Tool 5: cue_task（一等呼叫动作，强制 expected_version 乐观锁） ---
  server.registerTool(
    'cue_task',
    {
      title: 'Cue 呼叫验收或拍板',
      description:
        '完成工作待验收或遇到阻塞需要人类决策时，将任务推入 cue 状态并附上 progress 说明与产出链接（不擅自标 done），强制校验 expected_version。',
      inputSchema: McpCueTaskInputSchema,
    },
    async (args) => {
      try {
        const space = resolveSingleTargetSpace(ctx, auth, args.space);
        const cued = ctx.itemService.cueItem(
          space,
          args.seq,
          auth.actor.id,
          {
            expected_version: args.expected_version,
            progress: args.progress,
            cue_to_handle: args.cue_to,
            add_links: args.add_links,
            add_notes: args.add_notes,
            source: 'mcp',
          },
          'mcp',
        );

        const output: McpCueTaskOutput = {
          space_slug: space.slug,
          item: cued.item,
          event_id: cued.event_id,
          cue_to_handle: cued.item.cue_to?.handle ?? null,
        };
        return toMcpToolSuccess(output);
      } catch (err) {
        return toMcpToolError(err);
      }
    },
  );

  // --- Resource 1: cuedo://spaces/{slug}/active ---
  server.registerResource(
    'space-active-tasks',
    new ResourceTemplate(MCP_RESOURCE_TEMPLATES.SPACE_ACTIVE, {
      list: async () => {
        const allowedIds = Array.from(auth.effectiveSpaceIds);
        if (allowedIds.length === 0) return { resources: [] };
        const rows = ctx.db
          .select()
          .from(spaces)
          .where(inArray(spaces.id, allowedIds))
          .all();
        return {
          resources: rows.map((sp) => ({
            uri: buildSpaceActiveResourceUri(sp.slug),
            name: `${sp.name} 活跃任务索引`,
            description: `空间 ${sp.slug} 当前 todo/doing/cue 任务紧凑列表`,
            mimeType: 'text/markdown',
          })),
        };
      },
    }),
    {
      title: '空间活跃任务索引',
      description: '指定空间下 todo/doing/cue 任务的紧凑 Markdown 索引',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const slug = String(variables.slug ?? '');
      const { space } = resolveSpaceOrThrow(ctx.db, slug, auth);
      const { items: activeItems } = ctx.itemService.listItems(
        [space.id],
        auth.actor.id,
        { statuses: [...ACTIVE_ITEM_STATUSES], limit: 100 },
      );

      const lines = [
        `# Space: ${space.name} (\`${space.slug}\`) — 活跃任务 (${activeItems.length})`,
        '',
        ...(activeItems.length > 0
          ? activeItems.map(
              (it) =>
                `- ${formatItemCompactLine({
                  seq: it.seq,
                  title: it.title,
                  status: it.status,
                  priority: it.priority,
                  tags: it.tags,
                  assignee_handle: it.assignee?.handle ?? null,
                  cue_to_handle: it.cue_to?.handle ?? null,
                  due_at: it.due_at,
                })}`,
            )
          : ['_当前没有活跃任务_']),
      ];

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: lines.join('\n'),
          },
        ],
      };
    },
  );

  // --- Resource 2: cuedo://spaces/{slug}/tasks/{seq} ---
  server.registerResource(
    'task-living-snapshot',
    new ResourceTemplate(MCP_RESOURCE_TEMPLATES.TASK_SNAPSHOT, {
      list: undefined,
    }),
    {
      title: '任务活快照 Markdown',
      description: '单条任务的纯净人机共读 Markdown 活快照',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const slug = String(variables.slug ?? '');
      const seqNum = Number.parseInt(String(variables.seq ?? ''), 10);
      if (!Number.isInteger(seqNum) || seqNum <= 0) {
        throw Errors.validation('任务短号 seq 必须为正整数');
      }

      const { space } = resolveSpaceOrThrow(ctx.db, slug, auth);
      const item = ctx.itemService.getItemBySeq(space.id, seqNum);
      const markdown = renderItemSnapshotMarkdown(
        {
          seq: item.seq,
          title: item.title,
          status: item.status,
          priority: item.priority,
          tags: item.tags,
          version: item.version,
          snapshot: item.snapshot,
          assignee_handle: item.assignee?.handle ?? null,
          cue_to_handle: item.cue_to?.handle ?? null,
          due_at: item.due_at,
        },
        item.attachments ?? [],
      );

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/markdown',
            text: markdown,
          },
        ],
      };
    },
  );

  return server;
}

/** 补齐简易 HTTP 客户端可能缺失的 Accept 头，确保 curl 与各类 MCP 客户端均可平滑连通 */
function normalizeMcpRequest(rawReq: Request): Request {
  const accept = rawReq.headers.get('accept') ?? '';
  if (
    rawReq.method === 'POST' &&
    (!accept.includes('application/json') || !accept.includes('text/event-stream'))
  ) {
    const headers = new Headers(rawReq.headers);
    headers.set('Accept', 'application/json, text/event-stream');
    return new Request(rawReq.url, {
      method: rawReq.method,
      headers,
      body: rawReq.body,
    });
  }
  return rawReq;
}

/**
 * 挂载 Streamable HTTP MCP 路由（支持 POST / GET / DELETE /mcp，强制 Bearer Token 空间白名单隔离）
 */
export function createMcpRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.all('/mcp', async (c) => {
    const authHeader = c.req.header('authorization');
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      throw Errors.unauthorized('MCP 端点需要提供有效的 Authorization: Bearer Token');
    }

    const identity = resolveAuthFromRequest(
      c.req.raw,
      undefined,
      ctx.db,
      ctx.settings,
    );
    if (!identity || identity.authType !== 'bearer') {
      throw Errors.unauthorized('无效的 MCP Bearer Token');
    }

    // Stateless 模式：每次请求绑定独立鉴权主体，兼顾 curl / SDK / CC / AGY 稳定性与零串号隔离
    if (c.req.method === 'DELETE') {
      return c.json({ ok: true });
    }

    const mcpServer = buildScopedMcpServer(ctx, identity);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    await mcpServer.connect(transport);
    try {
      const normalizedReq = normalizeMcpRequest(c.req.raw);
      return await transport.handleRequest(normalizedReq);
    } finally {
      await transport.close().catch(() => {});
      await mcpServer.close().catch(() => {});
    }
  });

  return app;
}
