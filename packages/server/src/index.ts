// CueDo V1 后端服务启动入口
import { createApp } from './app.ts';

export { createApp } from './app.ts';
export { createAppContext, SERVER_VERSION } from './context.ts';
export type { AppContext, CreateAppContextOptions } from './context.ts';

/** 启动 HTTP 服务器并注册优雅退出信号监听 */
export function startServer() {
  const portRaw = process.env.CUEDO_PORT ?? process.env.PORT ?? '3000';
  const port = Number.parseInt(portRaw, 10) || 3000;
  const hostname = process.env.CUEDO_HOST ?? '0.0.0.0';

  const { app, ctx } = createApp();

  const server = Bun.serve({
    port,
    hostname,
    fetch: app.fetch,
    // SSE 长连接需要较长的空闲超时（Bun 支持最大 255 秒，搭配 25 秒应用层心跳保活）
    idleTimeout: 120,
  });

  console.log(
    `[CueDo Server] 已启动并监听 http://${hostname}:${server.port}（数据目录：${ctx.dataDir}）`,
  );

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[CueDo Server] 收到 ${signal} 信号，正在优雅退出...`);
    try {
      server.stop();
    } catch {
      // 忽略停止异常
    }
    ctx.close();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return { server, app, ctx };
}

// 仅作为主模块直接执行时拉起监听（被测试 import 时不自动占用端口）
if (import.meta.main) {
  startServer();
}
