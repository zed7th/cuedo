// CueDo CLI 完整命令定义与执行逻辑（人类快捷入口 + Agent JSON 原语 + MCP stdio）
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Command } from 'commander';
import {
  ACTIVE_ITEM_STATUSES,
  CreateItemRequestSchema,
  CueItemRequestSchema,
  ITEM_PRIORITIES,
  ITEM_STATUSES,
  ItemPrioritySchema,
  ItemStatusSchema,
  UpdateItemRequestSchema,
  formatSeq,
  normalizeHandle,
  normalizeTags,
  parseLinkSpec,
  parseSeq,
  type ClarifyAction,
  type CommandRequest,
  type CreateItemRequest,
  type CueItemRequest,
  type ItemLink,
  type ItemPriority,
  type ItemStatus,
  type RouterAction,
  type UpdateItemRequest,
} from '@cuedo/shared';
import { CLI_VERSION, CueDoApiError, CueDoClient } from './client.ts';
import {
  CliConfigError,
  getConfigPath,
  maskToken,
  requireConnectionConfig,
  resolveConfig,
  updateStoredConfig,
  type CliConfigOverrides,
} from './config.ts';
import {
  formatAttachmentUploaded,
  formatBytes,
  formatCommandResponse,
  formatConfigShow,
  formatDiff,
  formatGlobalCue,
  formatItemDetail,
  formatItemsList,
  formatSpaces,
  formatVersionConflict,
  setFormatEnv,
} from './format.ts';
import { startMcpStdioServer } from './mcp.ts';

/** CLI 可注入 IO 通道（便于单元测试捕获输出而不污染全局流） */
export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  /** 交互式澄清选择提示（测试可覆写，默认非 TTY 返回 null） */
  promptLine?: (question: string) => Promise<string | null>;
}

/** 命令行校验失败异常 */
export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

/** 多值重复参数收集器（支持 --note a --note b） */
function collectString(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** 多值且支持逗号拆分的收集器（如 --status todo,doing --status cue） */
function collectCommaSeparated(value: string, previous: string[]): string[] {
  const parts = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...previous, ...parts];
}

/** 为子命令挂载公共连接与输出选项 */
function withCommonOptions(cmd: Command): Command {
  return cmd
    .option('--url <url>', '覆盖 CueDo 服务端地址（优先级高于环境变量与配置文件）')
    .option('--token <token>', '覆盖 API Token（优先级高于环境变量与配置文件）')
    .option('-s, --space <slug>', '目标空间 slug 或 ID')
    .option('--json', '以机器友好 JSON 格式输出结果');
}

/** 从当前命令与根命令合并公共配置覆盖项 */
function extractCommonOpts(cmd: Command): CliConfigOverrides & { json: boolean } {
  const merged = cmd.optsWithGlobals<Record<string, unknown>>();
  return {
    url: typeof merged.url === 'string' ? merged.url : undefined,
    token: typeof merged.token === 'string' ? merged.token : undefined,
    space: typeof merged.space === 'string' ? merged.space : undefined,
    json: Boolean(merged.json),
  };
}

/** 解析并校验必需的正整数任务短号（支持 42 或 #42） */
function requireSeq(raw: string, label = '任务短号'): number {
  const seq = parseSeq(raw);
  if (!seq) {
    throw new CliUsageError(`无效的${label}: "${raw}"（应为正整数，如 42 或 #42）`);
  }
  return seq;
}

/** 解析并校验正整数版本号 */
function requireVersion(raw: string): number {
  const trimmed = raw.trim().replace(/^v/i, '');
  if (!/^\d+$/.test(trimmed)) {
    throw new CliUsageError(`无效的版本号 --version "${raw}"（应为正整数，如 2）`);
  }
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new CliUsageError(`版本号必须为正整数，收到: "${raw}"`);
  }
  return num;
}

/** 解析优先级枚举 */
function parsePriorityOpt(raw: string): ItemPriority {
  const parsed = ItemPrioritySchema.safeParse(raw.trim().toLowerCase());
  if (!parsed.success) {
    throw new CliUsageError(
      `无效的优先级 "${raw}"，可选值：${ITEM_PRIORITIES.join(' | ')}`,
    );
  }
  return parsed.data;
}

/** 解析单个任务状态枚举 */
function parseStatusOpt(raw: string): ItemStatus {
  const parsed = ItemStatusSchema.safeParse(raw.trim().toLowerCase());
  if (!parsed.success) {
    throw new CliUsageError(`无效的状态 "${raw}"，可选值：${ITEM_STATUSES.join(' | ')}`);
  }
  return parsed.data;
}

