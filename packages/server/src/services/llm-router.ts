import { and, eq, inArray } from 'drizzle-orm';
import {
  MULTIMODAL_IMAGE_MIME_TYPES,
  RouterOutputSchema,
  formatItemCompactLine,
  formatSeq,
  normalizeHandle,
  normalizeTags,
  type ClarifyAction,
  type CommandRequest,
  type CommandResponse,
  type CreateAction,
  type EventSource,
  type ExecutedActionResult,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type RouterAction,
  type RouterOutput,
  type TargetSeqRef,
  type TestLlmResponse,
} from '@cuedo/shared';
import type { AppDb } from '../db/index.ts';
import { attachments, spaces } from '../db/schema.ts';
import { Errors } from '../errors.ts';
import type { BlobStoreManager } from './blob-store.ts';
import type { ItemService } from './item-service.ts';
import type { LlmRuntimeConfig, SettingsService } from './settings.ts';
import { listSpaceMembers } from './space-service.ts';

const IMAGE_MIME_SET = new Set<string>(MULTIMODAL_IMAGE_MIME_TYPES);
const MAX_MULTIMODAL_IMAGE_BYTES = 8 * 1024 * 1024;

interface LoadedImagePart {
  id: string;
  filename: string;
  mimeType: string;
  base64: string;
}

/** 构造无状态决策路由模型的 System Prompt（严格 6 个正交原子动作） */
function buildRouterSystemPrompt(): string {
  return `你是 CueDo 的无状态任务决策路由引擎。你必须将用户的一句话指令（及可选截图/附件）准确路由为 1~10 个正交原子动作，并仅输出合法的 JSON 对象（不要输出 Markdown 代码块或任何多余解释）。

## 输出 JSON 契约
{
  "confidence": "high" | "medium" | "low",
  "actions": [ ...RouterAction ],
  "reply": "一句话简洁中文执行回执（<=120字）"
}

## 6 个正交原子动作（type）
1. "create": 新建任务
   { "type": "create", "temp_ref"?: "$new_1", "title": "一句话标题", "status"?: "todo"|"doing"|"cue"|"done", "priority"?: "urgent"|"high"|"normal"|"low", "tags"?: ["auth"], "assignee"?: "handle"|null, "cue_to"?: "handle"|null, "parent_seq"?: 12|"$new_1"|null, "due_at"?: "ISO8601"|null, "body"?: "背景与目标", "notes"?: ["验收要点"], "progress"?: "最新进展"|null, "links"?: [{"label":"","uri":"","kind":"pr"|"commit"|"file"|"url"}], "attachment_ids"?: ["id"], "attachment_captions"?: { "attachment_id": "简短图注" } }
2. "update": 增量更新任务（保留未提及字段）
   { "type": "update", "target_seq": 12|"$new_1", "title"?: "...", "body_mode"?: "keep"|"replace"|"merge", "body"?: "...", "add_notes"?: ["..."], "remove_notes"?: ["..."], "progress"?: "..."|null, "add_links"?: [...], "remove_link_uris"?: [...], "add_attachment_ids"?: [...], "attachment_captions"?: {...}, "priority"?: "urgent"|"high"|"normal"|"low", "tags_add"?: [...], "tags_remove"?: [...], "assignee"?: "handle"|null, "cue_to"?: "handle"|null, "parent_seq"?: 12|"$new_1"|null, "due_at"?: "ISO8601"|null }
3. "set_status": 状态流转（含呼叫 cue）
   { "type": "set_status", "target_seq": 12|"$new_1", "status": "todo"|"doing"|"cue"|"done"|"canceled", "cue_to"?: "handle"|null, "progress"?: "..."|null, "add_links"?: [...] }
4. "query": 结构化查询（由后端直查 SQLite）
   { "type": "query", "statuses"?: [...], "assignee"?: "handle"|"me"|"unassigned", "cue_to"?: "handle"|"me", "tag"?: "...", "priority"?: "urgent"|"high"|"normal"|"low", "keyword"?: "...", "due_before"?: "ISO8601", "limit"?: 30 }
5. "undo": 撤销最近变更
   { "type": "undo", "target_seq"?: 12 }
6. "clarify": 仅当用户指代严重模糊且无法从上下文或 focused_item_seq 确定目标任务时产出
   { "type": "clarify", "reason": "说明模糊点", "candidates": [{"seq": 12, "title": "...", "status": "todo"}], "allow_create_new": true|false, "pending_action": { "type": "update"|"set_status"|"create", "target_seq": 0, ... }, "fallback_create_action"?: { "type": "create", ... } }

## 核心规则
- 成员 handle 必须来自当前空间成员列表（不要带 @ 前缀）。
- 问题分级采用研发标准 4 级（未提及紧迫程度时默认 "normal" 或省略）：
  - "urgent"（P0 紧急）：P0、紧急、加急、阻断、线上故障、blocker、马上处理
  - "high"（P1 高）：P1、高、高优、高优先级、优先、重要、尽快
  - "normal"（P2 中）：P2、中、普通、一般、常规
  - "low"（P3 低）：P3、低、低优、低优先级、延后、不急
- 若用户提到“给 @xx 看/过目/验收/拍板/cue”，使用 status="cue" 并设置 cue_to="xx"（未指定人时可省略 cue_to）。
- 若用户要求对已有任务的详细描述做补充融合，请使用 update 且设置 body_mode="merge"。
- 若输入包含图片附件，请看图提炼任务标题/正文要点，并将图片 ID 挂载到 attachment_ids / add_attachment_ids，同时在 attachment_captions 中为每张图片生成一句简短中文图注。
- 复合指令（如建父任务再建子任务）请用 temp_ref="$new_1" 串联后续动作。`;
}

