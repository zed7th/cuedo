// CueDo 本地 stdio MCP 代理服务（完整暴露 V1 规格第 6 节的 5 个 Tool 与 2 个只读 Resource）
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ACTIVE_ITEM_STATUSES,
  MCP_RESOURCE_TEMPLATES,
  McpCreateTaskInputSchema,
  McpCueTaskInputSchema,
  McpGetTaskInputSchema,
  McpListTasksInputSchema,
  McpUpdateTaskInputSchema,
  PRIORITY_WEIGHT,
  buildSpaceActiveResourceUri,
  formatItemCompactLine,
  normalizeHandle,
  parseSeq,
  renderItemSnapshotMarkdown,
  type CreateItemRequest,
  type CueItemRequest,
  type ItemIndexEntry,
  type ItemWithRelations,
  type McpCreateTaskOutput,
  type McpCueTaskOutput,
  type McpGetTaskOutput,
  type McpListTasksOutput,
  type McpUpdateTaskOutput,
  type UpdateItemRequest,
} from '@cuedo/shared';
import { CLI_VERSION, CueDoApiError, type CueDoClient } from './client.ts';

/** 将完整任务实体裁剪为高信噪比紧凑索引项（极省 Agent Token） */
function toItemIndexEntry(item: ItemWithRelations, fallbackSpaceSlug: string): ItemIndexEntry {
  return {
    id: item.id,
    space_id: item.space_id,
    space_slug: item.space_slug ?? fallbackSpaceSlug,
    seq: item.seq,
    title: item.title,
    status: item.status,
    priority: item.priority,
    tags: item.tags,
    assignee_handle: item.assignee?.handle ?? null,
    cue_to_handle: item.cue_to?.handle ?? null,
    parent_seq: item.parent_seq,
    progress: item.snapshot.progress,
    version: item.version,
    due_at: item.due_at,
    updated_at: item.updated_at,
  };
}

/** 构造成功 JSON 工具返回体 */
function okToolResult(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

/** 构造结构化错误工具返回体（特别保留 409 VERSION_CONFLICT 的最新快照与 Diff） */
function errorToolResult(err: unknown) {
  if (err instanceof CueDoApiError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(err.toJson(), null, 2),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(
          {
            error: {
              code: 'MCP_PROXY_ERROR',
              message,
            },
          },
          null,
          2,
        ),
      },
    ],
  };
}

/**
 * 解析写操作 / 单任务读取所需的空间标识：
 * 1. 优先使用 Tool 参数显式传入的 space
 * 2. 其次使用 CLI / 环境变量 / 本地配置中的 defaultSpace
 * 3. 若均未指定，当当前 Token 仅授权 1 个空间时自动定位，否则返回明确错误
 */
async function resolveToolSpace(
  client: CueDoClient,
  explicitSpace?: string,
  defaultSpace?: string,
): Promise<string> {
  return client.resolveSpace(explicitSpace ?? defaultSpace);
}

