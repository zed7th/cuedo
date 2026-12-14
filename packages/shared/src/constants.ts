// CueDo V1 核心常量与状态枚举定义

/** 任务完整状态枚举（4 个看板列 + 1 个隐藏归档态 canceled） */
export const ITEM_STATUSES = ['todo', 'doing', 'cue', 'done', 'canceled'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** Nano 看板展示的 4 列顺序 */
export const BOARD_COLUMNS = ['todo', 'doing', 'cue', 'done'] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** 活跃任务状态集合（默认列表、决策模型上下文、MCP active 资源使用） */
export const ACTIVE_ITEM_STATUSES = ['todo', 'doing', 'cue'] as const;

/** 任务优先级（研发标准 4 级：P0 紧急 / P1 高 / P2 中 / P3 低） */
export const ITEM_PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
export type ItemPriority = (typeof ITEM_PRIORITIES)[number];

/** 任务优先级标准代号 */
export type ItemPriorityCode = 'P0' | 'P1' | 'P2' | 'P3';

/** 优先级排序权重（数字越小优先级越高） */
export const PRIORITY_WEIGHT: Record<ItemPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

/** 优先级自解释元数据（供服务端、前端、CLI 统一复用） */
export interface ItemPriorityMeta {
  readonly value: ItemPriority;
  readonly code: ItemPriorityCode;
  readonly label: string;
  readonly shortLabel: string;
  readonly weight: number;
  readonly description: string;
}

/** 四级优先级标准元数据映射 */
export const ITEM_PRIORITY_META: Record<ItemPriority, ItemPriorityMeta> = {
  urgent: {
    value: 'urgent',
    code: 'P0',
    label: '紧急',
    shortLabel: 'P0 紧急',
    weight: 0,
    description: '阻断性缺陷、线上故障或需立即处理的最高优先级事项',
  },
  high: {
    value: 'high',
    code: 'P1',
    label: '高',
    shortLabel: 'P1 高',
    weight: 1,
    description: '重要需求、高优缺陷或当前迭代核心交付事项',
  },
  normal: {
    value: 'normal',
    code: 'P2',
    label: '中',
    shortLabel: 'P2 中',
    weight: 2,
    description: '常规开发与日常推进事项（默认级别）',
  },
  low: {
    value: 'low',
    code: 'P3',
    label: '低',
    shortLabel: 'P3 低',
    weight: 3,
    description: '可延后优化、锦上添花或低紧迫度事项',
  },
};

/** 参与者类型（人机同构） */
export const ACTOR_KINDS = ['human', 'agent'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

/** 空间成员角色（仅 owner 与 member） */
export const SPACE_ROLES = ['owner', 'member'] as const;
export type SpaceRole = (typeof SPACE_ROLES)[number];

/** 活快照关联产出链接类型 */
export const ITEM_LINK_KINDS = ['pr', 'commit', 'file', 'url'] as const;
export type ItemLinkKind = (typeof ITEM_LINK_KINDS)[number];

/** 审计事件来源 */
export const EVENT_SOURCES = ['web_chat', 'ui', 'mcp', 'cli', 'git_sync', 'api'] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

/** 审计事件类型 */
export const EVENT_TYPES = [
  'item.created',
  'item.updated',
  'item.status_changed',
  'item.cued',
  'item.assigned',
  'item.reverted',
  'external.synced',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** 默认 Outgoing Webhook 订阅事件集合 */
export const DEFAULT_WEBHOOK_EVENTS: readonly EventType[] = [
  'item.created',
  'item.cued',
  'item.status_changed',
  'item.assigned',
  'item.updated',
];

/** 附件存储驱动 */
export const STORAGE_DRIVERS = ['local', 's3'] as const;
export type StorageDriver = (typeof STORAGE_DRIVERS)[number];

/** 支持双向同步的 Git 托管平台 */
export const GIT_PROVIDERS = ['github', 'gitlab', 'gitea'] as const;
export type GitProvider = (typeof GIT_PROVIDERS)[number];

/** 外部 Issue 同步方向 */
export const SYNC_DIRECTIONS = ['bidirectional', 'pull_only', 'push_only'] as const;
export type SyncDirection = (typeof SYNC_DIRECTIONS)[number];

/** Webhook 投递任务状态 */
export const WEBHOOK_DELIVERY_STATUSES = ['pending', 'success', 'failed'] as const;
export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

/** 无状态决策模型 Provider 类型 */
export const LLM_PROVIDERS = ['openai_compatible', 'anthropic'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

/** 决策模型动作置信度 */
export const ROUTER_CONFIDENCES = ['high', 'medium', 'low'] as const;
export type RouterConfidence = (typeof ROUTER_CONFIDENCES)[number];

/** 决策模型 6 个正交原子动作名 */
export const ROUTER_ACTION_TYPES = [
  'create',
  'update',
  'set_status',
  'query',
  'undo',
  'clarify',
] as const;
export type RouterActionType = (typeof ROUTER_ACTION_TYPES)[number];

/** SSE 实时推送事件名 */
export const SSE_EVENT_TYPES = [
  'connected',
  'heartbeat',
  'item.created',
  'item.updated',
  'item.status_changed',
  'item.cued',
  'item.reverted',
  'item.comment_changed',
  'space.updated',
  'space.member_changed',
] as const;
export type SseEventType = (typeof SSE_EVENT_TYPES)[number];

/** 统一 API 错误码 */
export const API_ERROR_CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN',
  'FORBIDDEN_SPACE',
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'CONFLICT',
  'VERSION_CONFLICT',
  'SETUP_REQUIRED',
  'ALREADY_INITIALIZED',
  'PAYLOAD_TOO_LARGE',
  'LLM_ERROR',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** 标识符校验正则与业务限制常量 */
export const HANDLE_REGEX = /^[a-z0-9][a-z0-9_-]{1,31}$/;
export const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{0,47}$/;
export const TEMP_REF_REGEX = /^\$new_\d+$/;

export const MAX_TITLE_LENGTH = 200;
export const MAX_TAGS_COUNT = 20;
export const MAX_TAG_LENGTH = 40;
export const MAX_NOTES_COUNT = 50;
export const DEFAULT_MAX_UPLOAD_MB = 50;

/** API Token 明文前缀与展示前缀长度 */
export const API_TOKEN_PREFIX = 'cd_';
export const API_TOKEN_DISPLAY_PREFIX_LENGTH = 11;

/** Outgoing Webhook 最大尝试次数及指数退避间隔（秒） */
export const WEBHOOK_MAX_ATTEMPTS = 5;
export const WEBHOOK_RETRY_DELAYS_SEC = [0, 10, 60, 300, 1800] as const;

/** Outgoing Webhook 标准 HTTP 签名请求头 */
export const WEBHOOK_HEADERS = {
  EVENT: 'X-CueDo-Event',
  DELIVERY: 'X-CueDo-Delivery',
  TIMESTAMP: 'X-CueDo-Timestamp',
  SIGNATURE: 'X-CueDo-Signature',
} as const;

/** 支持直传多模态视觉模型的图片 MIME 列表 */
export const MULTIMODAL_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

/** MCP 工具名与只读 Resource URI 模板 */
export const MCP_TOOL_NAMES = [
  'list_tasks',
  'get_task',
  'create_task',
  'update_task',
  'cue_task',
] as const;
export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

export const MCP_RESOURCE_TEMPLATES = {
  SPACE_ACTIVE: 'cuedo://spaces/{slug}/active',
  TASK_SNAPSHOT: 'cuedo://spaces/{slug}/tasks/{seq}',
} as const;