/** 解析并规范化截止日期（支持完整 ISO 8601、YYYY-MM-DD 简写，或 none/空串清空） */
function parseDueOpt(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:59.000Z`;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    throw new CliUsageError(
      `无效的截止时间 "${raw}"（请使用 YYYY-MM-DD 或 ISO 8601 格式，如 2026-12-31T18:00:00Z）`,
    );
  }
  return date.toISOString();
}

/** 解析多个链接参数（kind:uri 或 URL/路径） */
function parseLinksOpt(specs: string[]): ItemLink[] {
  const links: ItemLink[] = [];
  for (const spec of specs) {
    const parsed = parseLinkSpec(spec);
    if (!parsed) {
      throw new CliUsageError(
        `无效的链接参数 "${spec}"（格式示例：pr:https://github.com/... 或 commit:abc1234）`,
      );
    }
    links.push(parsed);
  }
  return links;
}

/** 解析可清空的 handle 参数（传入 "" / "none" / "null" 表示清空） */
function parseNullableHandle(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'none' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  return normalizeHandle(trimmed);
}

/** 将 CLI 执行错误按 JSON 或人类友好格式输出到 stderr */
function renderCliError(err: unknown, jsonMode: boolean, io: CliIo): void {
  if (jsonMode) {
    if (err instanceof CueDoApiError) {
      io.stderr(`${JSON.stringify(err.toJson(), null, 2)}\n`);
      return;
    }
    const code =
      err instanceof CliConfigError
        ? 'CONFIG_ERROR'
        : err instanceof CliUsageError
          ? 'USAGE_ERROR'
          : 'CLI_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    io.stderr(`${JSON.stringify({ error: { code, message } }, null, 2)}\n`);
    return;
  }

  if (err instanceof CueDoApiError) {
    if (err.status === 409 && err.code === 'VERSION_CONFLICT') {
      io.stderr(`${formatVersionConflict(err)}\n`);
      return;
    }
    io.stderr(`错误 [${err.status} ${err.code}]: ${err.message}\n`);
    return;
  }

  const message = err instanceof Error ? err.message : String(err);
  io.stderr(`错误: ${message}\n`);
}

/** 默认终端单行输入提示（仅在交互式 TTY 下启用，防止管道或 Agent 调用卡死） */
async function defaultPromptLine(question: string): Promise<string | null> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    return null;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/** 根据用户选择的候选序号构造无状态 resolved_action（零二次 LLM 调用） */
function buildResolvedActionFromClarification(
  clar: ClarifyAction,
  choiceIndex: number,
): RouterAction | null {
  if (choiceIndex >= 1 && choiceIndex <= clar.candidates.length) {
    const selected = clar.candidates[choiceIndex - 1];
    if (!selected) return null;
    if (clar.pending_action.type === 'update') {
      return {
        ...clar.pending_action,
        target_seq: selected.seq,
      };
    }
    if (clar.pending_action.type === 'set_status') {
      return {
        ...clar.pending_action,
        target_seq: selected.seq,
      };
    }
    return clar.pending_action;
  }
  if (clar.allow_create_new && choiceIndex === clar.candidates.length + 1) {
    if (clar.fallback_create_action) {
      return clar.fallback_create_action;
    }
    if (clar.pending_action.type === 'create') {
      return clar.pending_action;
    }
  }
  return null;
}

