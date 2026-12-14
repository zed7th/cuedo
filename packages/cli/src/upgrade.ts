import { spawnSync } from 'node:child_process';
import { basename, dirname } from 'node:path';
import type { Command } from 'commander';
import { CUEDO_VERSION, LATEST_RELEASE_API, releaseVersion, renderInstaller } from '@cuedo/shared';
import { installers } from '@cuedo/shared/install';
import { CliUsageError, type CliIo } from './options.ts';

/** 升级独立于实例登录，不读取本地连接配置或向 GitHub 发送 CueDo 凭据。 */
async function latestVersion(io: CliIo) {
  const res = await (io.fetchImpl ?? fetch)(LATEST_RELEASE_API, {
    headers: { Accept: 'application/json', 'User-Agent': 'cuedo-cli/' + CUEDO_VERSION },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new CliUsageError(
      `查询 GitHub 最新正式版失败（HTTP ${res.status}），请检查网络或指定 --tag`,
    );
  const data = await res.json();
  if (
    !data ||
    typeof data !== 'object' ||
    !('tag_name' in data) ||
    typeof data.tag_name !== 'string'
  )
    throw new CliUsageError('GitHub 未返回正式发布标签');
  return releaseVersion(data.tag_name);
}

export function installRelease(version: string) {
  const windows = process.platform === 'win32';
  const exe = process.execPath;
  if (basename(exe).toLowerCase() !== (windows ? 'cuedo.exe' : 'cuedo')) {
    throw new CliUsageError('仅支持升级独立的 cuedo 可执行文件。源码运行请更新仓库并重新构建');
  }
  const script = renderInstaller(installers[windows ? 'install.ps1' : 'install.sh'], version);
  const args = windows
    ? [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ]
    : ['-c', script];
  const result = spawnSync(windows ? 'powershell.exe' : '/bin/sh', args, {
    env: { ...process.env, CUEDO_INSTALL_DIR: dirname(exe) },
    encoding: 'utf8',
    timeout: 700000,
  });
  if (result.error || result.status !== 0) {
    throw new CliUsageError(
      result.error?.message || result.stderr.trim() || '升级失败，请检查安装目录的写权限',
    );
  }
}

export function registerUpgrade(program: Command, io: CliIo) {
  program
    .command('upgrade')
    .description('从 GitHub Releases 升级到最新正式版')
    .option('--tag <version>', '明确指定目标版本，例如 v0.2.0，允许降级')
    .option('--check', '只检查版本，不安装')
    .option('--json', '以 JSON 输出结果')
    .action(async (opts: { tag?: string; check?: boolean }, cmd: Command) => {
      const { json } = cmd.optsWithGlobals();
      const target = opts.tag !== undefined ? releaseVersion(opts.tag) : await latestVersion(io);
      const order = Bun.semver.order(target, CUEDO_VERSION);
      const install = !opts.check && order !== 0 && (order > 0 || !!opts.tag);
      if (install) installRelease(target);
      if (json) {
        io.stdout(JSON.stringify({ current: CUEDO_VERSION, target, installed: install }) + '\n');
      } else if (install) {
        io.stdout(`已安装 CueDo CLI v${target}\n`);
      } else if (!order) {
        io.stdout(`当前已是目标版本 v${target}\n`);
      } else {
        const action = `cuedo upgrade --tag v${target}`;
        io.stdout(`当前 v${CUEDO_VERSION} · 目标 v${target}，可执行 ${action}\n`);
      }
    });
}