/** 从模型输出文本中稳健提取 JSON 对象 */
function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('模型输出不是合法 JSON');
  }
}

/** 将中文/英文状态词映射为标准 ItemStatus */
function parseStatusWord(raw: string): ItemStatus | null {
  const s = raw.trim().toLowerCase();
  if (['todo', '待办', '重开', '退回', 'reopen'].includes(s)) return 'todo';
  if (['doing', '进行中', '在做', '开始', '认领', 'start', 'wip'].includes(s))
    return 'doing';
  if (['cue', '验收', '过目', '拍板', '呼叫', 'review'].includes(s)) return 'cue';
  if (['done', '完成', '过了', '通过', '关闭', '搞定', 'finish', 'close'].includes(s))
    return 'done';
  if (['canceled', 'cancel', 'cancelled', '取消', '作废', '删除'].includes(s))
    return 'canceled';
  return null;
}

/**
 * 规格 5.3 节：未配置 LLM API Key 时的确定性降级规则解析器（支持常用中英文快捷指令）
 */
export function parseFallbackCommand(
  input: CommandRequest,
  memberHandles: Set<string>,
): RouterOutput {
  const text = (input.text ?? '').trim();
  const attachmentIds = input.attachment_ids ?? [];
  const focusedSeq = input.focused_item_seq ?? null;

  // 1. 撤销指令：undo / 撤销 / 撤回 [可选 #seq]
  const undoMatch = /^(?:undo|撤销|撤回)(?:\s+#?(\d+))?$/i.exec(text);
  if (undoMatch) {
    const seq = undoMatch[1] ? Number.parseInt(undoMatch[1], 10) : undefined;
    return {
      confidence: 'high',
      actions: [{ type: 'undo', ...(seq ? { target_seq: seq } : {}) }],
      reply: seq ? `已撤销 #${seq} 的最近一次变更` : '已撤销最近一次变更',
    };
  }

  // 2. 查询指令：? 关键词 / ？关键词 / /q 关键词 / 查 关键词
  const queryMatch = /^(?:[?？]|\/q|查询?|搜(?:索)?)\s*(.*)$/i.exec(text);
  if (queryMatch) {
    const keyword = (queryMatch[1] ?? '').trim();
    return {
      confidence: 'high',
      actions: [
        {
          type: 'query',
          ...(keyword ? { keyword } : {}),
          limit: 30,
        },
      ],
      reply: keyword ? `已按关键词「${keyword}」检索任务` : '已列出当前空间活跃任务',
    };
  }

  // 3. 状态流转（形式 A）：#<seq> <status> [@cue_to] [说明...]
  const statusAfterSeq =
    /^#?(\d+)\s+(todo|doing|cue|done|canceled|cancel|待办|重开|退回|开始|在做|进行中|完成|过了|通过|搞定|取消|作废|验收|过目|呼叫)(?:\s+(.*))?$/i.exec(
      text,
    );
  if (statusAfterSeq) {
    const targetSeq = Number.parseInt(statusAfterSeq[1]!, 10);
    const status = parseStatusWord(statusAfterSeq[2]!);
    if (status) {
      const rest = (statusAfterSeq[3] ?? '').trim();
      const { cueTo, progress } = extractCueRest(rest, memberHandles);
      return {
        confidence: 'high',
        actions: [
          {
            type: 'set_status',
            target_seq: targetSeq,
            status,
            ...(status === 'cue' && cueTo ? { cue_to: cueTo } : {}),
            ...(progress ? { progress } : {}),
          },
        ],
        reply: `已将 #${targetSeq} 更新为 ${status}`,
      };
    }
  }

  // 4. 状态流转（形式 B）：完成 #1 / 过了 #1 / 开始 #1 / cue #1 @zed 原因 / 取消 #1
  const statusBeforeSeq =
    /^(todo|doing|cue|done|canceled|cancel|待办|重开|退回|开始|在做|进行中|完成|过了|通过|搞定|取消|作废|验收|过目|呼叫)\s+#?(\d+)(?:\s+(.*))?$/i.exec(
      text,
    );
  if (statusBeforeSeq) {
    const status = parseStatusWord(statusBeforeSeq[1]!);
    const targetSeq = Number.parseInt(statusBeforeSeq[2]!, 10);
    if (status) {
      const rest = (statusBeforeSeq[3] ?? '').trim();
      const { cueTo, progress } = extractCueRest(rest, memberHandles);
      return {
        confidence: 'high',
        actions: [
          {
            type: 'set_status',
            target_seq: targetSeq,
            status,
            ...(status === 'cue' && cueTo ? { cue_to: cueTo } : {}),
            ...(progress ? { progress } : {}),
          },
        ],
        reply: `已将 #${targetSeq} 更新为 ${status}`,
      };
    }
  }

  // 5. 若前端聚焦了某条任务，支持直接说“完成 / 过了 / 开始 / 取消 / cue @zed 原因”
  if (focusedSeq) {
    const focusedStatusMatch =
      /^(todo|doing|cue|done|canceled|cancel|待办|重开|退回|开始|在做|进行中|完成|过了|通过|搞定|取消|作废|验收|过目|呼叫)(?:\s+(.*))?$/i.exec(
        text,
      );
    if (focusedStatusMatch) {
      const status = parseStatusWord(focusedStatusMatch[1]!);
      if (status) {
        const rest = (focusedStatusMatch[2] ?? '').trim();
        const { cueTo, progress } = extractCueRest(rest, memberHandles);
        return {
          confidence: 'high',
          actions: [
            {
              type: 'set_status',
              target_seq: focusedSeq,
              status,
              ...(status === 'cue' && cueTo ? { cue_to: cueTo } : {}),
              ...(progress ? { progress } : {}),
            },
          ],
          reply: `已将 #${focusedSeq} 更新为 ${status}`,
        };
      }
    }
  }

  // 6. 默认回退为新建任务：首行作标题，其余行入 body，自动提取 @handle / #tag / 优先级 / 附件
  const lines = text ? text.split(/\r?\n/) : [];
  let titleLine = (lines[0] ?? '').trim();
  const bodyLines = lines.slice(1).join('\n').trim();

  // 提取文中的 @handle（仅匹配当前空间成员）
  let assignee: string | undefined;
  titleLine = titleLine
    .replace(/@([a-zA-Z0-9_-]{2,32})/g, (full, h: string) => {
      const norm = normalizeHandle(h);
      if (!assignee && memberHandles.has(norm)) {
        assignee = norm;
        return '';
      }
      return full;
    })
    .trim();

  // 提取 #标签（避免误伤纯数字 #12）
  const rawTags: string[] = [];
  titleLine = titleLine
    .replace(/#([a-zA-Z\u4e00-\u9fff][a-zA-Z0-9_\-\u4e00-\u9fff]{0,39})/g, (_full, tag: string) => {
      rawTags.push(tag);
      return '';
    })
    .trim();

  // 提取四级优先级关键词（P0 urgent > P1 high > P3 low > P2 normal）
  const priority = detectFallbackPriority(text);

  const finalTitle =
    titleLine.replace(/\s{2,}/g, ' ').trim().slice(0, 200) ||
    (attachmentIds.length > 0 ? '来自附件的新任务' : '未命名任务');

  const createAction: CreateAction = {
    type: 'create',
    title: finalTitle,
    ...(priority ? { priority } : {}),
    ...(rawTags.length > 0 ? { tags: normalizeTags(rawTags) } : {}),
    ...(assignee ? { assignee } : {}),
    ...(bodyLines ? { body: bodyLines } : {}),
    ...(attachmentIds.length > 0 ? { attachment_ids: attachmentIds } : {}),
  };

  return {
    confidence: 'medium',
    actions: [createAction],
    reply: `已创建任务「${finalTitle}」（当前未配置 LLM，已使用规则模式；可在设置中配置 LLM 解锁完整自然语言路由）`,
  };
}

