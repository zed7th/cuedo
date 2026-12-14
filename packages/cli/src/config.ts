// CueDo CLI 配置文件读写与优先级合并（CLI flags > 环境变量 > ~/.config/cuedo/config.json）
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { API_TOKEN_DISPLAY_PREFIX_LENGTH } from '@cuedo/shared';

/** 持久化至磁盘的配置结构 */
export interface StoredConfig {
  /** 浏览器签发的凭据只可发回原实例。 */
  browserLogin?: boolean;
  url?: string;
  token?: string;
  space?: string;
}

/** CLI 命令行传入的配置覆盖项 */
export interface CliConfigOverrides {
  url?: string;
  token?: string;
  space?: string;
}

/** 配置项来源标记（用于 config show 清晰呈现） */
export type ConfigSource = 'flag' | 'env' | 'file' | 'unset';

/** 解析完成后的最终生效配置 */
export interface ResolvedConfig {
  url?: string;
  token?: string;
  space?: string;
  sources: {
    url: ConfigSource;
    token: ConfigSource;
    space: ConfigSource;
  };
  configPath: string;
}

/** 配置缺失或非法错误 */
export class CliConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliConfigError';
  }
}

/** 获取配置文件路径（优先 CUEDO_CONFIG_PATH，其次 XDG_CONFIG_HOME，默认 ~/.config/cuedo/config.json） */
export function getConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const customPath = env.CUEDO_CONFIG_PATH?.trim();
  if (customPath) {
    return customPath;
  }
  const xdgConfigHome = env.XDG_CONFIG_HOME?.trim();
  const baseDir = xdgConfigHome || join(homedir(), '.config');
  return join(baseDir, 'cuedo', 'config.json');
}

/** 规范化服务端基址（去除首尾空白与末尾多余斜杠） */
export function normalizeServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new CliConfigError('服务端 URL 不能为空');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CliConfigError(`无效的服务端 URL: "${rawUrl}"（示例：http://localhost:3000）`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CliConfigError(`服务端 URL 必须以 http:// 或 https:// 开头: "${rawUrl}"`);
  }
  return trimmed;
}

/** 读取磁盘配置文件，不存在时返回空对象 */
export function loadStoredConfig(configPath: string = getConfigPath()): StoredConfig {
  if (!existsSync(configPath)) {
    return {};
  }
  try {
    const raw = readFileSync(configPath, 'utf8').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const obj = parsed as Record<string, unknown>;
    const result: StoredConfig = {};
    if (typeof obj.url === 'string' && obj.url.trim()) {
      result.url = obj.url.trim().replace(/\/+$/, '');
    }
    if (typeof obj.token === 'string' && obj.token.trim()) {
      result.token = obj.token.trim();
      if (obj.browserLogin === true) result.browserLogin = true;
    }
    if (typeof obj.space === 'string' && obj.space.trim()) {
      result.space = obj.space.trim();
    }
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new CliConfigError(`读取配置文件失败 (${configPath}): ${msg}`);
  }
}

