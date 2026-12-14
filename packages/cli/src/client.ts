// CueDo HTTP API 极薄客户端封装（支持全部 CLI 命令与 MCP stdio 代理复用）
import { basename } from 'node:path';
import {
  CUEDO_VERSION,
  ApiErrorResponseSchema,
  CliLoginStartSchema,
  CliPollResponseSchema,
  VersionConflictDetailsSchema,
  type ApiErrorCode,
  type Attachment,
  type AuthMeResponse,
  type CommandRequest,
  type CommandResponse,
  type CreateItemRequest,
  type CueItemRequest,
  type EventDiff,
  type GlobalCueResponse,
  type HealthResponse,
  type ItemEvent,
  type ItemStatus,
  type ItemWithRelations,
  type ListItemsQuery,
  type SpaceSummary,
  TaskContextResponseSchema,
  type TaskContextQuery,
  type UpdateItemRequest,
  type VersionConflictDetails,
} from '@cuedo/shared';

export const CLI_VERSION = CUEDO_VERSION;

/** CueDo 服务端返回的非 2xx 结构化 API 异常 */
export class CueDoApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | 'UNKNOWN_ERROR';
  readonly details?: unknown;
  readonly conflictDetails?: VersionConflictDetails;

  constructor(params: {
    status: number;
    code: ApiErrorCode | 'UNKNOWN_ERROR';
    message: string;
    details?: unknown;
  }) {
    super(params.message);
    this.name = 'CueDoApiError';
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;

    // 针对 409 版本冲突自动解析强类型详情，方便 CLI / MCP 展示 Diff 与最新快照
    if (params.status === 409 && params.code === 'VERSION_CONFLICT' && params.details) {
      const parsed = VersionConflictDetailsSchema.safeParse(params.details);
      if (parsed.success) {
        this.conflictDetails = parsed.data;
      }
    }
  }

  /** 导出标准结构化错误体（供 --json 与 MCP isError 返回） */
  toJson(): {
    error: {
      status: number;
      code: string;
      message: string;
      details?: unknown;
    };
  } {
    return {
      error: {
        status: this.status,
        code: this.code,
        message: this.message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }
}

/** 网络连接失败等客户端传输层异常 */
export class CueDoNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CueDoNetworkError';
  }
}

/** 附件下载结果 */
export interface DownloadedAttachment {
  data: Uint8Array;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

/** CueDo HTTP API 客户端选项 */
export interface CueDoClientOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
}