/** 从文本中识别四级优先级关键词（P0 urgent / P1 high / P2 normal / P3 low） */
function detectFallbackPriority(text: string): ItemPriority | undefined {
  if (/\b(?:urgent|p0)\b|紧急|加急|阻断|线上故障/i.test(text)) {
    return 'urgent';
  }
  if (/\b(?:high|p1)\b|高优先级|高优|重要|(?<!低|中|普通)优先(?!级)/i.test(text)) {
    return 'high';
  }
  if (/\b(?:low|p3)\b|低优先级|低优|延后|不急/i.test(text)) {
    return 'low';
  }
  if (/\b(?:normal|p2)\b|中优先级|普通优先级/i.test(text)) {
    return 'normal';
  }
  return undefined;
}

/** 从 cue 附加文本中提取可选的 @handle 与进展说明 */
function extractCueRest(
  rest: string,
  memberHandles: Set<string>,
): { cueTo?: string; progress?: string } {
  if (!rest) return {};
  let cueTo: string | undefined;
  const cleaned = rest
    .replace(/@([a-zA-Z0-9_-]{2,32})/, (full, h: string) => {
      const norm = normalizeHandle(h);
      if (memberHandles.has(norm)) {
        cueTo = norm;
        return '';
      }
      return full;
    })
    .trim();
  return {
    ...(cueTo ? { cueTo } : {}),
    ...(cleaned ? { progress: cleaned } : {}),
  };
}

