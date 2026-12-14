import { expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CUEDO_VERSION, RELEASE_REPOSITORY, releaseAsset, renderInstaller } from '@cuedo/shared';
import { installers } from '@cuedo/shared/install';
import { runCli } from '../src/program.ts';

async function check(args: string[], url?: string, tag = 'v9.8.7') {
  const requests: string[] = [];
  let output = '';
  const exit = await runCli(['bun', 'cuedo', 'upgrade', ...args, '--json'], {
    stdout: (line) => {
      output += line;
    },
    stderr: (line) => {
      output += line;
    },
    env: {
      CUEDO_URL: url,
      CUEDO_TOKEN: 'never-forward',
      CUEDO_CONFIG_PATH: join(tmpdir(), 'cuedo-upgrade-unused', 'config.json'),
    },
    fetchImpl: (async (input: string, init: RequestInit) => {
      expect(new Headers(init.headers).has('authorization')).toBe(false);
      requests.push(input);
      return Response.json({ tag_name: tag });
    }) as typeof fetch,
  });
  return { exit, requests, result: JSON.parse(output) };
}

test('配置实例前后都只查询 GitHub，不向 GitHub 发送令牌，也不自动降级', async () => {
  for (const url of [undefined, 'https://tasks.test']) {
    const github = await check(['--check'], url);
    expect(github.requests).toEqual(['https://api.github.com/repos/zed7th/cuedo/releases/latest']);
    expect(github.result).toEqual({ current: CUEDO_VERSION, target: '9.8.7', installed: false });
  }
  expect((await check([], 'https://tasks.test', 'v0.0.0')).result.installed).toBe(false);
  expect((await check(['--check'], undefined, 'v1.2.3-beta')).exit).not.toBe(0);
  const pinned = await check(['--tag', 'v1.2.3', '--check']);
  expect(pinned.requests).toEqual([]);
  expect(pinned.result.target).toBe('1.2.3');
  expect((await check(['--tag', 'v1.2.3;echo'])).exit).not.toBe(0);
});

test('安装脚本不接受非正式版本和命令字符', () => {
  for (const template of Object.values(installers)) {
    expect(renderInstaller(template)).not.toContain('__CUEDO_');
    for (const tag of ['v1.0', '1.0.0-rc.1', '01.0.0', '$(echo test)', '1.2.3/other']) {
      expect(() => renderInstaller(template, tag)).toThrow();
    }
  }
});

test.skipIf(process.platform === 'win32')(
  '安装器离线校验压缩包及实际版本，失败时保留原文件',
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'cuedo install '));
    try {
      const asset = releaseAsset('linux-x64');
      const version = '2.0.1';
      const bin = join(dir, 'bin with spaces', 'cuedo');
      function script(name: string, source: string) {
        writeFileSync(join(dir, name), '#!/bin/sh\n' + source + '\n', { mode: 0o755 });
      }
      script('uname', 'if [ "$1" = -s ]; then echo Linux; else echo x86_64; fi');
      script(
        'curl',
        `
      while [ "$#" -gt 0 ] && [ "$1" != -o ]; do shift; done
      case "$3" in
        https://github.com/${RELEASE_REPOSITORY}/releases/download/v${version}/*) cp "\${3##*/}" "$2" ;;
        *) exit 1 ;;
      esac`,
      );
      function pack(tag: string) {
        script('cuedo', 'echo ' + tag);
        execFileSync('tar', ['-czf', asset, 'cuedo'], { cwd: dir });
        const sha = new Bun.CryptoHasher('sha256')
          .update(readFileSync(join(dir, asset)))
          .digest('hex');
        writeFileSync(join(dir, 'SHA256SUMS'), sha + '  ' + asset + '\n');
      }
      const install = () =>
        spawnSync('sh', ['-c', renderInstaller(installers['install.sh'], version)], {
          cwd: dir,
          env: {
            PATH: dir + ':' + process.env.PATH,
            CUEDO_INSTALL_DIR: join(dir, 'bin with spaces'),
          },
          encoding: 'utf8',
        });
      pack(version);
      expect(install().status).toBe(0);
      const original = readFileSync(bin, 'utf8');
      pack('1.0.0');
      expect(install().status).not.toBe(0);
      expect(readFileSync(bin, 'utf8')).toBe(original);
      writeFileSync(join(dir, asset), 'invalid');
      expect(install().stderr).toContain('SHA256');
      expect(readFileSync(bin, 'utf8')).toBe(original);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
