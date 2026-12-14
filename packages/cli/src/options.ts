import type { Command } from 'commander';
import { parseLinkSpec, parseSeq, type ItemLink } from '@cuedo/shared';
import { CueDoClient } from './client.ts';
import { requireConnectionConfig, resolveConfig, type CliConfigOverrides } from './config.ts';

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
export function collectString(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** 多值且支持逗号拆分的收集器（如 --status todo,doing --status cue） */
export function collectCommaSeparated(value: string, previous: string[]): string[] {
  const parts = value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return [...previous, ...parts];
}

/** 为子命令挂载公共连接与输出选项 */
export function withCommonOptions(cmd: Command): Command {
  return cmd
    .option('--url <url>', '覆盖 CueDo 服务端地址（优先级高于环境变量与配置文件）')
    .option('--token <token>', '覆盖 API Token（优先级高于环境变量与配置文件）')
    .option('-s, --space <slug>', '目标空间 slug 或 ID')
    .option('--json', '以机器友好 JSON 格式输出结果');
}

/** 从当前命令与根命令合并公共配置覆盖项 */
export function extractCommonOpts(cmd: Command): CliConfigOverrides & { json: boolean } {
  const merged = cmd.optsWithGlobals<Record<string, unknown>>();
  return {
    url: typeof merged.url === 'string' ? merged.url : undefined,
    token: typeof merged.token === 'string' ? merged.token : undefined,
    space: typeof merged.space === 'string' ? merged.space : undefined,
    json: Boolean(merged.json),
  };
}

/** 解析并校验必需的正整数任务短号（支持 42 或 #42） */
export function requireSeq(raw: string, label = '任务短号'): number {
  const seq = parseSeq(raw);
  if (!seq) {
    throw new CliUsageError(`无效的${label}: "${raw}"（应为正整数，如 42 或 #42）`);
  }
  return seq;
}

/** 解析并校验正整数版本号 */
export function requireVersion(raw: string): number {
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

/** 解析多个链接参数（kind:uri 或 URL/路径） */
export function parseLinksOpt(specs: string[]): ItemLink[] {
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

/** 根据当前命令的公共参数构造已鉴权客户端与默认空间 */
export function clientContext(cmd: Command, io: CliIo) {
  const env = io.env ?? process.env;
  const common = extractCommonOpts(cmd);
  const resolved = resolveConfig(common, env);
  const conn = requireConnectionConfig(resolved);
  const client = new CueDoClient({
    baseUrl: conn.url,
    token: conn.token,
    fetchImpl: io.fetchImpl,
  });
  return { client, common, resolved, defaultSpace: conn.space };
}