/**
 * 无状态决策路由引擎：极瘦上下文组装、双 Provider 调用、多模态贴图回填、零历史正文归并、复合动作执行
 */
export class LlmRouterService {
  private readonly db: AppDb;
  private readonly settings: SettingsService;
  private readonly itemService: ItemService;
  private readonly blobStore: BlobStoreManager;
  private readonly fetchFn: typeof fetch;

  constructor(
    db: AppDb,
    settings: SettingsService,
    itemService: ItemService,
    blobStore: BlobStoreManager,
    fetchFn: typeof fetch = fetch,
  ) {
    this.db = db;
    this.settings = settings;
    this.itemService = itemService;
    this.blobStore = blobStore;
    this.fetchFn = fetchFn;
  }

  /** 执行 POST /api/v1/spaces/:spaceId/command 全流程 */
  async executeCommand(
    space: typeof spaces.$inferSelect,
    actorId: string,
    actorHandle: string,
    request: CommandRequest,
  ): Promise<CommandResponse> {
    const source: EventSource = request.source ?? 'web_chat';

    // 1. 若前端回传了 clarify 点选后的 resolved_action，零二次 LLM 直接落库执行
    if (request.resolved_action) {
      return this.executeActionsBatch(
        space,
        actorId,
        [request.resolved_action],
        'high',
        '已按所选操作完成执行',
        source,
        request.text ?? null,
        false,
        request.attachment_ids ?? [],
      );
    }

    const members = listSpaceMembers(this.db, space.id);
    const memberHandles = new Set(members.map((m) => m.actor.handle));

    // 2. 未配置 LLM API Key 时，自动走确定性降级规则解析器，开箱即用不报错
    if (!this.settings.isLlmConfigured()) {
      const fallback = parseFallbackCommand(request, memberHandles);
      return this.executeActionsBatch(
        space,
        actorId,
        fallback.actions,
        fallback.confidence,
        fallback.reply,
        source,
        request.text ?? null,
        true,
        request.attachment_ids ?? [],
      );
    }

    // 3. 实时组装极瘦上下文（严禁塞入任何历史聊天与 Event 流水）
    const contextItems = this.itemService.getCompactContextItems(space.id);
    const memberCompact = members
      .map((m) => `@${m.actor.handle}(${m.actor.kind})`)
      .join(', ');
    const taskLines =
      contextItems.length > 0
        ? contextItems
            .map((it) =>
              formatItemCompactLine({
                seq: it.seq,
                title: it.title,
                status: it.status,
                priority: it.priority,
                tags: it.tags,
                assignee_handle: it.assignee?.handle ?? null,
                cue_to_handle: it.cue_to?.handle ?? null,
                due_at: it.due_at,
              }),
            )
            .join('\n')
        : '（当前空间暂无活跃任务）';

    // 加载附件元数据与视觉多模态图片
    const { imageParts, nonImageSummaries } = await this.loadAttachmentParts(
      space.id,
      request.attachment_ids ?? [],
    );

    const userContextLines = [
      `当前时间: ${new Date().toISOString()}`,
      `发送者: @${actorHandle}`,
      `当前空间: ${space.name} (slug=${space.slug})`,
      ...(request.focused_item_seq
        ? [`当前聚焦任务: #${request.focused_item_seq}`]
        : []),
      `空间成员: ${memberCompact || '无'}`,
      `活跃任务索引:\n${taskLines}`,
    ];

    if (imageParts.length > 0) {
      userContextLines.push(
        `随附图片附件: ${imageParts
          .map((img) => `[图片 id=${img.id} filename=${img.filename} mime=${img.mimeType}]`)
          .join(', ')}`,
      );
    }
    if (nonImageSummaries.length > 0) {
      userContextLines.push(`随附非图片附件: ${nonImageSummaries.join(', ')}`);
    }

    userContextLines.push(`用户指令:\n${request.text?.trim() || '（仅发送了附件）'}`);
    const userPromptText = userContextLines.join('\n\n');

    // 4. 调用 LLM 获取结构化 RouterOutput
    const llmConfig = this.settings.getLlmConfig();
    const routerOutput = await this.callRouterLlm(
      llmConfig,
      buildRouterSystemPrompt(),
      userPromptText,
      imageParts,
    );

    // 5. 顺序执行动作列表
    return this.executeActionsBatch(
      space,
      actorId,
      routerOutput.actions,
      routerOutput.confidence,
      routerOutput.reply,
      source,
      request.text ?? null,
      false,
      request.attachment_ids ?? [],
    );
  }

