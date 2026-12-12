// 供 @hono/cli（routes / request / batch）使用的纯内存测试入口，绝不触碰宿主机 ./data 或 .env
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './app.ts';

/** 隔离临时目录（仅存放内存态测试可能产生的附件临时文件，进程退出时自动清理） */
const tempDataDir = mkdtempSync(join(tmpdir(), 'cuedo-hono-cli-'));

const { app, ctx } = createApp({
  dbPath: ':memory:',
  dataDir: tempDataDir,
  env: {},
  enableBackgroundWorkers: false,
});

process.once('exit', () => {
  ctx.close();
  try {
    rmSync(tempDataDir, { recursive: true, force: true });
  } catch {
    // 忽略临时目录清理异常
  }
});

export default app;