/** CueDo HTTP API 统一客户端 */
export class CueDoClient {
  readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CueDoClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** 登录前的设备请求不附带现有凭据。 */
  private async requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      'User-Agent': `cuedo-cli/${CLI_VERSION}`,
    };
    let payload: string | undefined;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body: payload,
        ...(path.startsWith('/api/v1/auth/cli/')
          ? { redirect: 'error', signal: AbortSignal.timeout(15000) }
          : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CueDoNetworkError(`无法连接到 CueDo 服务端 (${this.baseUrl}): ${msg}`);
    }

    return this.handleJsonResponse<T>(response);
  }

  async startLogin() {
    return CliLoginStartSchema.parse(await this.requestJson('POST', '/api/v1/auth/cli/start', {}));
  }

  async pollLogin(device_code: string) {
    return CliPollResponseSchema.parse(await this.requestJson('POST', '/api/v1/auth/cli/poll', { device_code }));
  }

  async logout() {
    await this.requestJson('POST', '/api/v1/auth/cli/logout', {});
  }

  /** 统一解析 JSON 响应与 API 错误 */
  private async handleJsonResponse<T>(response: Response): Promise<T> {
    const text = await response.text();
    let json: unknown = undefined;
    if (text.trim().length > 0) {
      try {
        json = JSON.parse(text);
      } catch {
        // 非 JSON 响应体（如反代 502 HTML 页）保留原文片段用于诊断
      }
    }

    if (!response.ok) {
      const parsedErr = ApiErrorResponseSchema.safeParse(json);
      if (parsedErr.success) {
        throw new CueDoApiError({
          status: response.status,
          code: parsedErr.data.error.code,
          message: parsedErr.data.error.message,
          details: parsedErr.data.error.details,
        });
      }
      // 兜底解析非标准错误 JSON 或纯文本错误
      const fallbackMsg =
        extractErrorMessage(json) ||
        text.trim().slice(0, 300) ||
        `HTTP ${response.status} ${response.statusText}`;
      throw new CueDoApiError({
        status: response.status,
        code: statusToFallbackCode(response.status),
        message: fallbackMsg,
        details: extractErrorDetails(json),
      });
    }

    return json as T;
  }

  /** 健康检查（无需鉴权） */
  async health(): Promise<HealthResponse> {
    return this.requestJson<HealthResponse>('GET', '/api/v1/health');
  }

  /** 获取当前身份与可见空间摘要 */
  async getMe(): Promise<AuthMeResponse> {
    return this.requestJson<AuthMeResponse>('GET', '/api/v1/auth/me');
  }

  /** 列出当前可见空间 */
  async listSpaces(): Promise<SpaceSummary[]> {
    const res = await this.requestJson<{ spaces: SpaceSummary[] } | SpaceSummary[]>(
      'GET',
      '/api/v1/spaces',
    );
    return Array.isArray(res) ? res : res.spaces;
  }

  /** 获取全局 ⚡ Cue 我的 聚合视图 */
  async getGlobalCue(): Promise<GlobalCueResponse> {
    return this.requestJson<GlobalCueResponse>('GET', '/api/v1/me/cue');
  }

  /**
   * 定位目标空间（优先使用显式参数或配置默认空间；若缺省则检查当前可见空间，
   * 仅授权 1 个空间时自动定位，多个空间时列出候选并明确提示）
   */
  async resolveSpace(explicitOrDefaultSpace?: string): Promise<string> {
    if (explicitOrDefaultSpace && explicitOrDefaultSpace.trim()) {
      return explicitOrDefaultSpace.trim();
    }
    const spaces = await this.listSpaces();
    if (spaces.length === 1 && spaces[0]) {
      return spaces[0].slug;
    }
    if (spaces.length === 0) {
      throw new Error('当前凭证无权访问任何空间，请先在 CueDo 中加入空间或检查 Token 空间白名单。');
    }
    const choices = spaces.map((s) => `  - ${s.slug} (${s.name})`).join('\n');
    throw new Error(
      `当前账号有多个可见空间，请通过 -s <slug> 指定，或运行 \`cuedo config set --space <slug>\` 设置默认空间：\n${choices}`,
    );
  }

  /** 读取个人工作队列，分组总数不受分页影响。 */
  async getTaskContext(space: string, query: TaskContextQuery) {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/context?limit=${query.limit}&offset=${query.offset}`;
    return TaskContextResponseSchema.parse(await this.requestJson('GET', path));
  }

  /** 列出空间内的任务 */
  async listItems(
    space: string,
    query: ListItemsQuery = {},
  ): Promise<{ items: ItemWithRelations[]; total: number }> {
    const params = new URLSearchParams();
    if (query.statuses && query.statuses.length > 0) {
      params.set('statuses', query.statuses.join(','));
    }
    if (query.parent_seq !== undefined) params.set('parent_seq', String(query.parent_seq));
    if (query.assignee) params.set('assignee', query.assignee);
    if (query.cue_to) params.set('cue_to', query.cue_to);
    if (query.tag) params.set('tag', query.tag);
    if (query.priority) params.set('priority', query.priority);
    if (query.keyword) params.set('keyword', query.keyword);
    if (query.include_canceled !== undefined) {
      params.set('include_canceled', query.include_canceled ? 'true' : 'false');
    }
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.offset !== undefined) params.set('offset', String(query.offset));

    const qs = params.toString();
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/items${qs ? `?${qs}` : ''}`;
    const res = await this.requestJson<
      { items: ItemWithRelations[]; total?: number } | ItemWithRelations[]
    >('GET', path);

    if (Array.isArray(res)) {
      return { items: res, total: res.length };
    }
    return {
      items: res.items,
      total: res.total ?? res.items.length,
    };
  }

  /** 读取单条任务完整活快照 */
  async getItem(space: string, seq: number): Promise<ItemWithRelations> {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/items/${seq}`;
    const res = await this.requestJson<{ item: ItemWithRelations } | ItemWithRelations>('GET', path);
    return 'item' in res ? res.item : res;
  }

  /** 读取任务的审计事件流水 */
  async getItemEvents(space: string, seq: number): Promise<ItemEvent[]> {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/items/${seq}/events`;
    const res = await this.requestJson<{ events: ItemEvent[] } | ItemEvent[]>('GET', path);
    return Array.isArray(res) ? res : res.events;
  }

  /** 确定性新建任务 */
  async createItem(
    space: string,
    payload: CreateItemRequest,
  ): Promise<{ item: ItemWithRelations; event_id: string }> {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/items`;
    const res = await this.requestJson<
      { item: ItemWithRelations; event_id?: string } | ItemWithRelations
    >('POST', path, payload);
    if ('item' in res) {
      return { item: res.item, event_id: res.event_id ?? '' };
    }
    return { item: res, event_id: '' };
  }

  /** 确定性增量更新任务（支持 expected_version CAS 校验） */
  async updateItem(
    space: string,
    seq: number,
    payload: UpdateItemRequest,
  ): Promise<{ item: ItemWithRelations; event_id: string; diff: EventDiff }> {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/items/${seq}`;
    const res = await this.requestJson<
      { item: ItemWithRelations; event_id?: string; diff?: EventDiff } | ItemWithRelations
    >('PATCH', path, payload);
    if ('item' in res) {
      return { item: res.item, event_id: res.event_id ?? '', diff: res.diff ?? {} };
    }
    return { item: res, event_id: '', diff: {} };
  }

  /** 语义化呼叫接口（推入 cue 状态呼叫验收/拍板） */
  async cueItem(
    space: string,
    seq: number,
    payload: CueItemRequest,
  ): Promise<{ item: ItemWithRelations; event_id: string }> {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/items/${seq}/cue`;
    const res = await this.requestJson<
      { item: ItemWithRelations; event_id?: string } | ItemWithRelations
    >('POST', path, payload);
    if ('item' in res) {
      return { item: res.item, event_id: res.event_id ?? '' };
    }
    return { item: res, event_id: '' };
  }

  /** 无状态自然语言指令入口 */
  async sendCommand(space: string, payload: CommandRequest): Promise<CommandResponse> {
    const path = `/api/v1/spaces/${encodeURIComponent(space)}/command`;
    return this.requestJson<CommandResponse>('POST', path, payload);
  }

  /** 上传本地文件作为附件 */
  async uploadAttachment(
    space: string,
    filePath: string,
    options: { itemSeq?: number; caption?: string } = {},
  ): Promise<Attachment> {
    const file = Bun.file(filePath);
    if (!(await file.exists())) {
      throw new Error(`本地文件不存在: ${filePath}`);
    }
    const filename = basename(filePath);
    const bytes = await file.arrayBuffer();
    const mimeType = file.type || 'application/octet-stream';
    const blob = new Blob([bytes], { type: mimeType });

    const form = new FormData();
    form.append('file', blob, filename);
    if (options.itemSeq !== undefined) {
      form.append('item_seq', String(options.itemSeq));
    }
    if (options.caption !== undefined && options.caption.trim() !== '') {
      form.append('caption', options.caption.trim());
    }

    const url = `${this.baseUrl}/api/v1/spaces/${encodeURIComponent(space)}/attachments`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${this.token}`,
          'User-Agent': `cuedo-cli/${CLI_VERSION}`,
        },
        body: form,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CueDoNetworkError(`上传附件失败 (${this.baseUrl}): ${msg}`);
    }

    const res = await this.handleJsonResponse<{ attachment: Attachment } | Attachment>(response);
    return 'attachment' in res ? res.attachment : res;
  }

  /**
   * 按 ID 下载附件到本地（安全处理 S3 302 预签名重定向：
   * 跟随跨域重定向时不携带 CueDo Bearer Token，防止凭证泄露）
   */
  async downloadAttachment(attachmentId: string): Promise<DownloadedAttachment> {
    const initialUrl = `${this.baseUrl}/api/v1/attachments/${encodeURIComponent(attachmentId)}`;
    let response: Response;
    try {
      response = await this.fetchImpl(initialUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'User-Agent': `cuedo-cli/${CLI_VERSION}`,
        },
        redirect: 'manual',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new CueDoNetworkError(`下载附件失败 (${this.baseUrl}): ${msg}`);
    }

    // 处理 S3 / R2 预签名 302 重定向（不透传 Authorization 头）
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new CueDoApiError({
          status: response.status,
          code: 'INTERNAL_ERROR',
          message: '附件下载重定向缺少 Location 响应头',
        });
      }
      const redirectUrl = new URL(location, initialUrl).toString();
      try {
        response = await this.fetchImpl(redirectUrl, {
          method: 'GET',
          headers: {
            'User-Agent': `cuedo-cli/${CLI_VERSION}`,
          },
          redirect: 'follow',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        throw new CueDoNetworkError(`下载预签名附件失败: ${msg}`);
      }
    }

    if (!response.ok) {
      // 复用统一错误解析逻辑抛出 CueDoApiError
      await this.handleJsonResponse<never>(response);
    }

    const mimeType =
      response.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream';
    const disposition = response.headers.get('content-disposition');
    const filename =
      parseFilenameFromDisposition(disposition) || deriveDefaultAttachmentFilename(attachmentId, mimeType);
    const buffer = await response.arrayBuffer();
    const data = new Uint8Array(buffer);

    return {
      data,
      filename,
      mimeType,
      sizeBytes: data.byteLength,
    };
  }
}

