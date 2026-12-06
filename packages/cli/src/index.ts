#!/usr/bin/env bun
// CueDo CLI 可执行主入口
import { MCP_TOOL_NAMES } from '@cuedo/shared';
import { runCli } from './program.ts';

export const CLI_PACKAGE_NAME = '@cuedo/cli';
export const SUPPORTED_MCP_TOOLS = MCP_TOOL_NAMES;

export { CueDoApiError, CueDoClient, CueDoNetworkError } from './client.ts';
export {
  CliConfigError,
  getConfigPath,
  loadStoredConfig,
  maskToken,
  resolveConfig,
  saveStoredConfig,
  updateStoredConfig,
} from './config.ts';
export { createCueDoMcpServer, startMcpStdioServer } from './mcp.ts';
export { createProgram, runCli } from './program.ts';

// 仅在作为主程序直接运行或打包为独立二进制后执行时启动 CLI
if (import.meta.main) {
  const exitCode = await runCli(process.argv);
  // 注意：若为 mcp serve 长连接模式，runCli 不会退出进程直到 stdin 关闭
  if (exitCode !== 0) {
    process.exit(exitCode);
  }
}