/** 构造完整 CueDo CLI Commander 程序实例 */
export function createProgram(io: CliIo): Command {
  const env = io.env ?? process.env;
  const promptLine = io.promptLine ?? defaultPromptLine;

  /** 根据当前命令的公共参数构造已鉴权客户端与默认空间 */
  const createClientContext = (cmd: Command) => {
    const common = extractCommonOpts(cmd);
    const resolved = resolveConfig(common, env);
    const conn = requireConnectionConfig(resolved);
    const client = new CueDoClient({
      baseUrl: conn.url,
      token: conn.token,
      fetchImpl: io.fetchImpl,
    });
    return { client, common, resolved, defaultSpace: conn.space };
  };

  /** 输出 JSON 结果的快捷方法 */
  const printJson = (data: unknown) => {
    io.stdout(`${JSON.stringify(data, null, 2)}\n`);
  };

  const program = new Command();

  program
    .name('cuedo')
    .description('CueDo CLI — 对话式 Todo、Nano 看板原语与 AI-Native MCP stdio 代理')
    // 使用 -V / --cli-version 避免占用子命令 update/cue-task/done 的 --version <n> 乐观锁参数
    .version(CLI_VERSION, '-V, --cli-version', '显示 CLI 版本号')
    .argument('[text...]', '自然语言快捷指令（直连无状态决策模型）')
    .option('--url <url>', '覆盖 CueDo 服务端地址')
    .option('--token <token>', '覆盖 API Token')
    .option('-s, --space <slug>', '目标空间 slug 或 ID')
    .option('--focus <seq>', '当前聚焦的任务短号（辅助消除自然语言指代歧义）')
    .option('--file <path>', '附带本地文件/截图（可重复指定，先上传后发送指令）', collectString, [])
    .option('--json', '以机器友好 JSON 格式输出结果')
    .action(async (textParts: string[], opts: Record<string, unknown>, cmd: Command) => {
      const files = (opts.file as string[]) ?? [];
      const text = textParts.join(' ').trim();

      // 无自然语言文本且无附件时输出帮助信息
      if (!text && files.length === 0) {
        io.stdout(program.helpInformation());
        return;
      }

      const { client, common, defaultSpace } = createClientContext(cmd);
      const space = await client.resolveSpace(defaultSpace);
      const focusRaw = typeof opts.focus === 'string' ? opts.focus : undefined;
      const focusedSeq = focusRaw ? requireSeq(focusRaw, '聚焦任务短号') : undefined;

      // 若携带本地文件，先逐个上传到目标空间拿到 attachment_ids
      const attachmentIds: string[] = [];
      for (const filePath of files) {
        const uploaded = await client.uploadAttachment(space, filePath, {
          itemSeq: focusedSeq,
        });
        attachmentIds.push(uploaded.id);
      }

      const reqBody: CommandRequest = {
        ...(text ? { text } : {}),
        ...(attachmentIds.length > 0 ? { attachment_ids: attachmentIds } : {}),
        ...(focusedSeq !== undefined ? { focused_item_seq: focusedSeq } : {}),
        source: 'cli',
      };

      const res = await client.sendCommand(space, reqBody);

      if (common.json) {
        printJson(res);
        return;
      }

      io.stdout(`${formatCommandResponse(res, space)}\n`);

      // 若命中指代模糊澄清卡片：交互式 TTY 支持直接敲序号发送 resolved_action 落库
      if (res.clarification) {
        const clar = res.clarification;
        const maxChoice = clar.candidates.length + (clar.allow_create_new ? 1 : 0);
        const answer = await promptLine(
          `请输入编号确认 [1-${maxChoice}]（直接回车取消）: `,
        );

        if (answer === null) {
          // 非交互终端给出明确的快捷重发提示
          const sample = clar.candidates[0];
          if (sample) {
            io.stdout(
              `提示：非交互终端未自动确认，可直接指定任务号重试，例如：cuedo -s ${space} "${formatSeq(sample.seq)} ${text}"\n`,
            );
          }
          return;
        }

        const trimmedAns = answer.trim();
        if (!trimmedAns) {
          io.stdout('已取消。\n');
          return;
        }
        const picked = Number.parseInt(trimmedAns, 10);
        const resolvedAction = buildResolvedActionFromClarification(clar, picked);
        if (!resolvedAction) {
          throw new CliUsageError(`无效的候选编号 "${trimmedAns}"（有效范围 1-${maxChoice}）`);
        }

        const confirmed = await client.sendCommand(space, {
          resolved_action: resolvedAction,
          source: 'cli',
        });
        io.stdout(`${formatCommandResponse(confirmed, space)}\n`);
      }
    });

  // =========================================================================
  // 1. cuedo config set / show
  // =========================================================================
  const configCmd = program.command('config').description('管理本地 CLI 配置 (~/.config/cuedo/config.json)');

  configCmd
    .command('set')
    .description('保存默认服务端 URL、API Token 或默认空间（配置文件权限自动设为 0600）')
    .option('--url <url>', 'CueDo 服务端地址（传入空串可清除）')
    .option('--token <token>', 'API Token（传入空串可清除）')
    .option('-s, --space <slug>', '默认空间 slug（传入空串可清除）')
    .option('--json', '以机器友好 JSON 格式输出结果')
    .action((_opts: Record<string, unknown>, cmd: Command) => {
      const merged = cmd.optsWithGlobals<Record<string, unknown>>();
      const url = typeof merged.url === 'string' ? merged.url : undefined;
      const token = typeof merged.token === 'string' ? merged.token : undefined;
      const space = typeof merged.space === 'string' ? merged.space : undefined;
      const json = Boolean(merged.json);

      if (url === undefined && token === undefined && space === undefined) {
        throw new CliUsageError(
          '请至少指定一个配置项：--url <url>、--token <token> 或 --space <slug>',
        );
      }

      const configPath = getConfigPath(env);
      const updated = updateStoredConfig({ url, token, space }, configPath);

      if (json) {
        printJson({
          config_path: configPath,
          url: updated.url ?? null,
          token: maskToken(updated.token),
          has_token: Boolean(updated.token),
          space: updated.space ?? null,
        });
        return;
      }

      io.stdout(`配置已保存至 ${configPath}（权限 0600）\n`);
      io.stdout(`${formatConfigShow(resolveConfig({}, env))}\n`);
    });

  withCommonOptions(
    configCmd
      .command('show')
      .description('显示当前生效配置（按 CLI flags > 环境变量 > 配置文件 合并，Token 自动脱敏）'),
  ).action((_opts: Record<string, unknown>, cmd: Command) => {
    const common = extractCommonOpts(cmd);
    const resolved = resolveConfig(common, env);

    if (common.json) {
      printJson({
        config_path: resolved.configPath,
        url: resolved.url ?? null,
        token: maskToken(resolved.token),
        has_token: Boolean(resolved.token),
        space: resolved.space ?? null,
        sources: resolved.sources,
      });
      return;
    }

    io.stdout(`${formatConfigShow(resolved)}\n`);
  });

  // =========================================================================
  // 2. cuedo spaces
  // =========================================================================
  withCommonOptions(program.command('spaces').description('列出当前凭证有权访问的所有空间')).action(
    async (_opts: Record<string, unknown>, cmd: Command) => {
      const { client, common } = createClientContext(cmd);
      const spaces = await client.listSpaces();

      if (common.json) {
        printJson({ spaces });
        return;
      }
      io.stdout(`${formatSpaces(spaces)}\n`);
    },
  );

  // =========================================================================
  // 3. cuedo cue（全局 ⚡ Cue 我的 聚合）
  // =========================================================================
  withCommonOptions(
    program.command('cue').description('查看全局 ⚡ Cue 我的（跨所有可见空间汇总 cue 与 doing 任务）'),
  ).action(async (_opts: Record<string, unknown>, cmd: Command) => {
    const { client, common } = createClientContext(cmd);
    const res = await client.getGlobalCue();

    if (common.json) {
      printJson(res);
      return;
    }
    io.stdout(`${formatGlobalCue(res)}\n`);
  });

  // =========================================================================
  // 4. cuedo ls
  // =========================================================================
  withCommonOptions(
    program
      .command('ls')
      .description('列出空间内的任务（默认显示 todo/doing/cue 活跃任务）')
      .option(
        '--status <statuses>',
        '按状态筛选（逗号分隔或重复指定，如 todo,doing）',
        collectCommaSeparated,
        [],
      )
      .option('--assignee <handle>', '按负责人 handle 筛选（支持 me / unassigned）')
      .option('--mine', '仅看指派给我的任务（等价于 --assignee me）')
      .option('--cue-to <handle>', '按 Cue 呼叫目标 handle 筛选（支持 me）')
      .option('--tag <tag>', '按标签筛选')
      .option('--parent <seq>', '仅列出此任务的直接子任务')
      .option('--priority <priority>', '按优先级筛选 (urgent|high|normal|low)')
      .option('--keyword <keyword>', '按标题/正文关键词搜索')
      .option('--all', '包含 done 与 canceled 在内的全部状态')
      .option('--limit <n>', '最大返回条数 (1-200)'),
  ).action(async (opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);

    const rawStatuses = (opts.status as string[]) ?? [];
    const showAll = Boolean(opts.all);
    let statuses: ItemStatus[] | undefined;

    if (rawStatuses.length > 0) {
      statuses = rawStatuses.map(parseStatusOpt);
    } else if (showAll) {
      statuses = [...ITEM_STATUSES];
    } else {
      statuses = [...ACTIVE_ITEM_STATUSES];
    }

    const assignee =
      typeof opts.assignee === 'string'
        ? opts.assignee.trim().replace(/^@+/, '')
        : opts.mine
          ? 'me'
          : undefined;
    const cueTo =
      typeof opts.cueTo === 'string' ? opts.cueTo.trim().replace(/^@+/, '') : undefined;
    const tag = typeof opts.tag === 'string' ? opts.tag.trim().replace(/^#+/, '') : undefined;
    const priority =
      typeof opts.priority === 'string' ? parsePriorityOpt(opts.priority) : undefined;
    const keyword = typeof opts.keyword === 'string' ? opts.keyword.trim() : undefined;

    let limit: number | undefined;
    if (typeof opts.limit === 'string') {
      const parsedLimit = Number.parseInt(opts.limit, 10);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
        throw new CliUsageError('--limit 必须为 1 到 200 之间的整数');
      }
      limit = parsedLimit;
    }

    const res = await client.listItems(space, {
      statuses,
      assignee,
      cue_to: cueTo,
      parent_seq: typeof opts.parent === 'string' ? requireSeq(opts.parent, '父任务短号') : undefined,
      tag,
      priority,
      keyword,
      include_canceled: showAll || statuses.includes('canceled'),
      limit,
    });

    if (common.json) {
      printJson({ space, items: res.items, total: res.total });
      return;
    }

    io.stdout(`${formatItemsList(res.items, res.total, space)}\n`);
  });

  // =========================================================================
  // 5. cuedo show <seq> [--events]
  // =========================================================================
  withCommonOptions(
    program
      .command('show <seq>')
      .description('展示任务纯净活快照 Markdown（可选附带默认折叠的审计流水）')
      .option('--events', '同时拉取并展示审计事件流水'),
  ).action(async (seqArg: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);
    const seq = requireSeq(seqArg);
    const includeEvents = Boolean(opts.events);

    const [item, events] = await Promise.all([
      client.getItem(space, seq),
      includeEvents ? client.getItemEvents(space, seq) : Promise.resolve(undefined),
    ]);

    if (common.json) {
      printJson({
        space_slug: item.space_slug ?? space,
        item,
        ...(events !== undefined ? { events } : {}),
      });
      return;
    }

    io.stdout(`${formatItemDetail(item, events)}\n`);
  });

  // =========================================================================
  // 6. cuedo get <seq>（确定性原语，与 MCP get_task 对等）
  // =========================================================================
  withCommonOptions(
    program.command('get <seq>').description('确定性读取单条任务完整数据（与 MCP get_task 1:1 对等）'),
  ).action(async (seqArg: string, _opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);
    const seq = requireSeq(seqArg);
    const item = await client.getItem(space, seq);

    if (common.json) {
      printJson({
        space_slug: item.space_slug ?? space,
        item,
        attachments: item.attachments ?? [],
        external_links: item.external_links ?? [],
      });
      return;
    }

    io.stdout(`${formatItemDetail(item)}\n`);
  });

  // =========================================================================
  // 7. cuedo create <title>
  // =========================================================================
  withCommonOptions(
    program
      .command('create <title>')
      .description('确定性创建新任务')
      .option('--body <text>', '任务背景与目标正文')
      .option('--note <text>', '约束或验收要点（可重复指定）', collectString, [])
      .option('--priority <priority>', '优先级 (urgent|high|normal|low)')
      .option('--tag <tag>', '标签（可重复指定或逗号分隔）', collectCommaSeparated, [])
      .option('--assignee <handle>', '负责人 handle（如 @cc 或 cc）')
      .option('--status <status>', '初始状态 (todo|doing|cue|done)')
      .option('--cue-to <handle>', '当状态为 cue 时的呼叫对象 handle')
      .option('--parent <seq>', '父任务短号')
      .option('--due <datetime>', '截止时间 (YYYY-MM-DD 或 ISO 8601)')
      .option('--link <kind:uri>', '关联产出链接（可重复指定，如 pr:https://...）', collectString, []),
  ).action(async (title: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);

    const statusRaw = typeof opts.status === 'string' ? parseStatusOpt(opts.status) : undefined;
    if (statusRaw === 'canceled') {
      throw new CliUsageError('新建任务状态不能直接设为 canceled（可选 todo | doing | cue | done）');
    }

    const notes = ((opts.note as string[]) ?? []).map((n) => n.trim()).filter(Boolean);
    const rawTags = (opts.tag as string[]) ?? [];
    const tags = rawTags.length > 0 ? normalizeTags(rawTags) : undefined;
    const rawLinks = (opts.link as string[]) ?? [];
    const links = rawLinks.length > 0 ? parseLinksOpt(rawLinks) : undefined;

    const payload: CreateItemRequest = {
      title: title.trim(),
      ...(typeof opts.body === 'string' ? { body: opts.body } : {}),
      ...(notes.length > 0 ? { notes } : {}),
      ...(typeof opts.priority === 'string' ? { priority: parsePriorityOpt(opts.priority) } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(typeof opts.assignee === 'string'
        ? { assignee_handle: parseNullableHandle(opts.assignee) }
        : {}),
      ...(statusRaw ? { status: statusRaw } : {}),
      ...(typeof opts.cueTo === 'string'
        ? { cue_to_handle: parseNullableHandle(opts.cueTo) }
        : {}),
      ...(typeof opts.parent === 'string' ? { parent_seq: requireSeq(opts.parent, '父任务短号') } : {}),
      ...(typeof opts.due === 'string' ? { due_at: parseDueOpt(opts.due) } : {}),
      ...(links ? { links } : {}),
      source: 'cli',
    };

    const validated = CreateItemRequestSchema.safeParse(payload);
    if (!validated.success) {
      throw new CliUsageError(validated.error.issues.map((i) => i.message).join('; '));
    }

    const res = await client.createItem(space, validated.data);

    if (common.json) {
      printJson({
        space_slug: res.item.space_slug ?? space,
        item: res.item,
        event_id: res.event_id,
      });
      return;
    }

    io.stdout(
      `已创建任务 ${formatSeq(res.item.seq)} (v${res.item.version}): ${res.item.title}\n`,
    );
  });

  // =========================================================================
  // 8. cuedo update <seq> --version <n>
  // =========================================================================
  withCommonOptions(
    program
      .command('update <seq>')
      .description('确定性增量更新任务（强制 --version 乐观锁校验）')
      .requiredOption('--version <n>', '期望乐观锁版本号（必须与最新读取的 item.version 一致）')
      .option('--title <title>', '更新标题')
      .option('--status <status>', '变更状态 (todo|doing|cue|done|canceled)')
      .option('--claim', '认领给自己并将 todo 自动切为 doing')
      .option('--assignee <handle>', '指派负责人 handle（传 none 清空）')
      .option('--cue-to <handle>', '设置 Cue 呼叫对象 handle（传 none 清空）')
      .option('--priority <priority>', '变更优先级 (urgent|high|normal|low)')
      .option('--body <text>', '替换活快照正文 body')
      .option('--add-note <text>', '追加一条约束/验收要点（可重复指定）', collectString, [])
      .option('--remove-note <text>', '移除一条约束/验收要点（可重复指定）', collectString, [])
      .option('--progress <text>', '更新一句话当前进展（传空串清空）')
      .option('--add-link <kind:uri>', '追加产出链接（可重复指定）', collectString, [])
      .option('--remove-link <uri>', '按 URI 移除产出链接（可重复指定）', collectString, [])
      .option('--tag-add <tag>', '添加标签（可重复或逗号分隔）', collectCommaSeparated, [])
      .option('--tag-remove <tag>', '移除标签（可重复或逗号分隔）', collectCommaSeparated, [])
      .option('--due <datetime>', '设置截止时间（YYYY-MM-DD / ISO 8601，传 none 清空）'),
  ).action(async (seqArg: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);
    const seq = requireSeq(seqArg);
    const expectedVersion = requireVersion(String(opts.version));

    const addNotes = ((opts.addNote as string[]) ?? []).map((s) => s.trim()).filter(Boolean);
    const removeNotes = ((opts.removeNote as string[]) ?? []).map((s) => s.trim()).filter(Boolean);
    const addLinksRaw = (opts.addLink as string[]) ?? [];
    const removeLinkUris = ((opts.removeLink as string[]) ?? []).map((s) => s.trim()).filter(Boolean);
    const tagsAdd = normalizeTags((opts.tagAdd as string[]) ?? []);
    const tagsRemove = normalizeTags((opts.tagRemove as string[]) ?? []);

    const payload: UpdateItemRequest = {
      expected_version: expectedVersion,
      source: 'cli',
    };

    if (typeof opts.title === 'string') payload.title = opts.title.trim();
    if (typeof opts.status === 'string') payload.status = parseStatusOpt(opts.status);
    if (opts.claim) payload.claim = true;
    if (typeof opts.assignee === 'string') {
      const parsedHandle = parseNullableHandle(opts.assignee);
      if (parsedHandle === null) {
        payload.assignee_id = null;
        payload.assignee_handle = null;
      } else {
        payload.assignee_handle = parsedHandle;
      }
    }
    if (typeof opts.cueTo === 'string') {
      const parsedCue = parseNullableHandle(opts.cueTo);
      if (parsedCue === null) {
        payload.cue_to_id = null;
        payload.cue_to_handle = null;
      } else {
        payload.cue_to_handle = parsedCue;
      }
    }
    if (typeof opts.priority === 'string') payload.priority = parsePriorityOpt(opts.priority);
    if (typeof opts.body === 'string') payload.body = opts.body;
    if (addNotes.length > 0) payload.add_notes = addNotes;
    if (removeNotes.length > 0) payload.remove_notes = removeNotes;
    if (typeof opts.progress === 'string') {
      payload.progress = opts.progress.trim() === '' ? null : opts.progress.trim();
    }
    if (addLinksRaw.length > 0) payload.add_links = parseLinksOpt(addLinksRaw);
    if (removeLinkUris.length > 0) payload.remove_link_uris = removeLinkUris;
    if (tagsAdd.length > 0) payload.tags_add = tagsAdd;
    if (tagsRemove.length > 0) payload.tags_remove = tagsRemove;
    if (typeof opts.due === 'string') payload.due_at = parseDueOpt(opts.due);

    // 校验除 expected_version/source 外至少提供了一项变更
    const mutationKeys = Object.keys(payload).filter(
      (k) => k !== 'expected_version' && k !== 'source',
    );
    if (mutationKeys.length === 0) {
      throw new CliUsageError(
        '请至少指定一个要更新的字段（如 --status、--claim、--progress、--add-note 等）',
      );
    }

    const validated = UpdateItemRequestSchema.safeParse(payload);
    if (!validated.success) {
      throw new CliUsageError(validated.error.issues.map((i) => i.message).join('; '));
    }

    const res = await client.updateItem(space, seq, validated.data);

    if (common.json) {
      printJson({
        space_slug: res.item.space_slug ?? space,
        item: res.item,
        event_id: res.event_id,
        diff: res.diff,
      });
      return;
    }

    io.stdout(`已更新 ${formatSeq(res.item.seq)} → v${res.item.version} [${res.item.status}]\n`);
    if (Object.keys(res.diff).length > 0) {
      io.stdout(`${formatDiff(res.diff)}\n`);
    }
  });

  // =========================================================================
  // 9. cuedo cue-task <seq> --version <n> --progress "..."
  // =========================================================================
  withCommonOptions(
    program
      .command('cue-task <seq>')
      .description('将任务推入 cue 状态并呼叫人类验收或拍板（外部 Agent 干完/遇阻首选）')
      .requiredOption('--version <n>', '期望乐观锁版本号')
      .requiredOption('--progress <text>', '呼叫原因、验收要点、产出摘要或阻塞问题')
      .option('--cue-to <handle>', '呼叫对象 handle（省略默认呼叫任务 creator）')
      .option('--add-link <kind:uri>', '附带产出链接（如 pr:https://...，可重复）', collectString, [])
      .option('--add-note <text>', '追加补充说明/约束（可重复）', collectString, []),
  ).action(async (seqArg: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);
    const seq = requireSeq(seqArg);
    const expectedVersion = requireVersion(String(opts.version));
    const progress = String(opts.progress ?? '').trim();
    if (!progress) {
      throw new CliUsageError('--progress 不能为空，请写清验收要点或待拍板问题');
    }

    const addLinksRaw = (opts.addLink as string[]) ?? [];
    const addNotes = ((opts.addNote as string[]) ?? []).map((s) => s.trim()).filter(Boolean);

    const payload: CueItemRequest = {
      expected_version: expectedVersion,
      progress,
      ...(typeof opts.cueTo === 'string'
        ? { cue_to_handle: parseNullableHandle(opts.cueTo) }
        : {}),
      ...(addLinksRaw.length > 0 ? { add_links: parseLinksOpt(addLinksRaw) } : {}),
      ...(addNotes.length > 0 ? { add_notes: addNotes } : {}),
      source: 'cli',
    };

    const validated = CueItemRequestSchema.safeParse(payload);
    if (!validated.success) {
      throw new CliUsageError(validated.error.issues.map((i) => i.message).join('; '));
    }

    const res = await client.cueItem(space, seq, validated.data);

    if (common.json) {
      printJson({
        space_slug: res.item.space_slug ?? space,
        item: res.item,
        event_id: res.event_id,
        cue_to_handle: res.item.cue_to?.handle ?? null,
      });
      return;
    }

    const target = res.item.cue_to ? ` → @${res.item.cue_to.handle}` : '';
    io.stdout(
      `⚡ 已将 ${formatSeq(res.item.seq)} (v${res.item.version}) 推入 cue${target}\n  ↳ ${res.item.snapshot.progress ?? progress}\n`,
    );
  });

  // =========================================================================
  // 10. cuedo done <seq> --version <n>
  // =========================================================================
  withCommonOptions(
    program
      .command('done <seq>')
      .description('将任务标记为已完成 done（强制 --version 乐观锁校验）')
      .requiredOption('--version <n>', '期望乐观锁版本号')
      .option('--progress <text>', '可选完成摘要')
      .option('--add-link <kind:uri>', '可选附带最终产出链接（可重复）', collectString, []),
  ).action(async (seqArg: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);
    const seq = requireSeq(seqArg);
    const expectedVersion = requireVersion(String(opts.version));
    const addLinksRaw = (opts.addLink as string[]) ?? [];

    const payload: UpdateItemRequest = {
      expected_version: expectedVersion,
      status: 'done',
      ...(typeof opts.progress === 'string' && opts.progress.trim()
        ? { progress: opts.progress.trim() }
        : {}),
      ...(addLinksRaw.length > 0 ? { add_links: parseLinksOpt(addLinksRaw) } : {}),
      source: 'cli',
    };

    const res = await client.updateItem(space, seq, payload);

    if (common.json) {
      printJson({
        space_slug: res.item.space_slug ?? space,
        item: res.item,
        event_id: res.event_id,
        diff: res.diff,
      });
      return;
    }

    io.stdout(`✓ 任务 ${formatSeq(res.item.seq)} (v${res.item.version}) 已标记为 done。\n`);
  });

  // =========================================================================
  // 11. cuedo undo [seq] [--event-id <id>]
  // =========================================================================
  withCommonOptions(
    program
      .command('undo [seq]')
      .description('一键撤销空间或指定任务的最近一次可回滚变更')
      .option('--event-id <id>', '精确指定要撤销的审计事件 ID'),
  ).action(async (seqArg: string | undefined, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);

    const targetSeq = seqArg ? requireSeq(seqArg) : undefined;
    const eventId = typeof opts.eventId === 'string' ? opts.eventId.trim() : undefined;

    const res = await client.undo(space, {
      ...(targetSeq !== undefined ? { target_seq: targetSeq } : {}),
      ...(eventId ? { event_id: eventId } : {}),
    });

    if (common.json) {
      printJson(res);
      return;
    }

    io.stdout(
      `已撤销事件 ${res.reverted_event_id}，任务 ${formatSeq(res.item.seq)} 已恢复至 v${res.item.version} [${res.item.status}]。\n`,
    );
  });

  // =========================================================================
  // 12. cuedo upload <filepath> [--item <seq>] [--caption "..."]
  // =========================================================================
  withCommonOptions(
    program
      .command('upload <filepath>')
      .description('上传本地文件或截图到空间附件存储（可选绑定至指定任务）')
      .option('--item <seq>', '直接绑定到的任务短号')
      .option('--caption <text>', '附件说明或摘要'),
  ).action(async (filepath: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common, defaultSpace } = createClientContext(cmd);
    const space = await client.resolveSpace(defaultSpace);
    const itemSeq =
      typeof opts.item === 'string' ? requireSeq(opts.item, '关联任务短号') : undefined;
    const caption = typeof opts.caption === 'string' ? opts.caption : undefined;

    const attachment = await client.uploadAttachment(space, filepath, {
      itemSeq,
      caption,
    });

    if (common.json) {
      printJson({ attachment });
      return;
    }

    io.stdout(`${formatAttachmentUploaded(attachment)}\n`);
  });

  // =========================================================================
  // 13. cuedo download <attachmentId> [-o <filepath>]
  // =========================================================================
  withCommonOptions(
    program
      .command('download <attachmentId>')
      .description('按附件 ID 下载任务截图或文件到本地（供人类或外部 Agent 按需查看）')
      .option('-o, --output <filepath>', '保存目标路径或目录（默认保存至当前目录并使用原文件名）'),
  ).action(async (attachmentId: string, opts: Record<string, unknown>, cmd: Command) => {
    const { client, common } = createClientContext(cmd);
    const downloaded = await client.downloadAttachment(attachmentId.trim());

    const outputOpt = typeof opts.output === 'string' ? opts.output.trim() : undefined;
    let targetPath: string;
    if (!outputOpt) {
      targetPath = resolve(process.cwd(), downloaded.filename);
    } else {
      const resolvedOut = resolve(process.cwd(), outputOpt);
      if (existsSync(resolvedOut) && statSync(resolvedOut).isDirectory()) {
        targetPath = join(resolvedOut, downloaded.filename);
      } else {
        targetPath = resolvedOut;
      }
    }

    const parentDir = dirname(targetPath);
    if (!existsSync(parentDir)) {
      mkdirSync(parentDir, { recursive: true });
    }
    writeFileSync(targetPath, downloaded.data);

    if (common.json) {
      printJson({
        attachment_id: attachmentId.trim(),
        path: targetPath,
        filename: downloaded.filename,
        mime_type: downloaded.mimeType,
        size_bytes: downloaded.sizeBytes,
      });
      return;
    }

    io.stdout(
      `✓ 附件已下载至 ${targetPath} (${downloaded.mimeType}, ${formatBytes(downloaded.sizeBytes)})\n`,
    );
  });

  // =========================================================================
  // 14. cuedo mcp serve（基于 StdioServerTransport 的本地 MCP 代理）
  // =========================================================================
  const mcpCmd = program.command('mcp').description('AI-Native MCP 协议代理服务');

  withCommonOptions(
    mcpCmd
      .command('serve')
      .description('启动基于 stdio 的本地 MCP Server（暴露 5 个 Tool 与 2 个只读 Resource）'),
  ).action(async (_opts: Record<string, unknown>, cmd: Command) => {
    const { client, defaultSpace } = createClientContext(cmd);
    await startMcpStdioServer(client, defaultSpace);
  });

  return program;
}

