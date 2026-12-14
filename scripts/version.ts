import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { releaseVersion } from '../packages/shared/src/release.ts';

// 在构建副本中同步根包、工作区和锁文件版本，无需向仓库提交版本号。
const tag = process.argv[2] ?? '';
const version = releaseVersion(tag);
if (tag !== 'v' + version) throw new Error('发布标签应以 v 开头');
const lock = Bun.JSONC.parse(readFileSync('bun.lock', 'utf8'));
for (const [dir, workspace] of Object.entries<{ version?: string }>(lock.workspaces)) {
  const path = dir ? dir + '/package.json' : 'package.json';
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(path, JSON.stringify({ ...manifest, version }, null, 2) + '\n');
  if (workspace.version) workspace.version = version;
}
writeFileSync('bun.lock', JSON.stringify(lock, null, 2) + '\n');
execFileSync('bun', ['install', '--lockfile-only', '--ignore-scripts'], { stdio: 'inherit' });
console.log('CueDo ' + tag);
