import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { installers } from '../packages/shared/src/install/index.ts';
import {
  CUEDO_VERSION,
  RELEASE_PLATFORMS,
  releaseAsset,
  renderInstaller,
} from '../packages/shared/src/release.ts';

const tag = process.argv[2];
if (tag !== 'v' + CUEDO_VERSION)
  throw new Error('发布标签与工作区版本不匹配，请先运行 scripts/version.ts');
const out = resolve('dist/release');
const scratch = resolve('build', tag);
mkdirSync(out, { recursive: true });
const assets: string[] = [];
for (const platform of RELEASE_PLATFORMS) {
  const dir = join(scratch, platform);
  mkdirSync(dir, { recursive: true });
  const windows = platform === 'windows-x64';
  const file = windows ? 'cuedo.exe' : 'cuedo';
  const binary = join(dir, file);
  const asset = releaseAsset(platform);
  execFileSync(
    'bun',
    [
      'build',
      'packages/cli/src/index.ts',
      '--compile',
      '--no-compile-autoload-dotenv',
      '--no-compile-autoload-bunfig',
      '--target=bun-' + platform,
      '--outfile',
      binary,
    ],
    { stdio: 'inherit' },
  );
  if (platform === 'linux-x64') {
    const version = execFileSync(binary, ['--version'], { encoding: 'utf8' }).trim();
    if (version !== CUEDO_VERSION) throw new Error('CLI 版本与发布标签不一致');
  }
  if (windows) execFileSync('zip', ['-q', join(out, asset), file], { cwd: dir });
  else execFileSync('tar', ['-czf', join(out, asset), file], { cwd: dir });
  assets.push(asset);
}

for (const [file, template] of Object.entries(installers)) {
  writeFileSync(join(out, file), renderInstaller(template));
  assets.push(file);
}

// 仅归档已跟踪文件，包含 CI 写入的版本号，不携带依赖和本机配置。
const source = 'cuedo-source.tar.gz';
const tracked = execFileSync('git', ['ls-files', '-z']);
execFileSync('tar', ['-czf', join(out, source), '--null', '-T', '-'], { input: tracked });
assets.push(source);
const sums = assets.sort().map((file) => {
  const hash = new Bun.CryptoHasher('sha256').update(readFileSync(join(out, file))).digest('hex');
  return hash + '  ' + file;
});
writeFileSync(join(out, 'SHA256SUMS'), sums.join('\n') + '\n');
