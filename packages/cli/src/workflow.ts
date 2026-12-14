import type { Command } from 'commander';
import {
  CueItemRequestSchema,
  HandleSchema,
  ITEM_PRIORITY_META,
  SLUG_REGEX,
  TaskContextQuerySchema,
  normalizeHandle,
  summarizeTask,
  type ItemWithRelations,
  type TaskSummary,
} from '@cuedo/shared';
import { formatGlobalCue } from './format.ts';
import {
  CliUsageError,
  clientContext,
  collectString,
  parseLinksOpt,
  requireSeq,
  requireVersion,
  withCommonOptions,
  type CliIo,
} from './options.ts';

type Connection = Pick<ReturnType<typeof clientContext>, 'client' | 'common' | 'defaultSpace'>;

export function taskRef(space: string, task: Pick<TaskSummary, 'seq' | 'version'>) {
  return `${space}:${task.seq}@${task.version}`;
}

export function compactTask(item: ItemWithRelations, space: string) {
  return { ref: taskRef(item.space_slug ?? space, item), ...summarizeTask(item) };
}

/** 读取始终返回最新快照。写入只使用调用者明确给出的版本，不缓存也不自动换版。 */
export async function resolveTask(
  raw: string,
  { client, common, defaultSpace }: Connection,
  write?: { version?: unknown },
) {
  const parts = /^(?:([^:]+):)?(#?\d+)(?:@(\d+))?$/.exec(raw.trim());
  if (!parts || (parts[1] && !SLUG_REGEX.test(parts[1]))) {
    throw new CliUsageError('任务引用格式为 空间:编号@版本，例如 inbox:42@3');
  }
  const [, slug, number, embedded] = parts;
  const seq = requireSeq(number!);
  if (slug && common.space && slug !== common.space) {
    throw new CliUsageError('任务引用与 --space 冲突，请核对目标空间');
  }
  const refVersion = embedded === undefined ? undefined : requireVersion(embedded);
  const flagVersion =
    write?.version === undefined ? undefined : requireVersion(String(write.version));
  if (flagVersion && refVersion && flagVersion !== refVersion) {
    throw new CliUsageError('任务引用与 --version 冲突，请核对任务版本');
  }
  const version = refVersion ?? flagVersion;
  if (write && !version) {
    throw new CliUsageError(
      '写操作需要版本号，请先用 cuedo get 读取任务，再传入编号@版本或 --version',
    );
  }
  const space = await client.resolveSpace(slug ?? defaultSpace);
  return { space, seq, version };
}

const groups = {
  doing: '进行中',
  todo: '我的待办',
  cue: '待我处理',
  waiting: '等待他人验收',
} as const;

function taskLine(task: TaskSummary & { ref: string }) {
  const target = task.cue_to_handle ? ` → @${task.cue_to_handle}` : '';
  const progress = task.progress ? `\n    ${task.progress}` : '';
  return `  ${task.ref}  ${ITEM_PRIORITY_META[task.priority].code}  ${task.title}${target}${progress}`;
}

/** 高频命令只回传摘要，完整正文、约束与附件通过 get 读取。 */
export function registerWorkflow(program: Command, io: CliIo) {
  const json = (value: unknown) => io.stdout(JSON.stringify(value) + '\n');
  withCommonOptions(program.command('me').description('验证连接并查看当前身份与可见空间')).action(
    async (_, cmd: Command) => {
      const { client, common, defaultSpace } = clientContext(cmd, io);
      const { actor, spaces } = await client.getMe();
      const slugs = spaces.map((s) => s.slug);
      const selected = spaces.find((s) => s.slug === defaultSpace || s.id === defaultSpace);
      const space = selected?.slug ?? (!defaultSpace && slugs.length === 1 ? slugs[0] : null);
      if (common.json)
        json({ url: client.baseUrl, actor: { handle: actor.handle, kind: actor.kind }, space, spaces: slugs });
      else
        io.stdout(
          `已连接 ${client.baseUrl}\n@${actor.handle} (${actor.kind})  当前空间 ${space ?? '未选择'}\n可见空间 ${slugs.join(', ') || '无'}\n`,
        );
    },
  );

  for (const [name, description] of [
    ['context', '接续当前空间的工作，列出四组个人任务'],
    ['current', '查看我正在做的任务'],
    ['todo', '查看分配给我的待办'],
    ['next', '只读建议，优先接续进行中的任务，再看我的待办'],
  ] as const) {
    const command = withCommonOptions(program.command(name).description(description));
    if (name !== 'next') {
      command
        .option('--limit <n>', '每组最多返回 1–50 项，默认 5')
        .option('--offset <n>', '每组跳过的条数');
    }
    command.action(async (opts, cmd: Command) => {
      const query = TaskContextQuerySchema.safeParse({
        limit: name === 'next' ? 1 : opts.limit === undefined ? undefined : Number(opts.limit),
        offset: opts.offset === undefined ? undefined : Number(opts.offset),
      });
      if (!query.success)
        throw new CliUsageError('--limit 必须为 1–50 的整数，--offset 必须为非负整数');
      const { client, common, defaultSpace } = clientContext(cmd, io);
      const context = await client.getTaskContext(
        await client.resolveSpace(defaultSpace),
        query.data,
      );
      const { space_slug, actor } = context;
      const withRef = (task: TaskSummary) => ({ ref: taskRef(space_slug, task), ...task });
      if (name === 'next') {
        const queue = context.doing.total ? 'doing' : 'todo';
        const task = context[queue].items[0];
        if (common.json)
          json({
            space_slug,
            actor,
            ref: task ? taskRef(space_slug, task) : null,
            item: task ?? null,
          });
        else
          io.stdout(
            task
              ? `${groups[queue]}\n${taskLine(withRef(task))}\n`
              : '没有分配给我的进行中任务或待办。\n',
          );
        return;
      }
      const keys: (keyof typeof groups)[] =
        name === 'context'
          ? ['doing', 'todo', 'cue', 'waiting']
          : [name === 'current' ? 'doing' : 'todo'];
      const lines = [`${space_slug}  @${actor.handle}`];
      const result: Record<string, unknown> = { space_slug, actor, ...query.data };
      for (const key of keys) {
        const group = context[key];
        const items = group.items.map(withRef);
        result[key] = { total: group.total, items };
        lines.push(`${groups[key]} (${items.length}/${group.total})`, ...items.map(taskLine));
      }
      if (common.json) json(result);
      else io.stdout(lines.join('\n') + '\n');
    });
  }

  function receipt(
    space: string,
    result: { item: ItemWithRelations; event_id: string },
    asJson: boolean,
  ) {
    const { ref, ...item } = compactTask(result.item, space);
    if (asJson)
      json({ space_slug: result.item.space_slug ?? space, ref, item, event_id: result.event_id });
    else io.stdout(`${item.status}  ${taskLine({ ref, ...item }).trimStart()}\n`);
  }

  for (const name of ['start', 'progress'] as const) {
    const start = name === 'start';
    withCommonOptions(
      program
        .command(start ? 'start <ref> [text]' : 'progress <ref> <text>')
        .description(
          start ? '认领待办并转为 doing，可附第一条进展' : '更新当前进展，保留状态与负责人',
        )
        .option('--version <n>', '引用未含版本时必填'),
    ).action(async (raw: string, text: string | undefined, opts, cmd: Command) => {
      const conn = clientContext(cmd, io);
      const { space, seq, version } = await resolveTask(raw, conn, opts);
      if (text !== undefined && !text.trim()) throw new CliUsageError('进展不能为空');
      const result = await conn.client.updateItem(space, seq, {
        expected_version: version,
        ...(start ? { claim: true } : {}),
        progress: text?.trim(),
        source: 'cli',
      });
      receipt(space, result, conn.common.json);
    });
  }

  // 无参数保留原有跨空间收件箱；仅在提供引用和说明时发起验收。
  withCommonOptions(
    program
      .command('cue [ref] [text]')
      .description('无参数查看全局 Cue；传入任务引用和说明请求验收或决策')
      .option('--version <n>', '引用未含版本时必填')
      .option('--to <handle>', '指定接收人，Agent 创建的任务请明确指定人类')
      .option('--link <kind:uri>', '产出链接，可重复指定', collectString, []),
  ).action(async (raw: string | undefined, text: string | undefined, opts, cmd: Command) => {
    const conn = clientContext(cmd, io);
    const { client, common } = conn;
    if (
      raw === undefined &&
      opts.to === undefined &&
      opts.version === undefined &&
      !opts.link.length
    ) {
      const result = await client.getGlobalCue();
      if (common.json) json(result);
      else io.stdout(formatGlobalCue(result) + '\n');
      return;
    }
    if (!raw || !text?.trim())
      throw new CliUsageError('请提供任务引用和验收说明，例如 cuedo cue inbox:42@3 "请验收"');
    const { space, seq, version } = await resolveTask(raw, conn, opts);
    const target = opts.to === undefined ? undefined : normalizeHandle(opts.to);
    if (target !== undefined && !HandleSchema.safeParse(target).success)
      throw new CliUsageError('请用 --to 指定有效的成员账号');
    const input = CueItemRequestSchema.safeParse({
      expected_version: version,
      progress: text,
      cue_to_handle: target,
      add_links: opts.link.length ? parseLinksOpt(opts.link) : undefined,
      source: 'cli',
    });
    if (!input.success) throw new CliUsageError(input.error.issues[0]!.message);
    if (!target) {
      const item = await client.getItem(space, seq);
      const recipient = item.status === 'cue' && item.cue_to_id ? item.cue_to : item.creator;
      if (item.version === version && recipient?.kind !== 'human') {
        throw new CliUsageError('默认接收人不是已知的人类成员，请用 --to 指定验收人');
      }
    }
    receipt(space, await client.cueItem(space, seq, input.data), common.json);
  });
}