  /** 读取请求携带的附件，图片转 base64 多模态块，非图片转文本摘要 */
  private async loadAttachmentParts(
    spaceId: string,
    attachmentIds: readonly string[],
  ): Promise<{ imageParts: LoadedImagePart[]; nonImageSummaries: string[] }> {
    const imageParts: LoadedImagePart[] = [];
    const nonImageSummaries: string[] = [];
    if (attachmentIds.length === 0) return { imageParts, nonImageSummaries };

    const rows = this.db
      .select()
      .from(attachments)
      .where(
        and(
          eq(attachments.spaceId, spaceId),
          inArray(attachments.id, [...attachmentIds]),
        ),
      )
      .all();

    for (const row of rows) {
      if (
        IMAGE_MIME_SET.has(row.mimeType.toLowerCase()) &&
        row.sizeBytes <= MAX_MULTIMODAL_IMAGE_BYTES
      ) {
        try {
          const store = this.blobStore.getStoreByDriver(row.storageDriver);
          const got = await store.get(row.storageKey);
          if (got) {
            const bytes = await new Response(got.stream).arrayBuffer();
            imageParts.push({
              id: row.id,
              filename: row.filename,
              mimeType: row.mimeType,
              base64: Buffer.from(bytes).toString('base64'),
            });
            continue;
          }
        } catch {
          // 读图失败时降级为文本摘要，不中断主命令
        }
      }
      nonImageSummaries.push(
        `[附件 id=${row.id} filename=${row.filename} mime=${row.mimeType}]`,
      );
    }

    return { imageParts, nonImageSummaries };
  }