/**
 * 执行 CLI 主流程并返回标准退出码（0 成功，非 0 失败）
 * 捕获全部业务/配置/网络/409 异常并统一格式化输出
 */
export async function runCli(
  argv: string[],
  io: CliIo = {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  },
): Promise<number> {
  // 兼容顶层 `cuedo --version`（不与子命令 update/cue-task/done 的 --version <n> 冲突）
  if (argv.length === 3 && argv[2] === '--version') {
    io.stdout(`${CLI_VERSION}\n`);
    return 0;
  }

  const jsonMode = argv.includes('--json');
  const program = createProgram(io);
  program.exitOverride();
  program.configureOutput({
    writeOut: (str) => io.stdout(str),
    writeErr: (str) => io.stderr(str),
  });

  setFormatEnv(io.env);
  try {
    await program.parseAsync(argv);
    return 0;
  } catch (err) {
    // Commander 正常的 --help / -V 退出码为 0
    if (
      err &&
      typeof err === 'object' &&
      'exitCode' in err &&
      typeof (err as { exitCode: unknown }).exitCode === 'number'
    ) {
      const code = (err as { exitCode: number }).exitCode;
      if (code === 0) return 0;
      return code;
    }

    renderCliError(err, jsonMode, io);
    return 1;
  } finally {
    setFormatEnv(undefined);
  }
}
