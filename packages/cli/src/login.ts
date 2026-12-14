import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import type { Command } from 'commander';
import { CLI_AUTHORIZE_PATH } from '@cuedo/shared';
import { CueDoApiError, CueDoClient, CueDoNetworkError } from './client.ts';
import { getConfigPath, loadStoredConfig, normalizeServerUrl, saveStoredConfig } from './config.ts';
import { CliUsageError, extractCommonOpts, type CliIo } from './options.ts';

/** 无图形环境时保留终端里的链接，允许从另一台设备确认。 */
function openBrowser(url: string) {
  const [command, args] =
    process.platform === 'darwin'
      ? (['open', [url]] as const)
      : process.platform === 'win32'
        ? (['rundll32.exe', ['url.dll,FileProtocolHandler', url]] as const)
        : (['xdg-open', [url]] as const);
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // 缺少系统浏览器启动器时仍可使用已打印的授权地址。
  }
}

export function registerLogin(
  program: Command,
  io: CliIo,
  prompt: NonNullable<CliIo['promptLine']>,
) {
  const env = io.env ?? process.env;
  const configPath = getConfigPath(env);
  const client = (baseUrl: string, token = '') =>
    new CueDoClient({ baseUrl, token, fetchImpl: io.fetchImpl });

  program
    .command('login [url]')
    .description('在浏览器确认身份及可访问的空间')
    .option('--no-browser', '不自动打开浏览器，适合 SSH 环境')
    .option('--url <url>', 'CueDo 实例地址')
    .option('--json', '以 JSON 输出登录结果，授权提示写入标准错误')
    .action(async (address: string | undefined, opts: { browser: boolean }, cmd: Command) => {
      const common = extractCommonOpts(cmd);
      const saved = loadStoredConfig(configPath);
      if (env.CUEDO_TOKEN?.trim() || common.token)
        throw new CliUsageError('已指定 API Token，请直接运行 cuedo me，或取消指定后再登录');
      const input =
        address ||
        common.url ||
        env.CUEDO_URL ||
        saved.url ||
        (!common.json && (await prompt('CueDo 地址（例如 https://tasks.example.com） ')));
      if (!input) throw new CliUsageError('请运行 cuedo login <实例地址>');
      const origin = new URL(normalizeServerUrl(input));
      if (
        origin.username ||
        origin.password ||
        origin.search ||
        origin.hash ||
        origin.pathname !== '/'
      )
        throw new CliUsageError('请填写实例根地址，不要包含凭据、路径或查询参数');
      const url = origin.origin;
      if (env.CUEDO_URL && normalizeServerUrl(env.CUEDO_URL) !== url)
        throw new CliUsageError('实例地址与环境变量 CUEDO_URL 不一致，请先核对当前配置');
      if (saved.browserLogin && saved.url !== url)
        throw new CliUsageError(
          '请先执行 cuedo logout，或通过 CUEDO_CONFIG_PATH 为新实例指定独立配置',
        );

      const api = client(url);
      const flow = await api.startLogin();
      const page = url + CLI_AUTHORIZE_PATH;
      const deadline = Date.now() + flow.expires_in * 1000;
      io.stderr(
        common.json
          ? JSON.stringify({
              verification_uri: page,
              user_code: flow.user_code,
              expires_in: flow.expires_in,
            }) + '\n'
          : `在浏览器打开 ${page}\n输入验证码 ${flow.user_code}（${flow.expires_in} 秒内有效）\n等待授权…\n`,
      );
      if (opts.browser && !env.SSH_CONNECTION && !env.SSH_TTY) openBrowser(page);

      while (Date.now() < deadline) {
        await delay(flow.interval * 1000);
        if (Date.now() > deadline) break;
        let result;
        try {
          result = await api.pollLogin(flow.device_code);
        } catch (err) {
          if (err instanceof CueDoNetworkError) continue;
          throw err;
        }
        if (result.status === 'pending') continue;
        if (result.status === 'expired') break;
        if (result.status === 'denied') throw new CliUsageError('浏览器已拒绝本次登录');
        const { token, actor, space } = result;
        try {
          saveStoredConfig({ url, token, space, browserLogin: true }, configPath);
        } catch (error) {
          await client(url, token)
            .logout()
            .catch(() => {});
          throw error;
        }
        if (saved.browserLogin && saved.token && saved.token !== token) {
          try {
            await client(url, saved.token).logout();
          } catch (error) {
            if (!(error instanceof CueDoApiError && error.status === 401))
              io.stderr('旧登录凭据未能吊销，请在网页的「Agent 与令牌」中检查。\n');
          }
        }
        io.stdout(
          common.json
            ? JSON.stringify({ url, actor: { handle: actor.handle, kind: actor.kind }, space }) +
                '\n'
            : `已登录 @${actor.handle}（${actor.kind}） · 默认空间 ${space}\n`,
        );
        return;
      }
      throw new CliUsageError('登录请求已过期，请重新运行 cuedo login');
    });

  program
    .command('logout')
    .description('吊销通过浏览器签发的 CLI 凭据并清除本地登录')
    .option('--local', '仅清除本地凭据，保留服务端令牌')
    .option('--json', '以 JSON 输出退出结果')
    .action(async (opts: { local?: boolean }, cmd: Command) => {
      const { json, token, url } = extractCommonOpts(cmd);
      const saved = loadStoredConfig(configPath);
      if (token || url) throw new CliUsageError('logout 仅针对本地保存的登录，无需指定地址或令牌');
      const revoke = !!(saved.browserLogin && saved.url && saved.token && !opts.local);
      if (revoke) {
        try {
          await client(saved.url!, saved.token!).logout();
        } catch (err) {
          if (!(err instanceof CueDoApiError && err.status === 401))
            throw new CliUsageError(
              '未能吊销凭据，已保留本地登录。可重试或用 cuedo logout --local 仅清除本地凭据',
            );
        }
      }
      if (saved.token) saveStoredConfig({ url: saved.url, space: saved.space }, configPath);
      const message = !saved.token
        ? '没有本地登录凭据'
        : revoke
          ? '已退出并吊销 CLI 登录凭据'
          : '已清除本地凭据，未吊销服务端令牌';
      io.stdout(
        json
          ? JSON.stringify({ ok: true, revoked: revoke, env_token: !!env.CUEDO_TOKEN }) + '\n'
          : message + (env.CUEDO_TOKEN ? '。环境变量 CUEDO_TOKEN 仍然有效' : '') + '\n',
      );
    });
}