/** 写入配置文件并强制设置 0600 权限，防止 API Token 泄露 */
export function saveStoredConfig(
  config: StoredConfig,
  configPath: string = getConfigPath(),
): void {
  const dir = dirname(configPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const clean: StoredConfig = {};
  if (config.url?.trim()) {
    clean.url = normalizeServerUrl(config.url);
  }
  if (config.token?.trim()) {
    clean.token = config.token.trim();
    if (config.browserLogin) clean.browserLogin = true;
  }
  if (config.space?.trim()) {
    clean.space = config.space.trim();
  }
  const content = `${JSON.stringify(clean, null, 2)}\n`;
  writeFileSync(configPath, content, { encoding: 'utf8', mode: 0o600 });
  // 即使文件此前已存在且权限较宽，也强制收回为 0600
  try {
    chmodSync(configPath, 0o600);
  } catch {
    // 非 POSIX 文件系统容错忽略
  }
}

/** 更新部分配置项（传空字符串表示清除对应键） */
export function updateStoredConfig(
  patch: { url?: string; token?: string; space?: string },
  configPath: string = getConfigPath(),
): StoredConfig {
  const current = loadStoredConfig(configPath);
  const next: StoredConfig = { ...current };

  if (patch.url !== undefined) {
    const trimmed = patch.url.trim();
    if (trimmed === '') {
      delete next.url;
    } else {
      next.url = normalizeServerUrl(trimmed);
    }
  }
  if (current.browserLogin && next.url !== current.url && patch.token === undefined)
    throw new CliConfigError('请先执行 cuedo logout，再更换登录实例');
  if (patch.token !== undefined) {
    delete next.browserLogin;
    const trimmed = patch.token.trim();
    if (trimmed === '') {
      delete next.token;
    } else {
      next.token = trimmed;
    }
  }
  if (patch.space !== undefined) {
    const trimmed = patch.space.trim();
    if (trimmed === '') {
      delete next.space;
    } else {
      next.space = trimmed;
    }
  }

  saveStoredConfig(next, configPath);
  return next;
}

/** 按优先级合并最终配置：CLI flags > 环境变量 > 配置文件 */
export function resolveConfig(
  overrides: CliConfigOverrides = {},
  env: NodeJS.ProcessEnv = process.env,
): ResolvedConfig {
  const configPath = getConfigPath(env);
  const fileCfg = loadStoredConfig(configPath);

  const pick = (
    flagVal: string | undefined,
    envVal: string | undefined,
    fileVal: string | undefined,
  ): { value?: string; source: ConfigSource } => {
    if (flagVal !== undefined && flagVal.trim() !== '') {
      return { value: flagVal.trim(), source: 'flag' };
    }
    if (envVal !== undefined && envVal.trim() !== '') {
      return { value: envVal.trim(), source: 'env' };
    }
    if (fileVal !== undefined && fileVal.trim() !== '') {
      return { value: fileVal.trim(), source: 'file' };
    }
    return { source: 'unset' };
  };

  const urlPicked = pick(overrides.url, env.CUEDO_URL, fileCfg.url);
  const url = urlPicked.value ? normalizeServerUrl(urlPicked.value) : undefined;
  const storedToken = fileCfg.browserLogin && url !== fileCfg.url ? undefined : fileCfg.token;
  const tokenPicked = pick(overrides.token, env.CUEDO_TOKEN, storedToken);
  const spacePicked = pick(overrides.space, env.CUEDO_SPACE, fileCfg.space);

  return {
    url,
    token: tokenPicked.value,
    space: spacePicked.value,
    sources: {
      url: urlPicked.source,
      token: tokenPicked.source,
      space: spacePicked.source,
    },
    configPath,
  };
}

/** 校验并返回连接服务端所需的必要凭证 */
export function requireConnectionConfig(resolved: ResolvedConfig): {
  url: string;
  token: string;
  space?: string;
} {
  if (!resolved.url) {
    throw new CliConfigError(
      '尚未配置 CueDo 服务地址。请运行 `cuedo login <实例地址>` 或设置环境变量 CUEDO_URL。',
    );
  }
  if (!resolved.token) {
    throw new CliConfigError(
      '当前实例尚未登录。请运行 `cuedo login` 或设置环境变量 CUEDO_TOKEN。',
    );
  }
  return {
    url: resolved.url,
    token: resolved.token,
    space: resolved.space,
  };
}

/** 对 API Token 脱敏展示，避免明文暴露在终端与日志中 */
export function maskToken(token?: string): string {
  if (!token) return '(未设置)';
  if (token.length <= 8) return '****';
  const prefixLen = Math.min(API_TOKEN_DISPLAY_PREFIX_LENGTH, Math.max(4, token.length - 6));
  const prefix = token.slice(0, prefixLen);
  const suffix = token.slice(-4);
  return `${prefix}****${suffix}`;
}