/** 创建注册好全部 5 个 Tool 与 2 个只读 Resource 的 CueDo McpServer 实例 */
export function createCueDoMcpServer(
  client: CueDoClient,
  defaultSpace?: string,
): McpServer {
  const server = new McpServer(
    {
      name: 'cuedo',
      version: CLI_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    },
  );

  // =========================================================================
  // 5 个正交 Tool：list_tasks / get_task / create_task / update_task / cue_task
  // =========================================================================

  // 1. list_tasks：返回紧凑任务索引；space 省略时聚合当前 Token 有权访问的全部空间
  server.registerTool(
    'list_tasks',
    {
      title: '列出任务索引',
      description:
        '按空间和条件查询紧凑任务索引（默认返回 todo/doing/cue 活跃任务）。省略 space 时聚合当前 Token 有权访问的全部空间。',
      inputSchema: McpListTasksInputSchema,
    },
    async (args) => {
      try {
        const statuses =
          args.statuses && args.statuses.length > 0 ? args.statuses : [...ACTIVE_ITEM_STATUSES];
        const limit = args.limit ?? 30;
        const query = {
          statuses,
          assignee: args.assignee,
          parent_seq: args.parent_seq,
          cue_to: args.cue_to,
          tag: args.tag,
          priority: args.priority,
          keyword: args.keyword,
          limit,
        };

        if (args.space) {
          const res = await client.listItems(args.space, query);
          const entries = res.items.map((item) => toItemIndexEntry(item, args.space!));
          const output: McpListTasksOutput = {
            items: entries,
            total: res.total,
          };
          return okToolResult(output);
        }

        // space 省略：跨全部授权可见空间并行拉取并按优先级 + 最近更新时间排序
        const spaces = await client.listSpaces();
        const perSpaceResults = await Promise.all(
          spaces.map(async (s) => {
            const res = await client.listItems(s.slug, query);
            return {
              total: res.total,
              entries: res.items.map((item) => toItemIndexEntry(item, s.slug)),
            };
          }),
        );

        const merged = perSpaceResults.flatMap((r) => r.entries);
        merged.sort((a, b) => {
          const prioDiff = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
          if (prioDiff !== 0) return prioDiff;
          return b.updated_at.localeCompare(a.updated_at);
        });
        const total = perSpaceResults.reduce((acc, r) => acc + r.total, 0);
        const output: McpListTasksOutput = {
          items: merged.slice(0, limit),
          total,
        };
        return okToolResult(output);
      } catch (err) {
        return errorToolResult(err);
      }
    },
  );

  // 2. get_task：拉取单条任务的纯净活快照、附件摘要、关联 Git Issue 与当前版本号
  server.registerTool(
    'get_task',
    {
      title: '读取任务活快照',
      description:
        '读取指定任务的纯净活快照（body/notes/progress/links/attachments/external_links）及当前乐观锁 version。',
      inputSchema: McpGetTaskInputSchema,
    },
    async (args) => {
      try {
        const space = await resolveToolSpace(client, args.space, defaultSpace);
        const item = await client.getItem(space, args.seq);
        const output: McpGetTaskOutput = {
          space_slug: item.space_slug ?? space,
          item,
          attachments: item.attachments ?? [],
          external_links: item.external_links ?? [],
        };
        return okToolResult(output);
      } catch (err) {
        return errorToolResult(err);
      }
    },
  );

  // 3. create_task：确定性创建任务与初始活快照
  server.registerTool(
    'create_task',
    {
      title: '创建任务',
      description: '在指定空间中创建一条新任务并返回完整活快照与事件 ID。',
      inputSchema: McpCreateTaskInputSchema,
    },
    async (args) => {
      try {
        const space = await resolveToolSpace(client, args.space, defaultSpace);
        const payload: CreateItemRequest = {
          title: args.title,
          body: args.body,
          notes: args.notes,
          priority: args.priority,
          tags: args.tags,
          status: args.status,
          parent_seq: args.parent_seq,
          due_at: args.due_at,
          links: args.links,
          source: 'mcp',
        };
        if (args.assignee !== undefined) {
          payload.assignee_handle =
            args.assignee === null ? null : normalizeHandle(args.assignee);
        }
        if (args.cue_to !== undefined) {
          payload.cue_to_handle = args.cue_to === null ? null : normalizeHandle(args.cue_to);
        }

        const res = await client.createItem(space, payload);
        const output: McpCreateTaskOutput = {
          space_slug: res.item.space_slug ?? space,
          item: res.item,
          event_id: res.event_id,
        };
        return okToolResult(output);
      } catch (err) {
        return errorToolResult(err);
      }
    },
  );

  // 4. update_task：强制 expected_version 乐观锁更新，409 冲突时返回最新快照与增量 Diff
  server.registerTool(
    'update_task',
    {
      title: '增量更新任务（CAS 乐观锁）',
      description:
        '增量更新任务字段与活快照，必须传入 expected_version。若遇 409 VERSION_CONFLICT，先阅读返回的最新快照与 diff 对齐后再重试。',
      inputSchema: McpUpdateTaskInputSchema,
    },
    async (args) => {
      try {
        const space = await resolveToolSpace(client, args.space, defaultSpace);
        const payload: UpdateItemRequest = {
          expected_version: args.expected_version,
          title: args.title,
          status: args.status,
          claim: args.claim,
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
        };
        if (args.assignee !== undefined) {
          if (args.assignee === null) {
            payload.assignee_id = null;
            payload.assignee_handle = null;
          } else {
            payload.assignee_handle = normalizeHandle(args.assignee);
          }
        }
        if (args.cue_to !== undefined) {
          if (args.cue_to === null) {
            payload.cue_to_id = null;
            payload.cue_to_handle = null;
          } else {
            payload.cue_to_handle = normalizeHandle(args.cue_to);
          }
        }

        const res = await client.updateItem(space, args.seq, payload);
        const output: McpUpdateTaskOutput = {
          space_slug: res.item.space_slug ?? space,
          item: res.item,
          event_id: res.event_id,
          diff: res.diff,
        };
        return okToolResult(output);
      } catch (err) {
        return errorToolResult(err);
      }
    },
  );

  // 5. cue_task：AI 干完待验收或遇阻需拍板时的首选一等动作
  server.registerTool(
    'cue_task',
    {
      title: 'Cue 呼叫人类验收或拍板',
      description:
        '将任务推入 cue 状态并写入进展/阻塞原因与产出链接（绝不擅自标 done）。cue_to 省略时默认呼叫任务 creator；强制 expected_version 乐观锁校验。',
      inputSchema: McpCueTaskInputSchema,
    },
    async (args) => {
      try {
        const space = await resolveToolSpace(client, args.space, defaultSpace);
        const payload: CueItemRequest = {
          expected_version: args.expected_version,
          progress: args.progress,
          add_links: args.add_links,
          add_notes: args.add_notes,
          source: 'mcp',
        };
        if (args.cue_to !== undefined) {
          payload.cue_to_handle = args.cue_to === null ? null : normalizeHandle(args.cue_to);
        }

        const res = await client.cueItem(space, args.seq, payload);
        const output: McpCueTaskOutput = {
          space_slug: res.item.space_slug ?? space,
          item: res.item,
          event_id: res.event_id,
          cue_to_handle: res.item.cue_to?.handle ?? null,
        };
        return okToolResult(output);
      } catch (err) {
        return errorToolResult(err);
      }
    },
  );

  // =========================================================================
  // 2 个只读 Resource：
  // - cuedo://spaces/{slug}/active
  // - cuedo://spaces/{slug}/tasks/{seq}
  // =========================================================================

  server.registerResource(
    'space-active',
    new ResourceTemplate(MCP_RESOURCE_TEMPLATES.SPACE_ACTIVE, {
      list: async () => {
        const spaces = await client.listSpaces();
        return {
          resources: spaces.map((s) => ({
            uri: buildSpaceActiveResourceUri(s.slug),
            name: `${s.name} (${s.slug}) 活跃任务`,
            description: `空间 ${s.slug} 下当前活跃（todo/doing/cue）任务的紧凑 Markdown 索引`,
            mimeType: 'text/markdown',
          })),
        };
      },
    }),
    {
      title: '空间活跃任务索引',
      description: '指定 Space 活跃任务（todo/doing/cue）的紧凑单行 Markdown 索引',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const slug = extractTemplateVar(variables.slug);
      if (!slug) {
        throw new Error(`无效的空间 URI: ${uri.href}`);
      }
      const res = await client.listItems(slug, {
        statuses: [...ACTIVE_ITEM_STATUSES],
        limit: 100,
      });
      const lines: string[] = [`# Space \`${slug}\` 活跃任务 (${res.items.length}/${res.total})`, ''];
      if (res.items.length === 0) {
        lines.push('_当前暂无活跃任务。_');
      } else {
        for (const item of res.items) {
          lines.push(
            `- ${formatItemCompactLine({
              seq: item.seq,
              title: item.title,
              status: item.status,
              priority: item.priority,
              tags: item.tags,
              assignee_handle: item.assignee?.handle ?? null,
              cue_to_handle: item.cue_to?.handle ?? null,
              due_at: item.due_at,
            })} (v${item.version})`,
          );
        }
      }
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

  server.registerResource(
    'task-snapshot',
    new ResourceTemplate(MCP_RESOURCE_TEMPLATES.TASK_SNAPSHOT, {
      list: undefined,
    }),
    {
      title: '任务纯净活快照',
      description: '单条任务的纯净 Markdown 活快照（不含聊天水楼与 Event 流水）',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const slug = extractTemplateVar(variables.slug);
      const seqRaw = extractTemplateVar(variables.seq);
      const seq = seqRaw ? parseSeq(seqRaw) : null;
      if (!slug || !seq) {
        throw new Error(`无效的任务 Resource URI: ${uri.href}`);
      }
      const item = await client.getItem(slug, seq);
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

/** 提取 URI 模板变量（兼容 string | string[]） */
function extractTemplateVar(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

/** 启动基于 StdioServerTransport 的本地 MCP 代理服务 */
export async function startMcpStdioServer(
  client: CueDoClient,
  defaultSpace?: string,
): Promise<void> {
  const server = createCueDoMcpServer(client, defaultSpace);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // 严禁写入 stdout（stdout 被 JSON-RPC 独占），仅向 stderr 输出简洁启动状态
  process.stderr.write(
    `[cuedo-mcp] stdio 代理已就绪 -> ${client.baseUrl}${defaultSpace ? ` (默认空间: ${defaultSpace})` : ''}\n`,
  );
}