  /** 调用 OpenAI-Compatible 或 Anthropic 接口并做严格 Zod 校验 */
  private async callRouterLlm(
    config: LlmRuntimeConfig,
    systemPrompt: string,
    userPrompt: string,
    imageParts: readonly LoadedImagePart[],
  ): Promise<RouterOutput> {
    const rawText = await this.invokeLlmText(
      config,
      systemPrompt,
      userPrompt,
      imageParts,
      true,
    );

    let parsedJson: unknown;
    try {
      parsedJson = extractJsonObject(rawText);
    } catch (err) {
      throw Errors.llmError('决策模型返回了非 JSON 内容', {
        raw: rawText.slice(0, 500),
        reason: err instanceof Error ? err.message : String(err),
      });
    }

    const validated = RouterOutputSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw Errors.llmError('决策模型输出不符合 RouterOutput 契约', {
        issues: validated.error.issues,
      });
    }
    return validated.data;
  }

  /** 底层统一 LLM 调用函数（支持 openai_compatible 与 anthropic 双协议） */
  private async invokeLlmText(
    config: LlmRuntimeConfig,
    systemPrompt: string,
    userPrompt: string,
    imageParts: readonly LoadedImagePart[],
    expectJson: boolean,
  ): Promise<string> {
    if (!config.apiKey.trim()) {
      throw Errors.llmError('未配置 LLM API Key');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);

    try {
      if (config.provider === 'anthropic') {
        const base = config.baseUrl || 'https://api.anthropic.com';
        const endpoint = base.endsWith('/v1')
          ? `${base}/messages`
          : base.endsWith('/messages')
            ? base
            : `${base}/v1/messages`;

        const content: unknown[] = [{ type: 'text', text: userPrompt }];
        for (const img of imageParts) {
          content.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mimeType,
              data: img.base64,
            },
          });
        }

        const res = await this.fetchFn(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: config.model,
            max_tokens: 2048,
            temperature: 0.1,
            system: systemPrompt,
            messages: [{ role: 'user', content }],
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          throw Errors.llmError(
            `Anthropic 接口请求失败（HTTP ${res.status}）`,
            errBody.slice(0, 500),
          );
        }

        const data = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const textBlock = data.content?.find((b) => b.type === 'text')?.text;
        if (!textBlock) {
          throw Errors.llmError('Anthropic 返回为空');
        }
        return textBlock;
      }

      // openai_compatible（兼容 OpenAI / DeepSeek / OpenRouter / Gemini / Ollama）
      const base = config.baseUrl || 'https://api.openai.com/v1';
      const endpoint = base.endsWith('/chat/completions')
        ? base
        : `${base}/chat/completions`;

      const userContent: unknown =
        imageParts.length > 0
          ? [
              { type: 'text', text: userPrompt },
              ...imageParts.map((img) => ({
                type: 'image_url',
                image_url: {
                  url: `data:${img.mimeType};base64,${img.base64}`,
                },
              })),
            ]
          : userPrompt;

      const reqBody: Record<string, unknown> = {
        model: config.model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      };
      if (expectJson) {
        reqBody.response_format = { type: 'json_object' };
      }

      let res = await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });

      // 部分兼容接口（如早期 Ollama 或代理）不支持 response_format，遇 400 自动剥离重试一次
      if (!res.ok && expectJson && res.status === 400) {
        const errPreview = await res.text().catch(() => '');
        if (/response_format/i.test(errPreview)) {
          delete reqBody.response_format;
          res = await this.fetchFn(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify(reqBody),
            signal: controller.signal,
          });
        } else {
          throw Errors.llmError(
            `LLM 接口请求失败（HTTP ${res.status}）`,
            errPreview.slice(0, 500),
          );
        }
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw Errors.llmError(
          `LLM 接口请求失败（HTTP ${res.status}）`,
          errBody.slice(0, 500),
        );
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw Errors.llmError('LLM 返回消息内容为空');
      }
      return content;
    } catch (err) {
      if (err instanceof Error && err.name === 'AppError') throw err;
      throw Errors.llmError(
        `调用 LLM 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  /** body_mode='merge' 时执行单步零历史正文归并 */
  private async mergeBodySingleStep(
    existingBody: string,
    incomingBody: string,
  ): Promise<string> {
    const oldTrimmed = existingBody.trim();
    const newTrimmed = incomingBody.trim();
    if (!oldTrimmed) return newTrimmed;
    if (!newTrimmed) return oldTrimmed;

    if (!this.settings.isLlmConfigured()) {
      return `${oldTrimmed}\n\n${newTrimmed}`;
    }

    try {
      const config = this.settings.getLlmConfig();
      const merged = await this.invokeLlmText(
        config,
        '你是一个极简文档编辑助手。请将「原有正文」与「补充或变更内容」无损归并为一份干净、无重复的 Markdown 正文。仅输出最终正文内容，不要输出多余寒暄。',
        `【原有正文】\n${oldTrimmed}\n\n【补充或变更内容】\n${newTrimmed}`,
        [],
        false,
      );
      return merged.trim() || `${oldTrimmed}\n\n${newTrimmed}`;
    } catch {
      // 归并调用异常时优雅退回段落拼接，不丢失信息
      return `${oldTrimmed}\n\n${newTrimmed}`;
    }
  }

  /** 将多模态视觉模型提取的 attachment_captions 回填至 attachments 表 */
  private applyAttachmentCaptions(
    spaceId: string,
    captions?: Record<string, string>,
  ): void {
    if (!captions) return;
    for (const [attId, caption] of Object.entries(captions)) {
      const cleaned = caption.trim().slice(0, 1000);
      if (!cleaned) continue;
      this.db
        .update(attachments)
        .set({ caption: cleaned })
        .where(and(eq(attachments.id, attId), eq(attachments.spaceId, spaceId)))
        .run();
    }
  }

  /** 解析动作中的 target_seq / parent_seq（支持真实数字短号或 $new_1 临时引用） */
  private resolveSeqRef(
    ref: TargetSeqRef,
    tempRefMap: Map<string, number>,
  ): number {
    if (typeof ref === 'number') return ref;
    const resolved = tempRefMap.get(ref);
    if (!resolved) {
      throw Errors.validation(`无法解析临时任务引用 ${ref}`);
    }
    return resolved;
  }

  /** 顺序执行一批 RouterAction，支持 $new_1 串联、多模态图注回填、直查 SQLite 与 Clarify 透传 */
  private async executeActionsBatch(
    space: typeof spaces.$inferSelect,
    actorId: string,
    actions: readonly RouterAction[],
    confidence: RouterOutput['confidence'],
    reply: string,
    source: EventSource,
    rawInput: string | null,
    usedFallback: boolean,
    requestAttachmentIds: readonly string[],
  ): Promise<CommandResponse> {
    const tempRefMap = new Map<string, number>();
    const executedActions: ExecutedActionResult[] = [];
    const undoableEventIds: string[] = [];
    let queryResult: ItemWithRelations[] | undefined;
    let clarification: ClarifyAction | null = null;

    for (const action of actions) {
      if (action.type === 'create') {
        this.applyAttachmentCaptions(space.id, action.attachment_captions);
        const parentSeq =
          action.parent_seq !== undefined && action.parent_seq !== null
            ? this.resolveSeqRef(action.parent_seq, tempRefMap)
            : null;
        const attIds =
          action.attachment_ids && action.attachment_ids.length > 0
            ? action.attachment_ids
            : requestAttachmentIds.length > 0 && actions.length === 1
              ? [...requestAttachmentIds]
              : undefined;

        const created = this.itemService.createItem(
          space,
          actorId,
          {
            title: action.title,
            status: action.status,
            priority: action.priority,
            tags: action.tags,
            assignee_handle: action.assignee,
            cue_to_handle: action.cue_to,
            parent_seq: parentSeq,
            due_at: action.due_at,
            body: action.body,
            notes: action.notes,
            progress: action.progress,
            links: action.links,
            attachment_ids: attIds,
            source,
            raw_input: rawInput,
          },
          source,
        );

        if (action.temp_ref) {
          tempRefMap.set(action.temp_ref, created.item.seq);
        }
        undoableEventIds.push(created.event_id);
        executedActions.push({
          type: 'create',
          item: created.item,
          event_id: created.event_id,
        });
        continue;
      }

      if (action.type === 'update') {
        const targetSeq = this.resolveSeqRef(action.target_seq, tempRefMap);
        this.applyAttachmentCaptions(space.id, action.attachment_captions);

        let nextBody: string | undefined;
        if (action.body !== undefined && action.body_mode !== 'keep') {
          if (action.body_mode === 'merge') {
            const current = this.itemService.getItemBySeq(space.id, targetSeq);
            nextBody = await this.mergeBodySingleStep(
              current.snapshot.body,
              action.body,
            );
          } else {
            nextBody = action.body;
          }
        }

        const parentSeq =
          action.parent_seq === undefined
            ? undefined
            : action.parent_seq === null
              ? null
              : this.resolveSeqRef(action.parent_seq, tempRefMap);

        const addAttIds =
          action.add_attachment_ids && action.add_attachment_ids.length > 0
            ? action.add_attachment_ids
            : requestAttachmentIds.length > 0 && actions.length === 1
              ? [...requestAttachmentIds]
              : undefined;

        const updated = this.itemService.updateItem(
          space,
          targetSeq,
          actorId,
          {
            title: action.title,
            body: nextBody,
            add_notes: action.add_notes,
            remove_notes: action.remove_notes,
            progress: action.progress,
            add_links: action.add_links,
            remove_link_uris: action.remove_link_uris,
            add_attachment_ids: addAttIds,
            priority: action.priority,
            tags_add: action.tags_add,
            tags_remove: action.tags_remove,
            assignee_handle: action.assignee,
            cue_to_handle: action.cue_to,
            parent_seq: parentSeq,
            due_at: action.due_at,
            source,
            raw_input: rawInput,
          },
          source,
        );
        undoableEventIds.push(updated.event_id);
        executedActions.push({
          type: 'update',
          item: updated.item,
          event_id: updated.event_id,
          diff: updated.diff,
        });
        continue;
      }

      if (action.type === 'set_status') {
        const targetSeq = this.resolveSeqRef(action.target_seq, tempRefMap);
        const updated = this.itemService.updateItem(
          space,
          targetSeq,
          actorId,
          {
            status: action.status,
            cue_to_handle: action.cue_to,
            progress: action.progress,
            add_links: action.add_links,
            source,
            raw_input: rawInput,
          },
          source,
        );
        undoableEventIds.push(updated.event_id);
        executedActions.push({
          type: 'set_status',
          item: updated.item,
          event_id: updated.event_id,
          diff: updated.diff,
        });
        continue;
      }

      if (action.type === 'query') {
        const res = this.itemService.listItems(
          [space.id],
          actorId,
          {
            statuses: action.statuses,
            assignee: action.assignee,
            cue_to: action.cue_to,
            tag: action.tag,
            priority: action.priority,
            keyword: action.keyword,
            due_before: action.due_before,
            limit: action.limit ?? 30,
          },
          { includeAttachments: true, includeExternalLinks: true },
        );
        queryResult = res.items;
        executedActions.push({ type: 'query' });
        continue;
      }

      if (action.type === 'undo') {
        const undone = this.itemService.undo(
          space,
          actorId,
          { target_seq: action.target_seq },
          source,
        );
        executedActions.push({
          type: 'undo',
          item: undone.item,
          event_id: undone.new_event_id,
        });
        continue;
      }

      if (action.type === 'clarify') {
        clarification = action;
        executedActions.push({ type: 'clarify' });
      }
    }

    // 针对 resolved_action 生成更直观的中文回执
    let finalReply = reply;
    if (executedActions.length === 1 && executedActions[0]?.item && reply === '已按所选操作完成执行') {
      const it = executedActions[0].item;
      finalReply = `已更新 ${formatSeq(it.seq)}「${it.title}」（当前状态：${it.status}）`;
    }

    return {
      reply: finalReply,
      confidence,
      used_fallback: usedFallback,
      executed_actions: executedActions,
      ...(queryResult !== undefined ? { query_result: queryResult } : {}),
      clarification,
      undoable_event_ids: undoableEventIds,
    };
  }

  /** 探测当前 LLM 配置连通性（POST /api/v1/settings/test-llm） */
  async testConnection(): Promise<TestLlmResponse> {
    const config = this.settings.getLlmConfig();
    const start = performance.now();

    if (!config.apiKey.trim()) {
      return {
        ok: false,
        latency_ms: 0,
        model: config.model,
        message: '尚未配置 LLM API Key',
      };
    }

    try {
      const answer = await this.invokeLlmText(
        config,
        'You are a connectivity check. Reply with exactly: pong',
        'ping',
        [],
        false,
      );
      const latency = Math.round(performance.now() - start);
      return {
        ok: true,
        latency_ms: latency,
        model: config.model,
        message: `连通正常（响应：${answer.trim().slice(0, 60)}）`,
      };
    } catch (err) {
      const latency = Math.round(performance.now() - start);
      return {
        ok: false,
        latency_ms: latency,
        model: config.model,
        message: err instanceof Error ? err.message : 'LLM 探测失败',
      };
    }
  }
}