/** 兜底提取错误消息 */
function extractErrorMessage(json: unknown): string | undefined {
  if (!json || typeof json !== 'object') return undefined;
  const obj = json as Record<string, unknown>;
  if (obj.error && typeof obj.error === 'object') {
    const nested = obj.error as Record<string, unknown>;
    if (typeof nested.message === 'string') return nested.message;
  }
  if (typeof obj.message === 'string') return obj.message;
  return undefined;
}

/** 兜底提取错误详情 */
function extractErrorDetails(json: unknown): unknown {
  if (!json || typeof json !== 'object') return undefined;
  const obj = json as Record<string, unknown>;
  if (obj.error && typeof obj.error === 'object') {
    return (obj.error as Record<string, unknown>).details;
  }
  return undefined;
}

/** 根据 HTTP 状态码推断默认错误码 */
function statusToFallbackCode(status: number): ApiErrorCode | 'UNKNOWN_ERROR' {
  switch (status) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 412:
      return 'SETUP_REQUIRED';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 502:
      return 'LLM_ERROR';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'UNKNOWN_ERROR';
  }
}

/** 解析 Content-Disposition 响应头中的安全文件名（防目录穿越） */
export function parseFilenameFromDisposition(disposition: string | null): string | null {
  if (!disposition) return null;
  // 优先解析 RFC 5987 filename*=UTF-8''...
  const starMatch = /filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;]+)/i.exec(disposition);
  if (starMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(starMatch[1].trim().replace(/^["']|["']$/g, ''));
      const safe = sanitizeLocalFilename(decoded);
      if (safe) return safe;
    } catch {
      // 忽略解码失败并降级到普通 filename
    }
  }
  const plainMatch = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(disposition);
  const raw = plainMatch?.[1] ?? plainMatch?.[2];
  if (!raw) return null;
  return sanitizeLocalFilename(raw.trim());
}

/** 清理文件名，杜绝路径分隔符与目录穿越 */
function sanitizeLocalFilename(name: string): string | null {
  const base = basename(name.replace(/\\/g, '/')).replace(/[\x00-\x1f]/g, '').trim();
  if (!base || base === '.' || base === '..') return null;
  return base;
}

/** 无文件名头时根据附件 ID 与 MIME 类型推断默认落盘文件名 */
function deriveDefaultAttachmentFilename(attachmentId: string, mimeType: string): string {
  const extMap: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/svg+xml': '.svg',
    'application/pdf': '.pdf',
    'text/plain': '.txt',
    'text/markdown': '.md',
    'application/json': '.json',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'audio/mpeg': '.mp3',
  };
  const safeId = attachmentId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ext = extMap[mimeType.toLowerCase()] ?? '';
  return `attachment-${safeId || 'file'}${ext}`;
}

/** 辅助解析逗号分隔状态列表的公开类型复用 */
export type StatusFilter = ItemStatus[];
