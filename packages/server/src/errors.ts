import type { ApiErrorCode } from '@cuedo/shared';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/**
 * 统一业务异常类，用于向 HTTP 响应层传递标准错误码、状态码与结构化详情
 */
export class AppError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: ApiErrorCode;
  public readonly details?: unknown;

  constructor(
    status: ContentfulStatusCode,
    code: ApiErrorCode,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** 构造统一错误响应 JSON 负载 */
export function buildErrorPayload(
  code: ApiErrorCode,
  message: string,
  details?: unknown,
) {
  const error: { code: ApiErrorCode; message: string; details?: unknown } = {
    code,
    message,
  };
  if (details !== undefined) {
    error.details = details;
  }
  return { error };
}

/** 快捷工厂方法 */
export const Errors = {
  unauthorized: (message = '未登录或凭证无效') =>
    new AppError(401, 'UNAUTHORIZED', message),
  forbidden: (message = '无权执行该操作') =>
    new AppError(403, 'FORBIDDEN', message),
  forbiddenSpace: (message = '无权访问目标空间') =>
    new AppError(403, 'FORBIDDEN_SPACE', message),
  notFound: (message = '目标资源不存在') =>
    new AppError(404, 'NOT_FOUND', message),
  validation: (message: string, details?: unknown) =>
    new AppError(400, 'VALIDATION_ERROR', message, details),
  conflict: (message: string, details?: unknown) =>
    new AppError(409, 'CONFLICT', message, details),
  versionConflict: (details: unknown, message = '任务版本已过期，请基于最新版本重试') =>
    new AppError(409, 'VERSION_CONFLICT', message, details),
  setupRequired: (message = '实例尚未完成初始化') =>
    new AppError(412, 'SETUP_REQUIRED', message),
  alreadyInitialized: (message = '实例已完成初始化，禁止重复设置') =>
    new AppError(409, 'ALREADY_INITIALIZED', message),
  payloadTooLarge: (message = '上传内容超过大小限制') =>
    new AppError(413, 'PAYLOAD_TOO_LARGE', message),
  llmError: (message: string, details?: unknown) =>
    new AppError(502, 'LLM_ERROR', message, details),
  internal: (message = '服务器内部错误') =>
    new AppError(500, 'INTERNAL_ERROR', message),
};
