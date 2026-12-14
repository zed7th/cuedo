import { Hono } from 'hono';
import {
  CreateItemRequestSchema,
  CueItemRequestSchema,
  ItemPrioritySchema,
  ItemStatusSchema,
  UndoRequestSchema,
  UpdateItemRequestSchema,
  type ItemStatus,
  type ListItemsQuery,
} from '@cuedo/shared';
import type { AppContext } from '../context.ts';
import { Errors } from '../errors.ts';
import {
  createRequireAuthMiddleware,
  getAuth,
  resolveSpaceOrThrow,
  type AppEnv,
} from '../middleware/auth.ts';
import { parseJsonBody, parseSeqParam } from './validation.ts';

/** 注册任务确定性 CRUD、Cue 呼叫、审计事件流水与一键 Undo 路由 */
export function createItemRoutes(ctx: AppContext): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const requireAuth = createRequireAuthMiddleware(ctx.db, ctx.settings);

  /** GET /api/v1/spaces/:spaceId/items：按多维条件筛选空间内任务 */
  app.get('/spaces/:spaceId/items', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);

    const query: ListItemsQuery = {};
    const parent = c.req.query('parent_seq');
    if (parent !== undefined) query.parent_seq = parseSeqParam(parent);

    const statusesRaw = c.req.query('statuses');
    if (statusesRaw) {
      const parts = statusesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedStatuses: ItemStatus[] = [];
      for (const p of parts) {
        const valid = ItemStatusSchema.safeParse(p);
        if (!valid.success) {
          throw Errors.validation(`无效的任务状态筛选值: ${p}`);
        }
        parsedStatuses.push(valid.data);
      }
      if (parsedStatuses.length > 0) query.statuses = parsedStatuses;
    }

    const priorityRaw = c.req.query('priority');
    if (priorityRaw) {
      const validP = ItemPrioritySchema.safeParse(priorityRaw);
      if (!validP.success) {
        throw Errors.validation(`无效的优先级筛选值: ${priorityRaw}`);
      }
      query.priority = validP.data;
    }

    const assignee = c.req.query('assignee');
    if (assignee) query.assignee = assignee;

    const cueTo = c.req.query('cue_to');
    if (cueTo) query.cue_to = cueTo;

    const tag = c.req.query('tag');
    if (tag) query.tag = tag;

    const keyword = c.req.query('keyword');
    if (keyword) query.keyword = keyword;

    const includeCanceled = c.req.query('include_canceled');
    if (includeCanceled === 'true' || includeCanceled === '1') {
      query.include_canceled = true;
    }

    const limitRaw = c.req.query('limit');
    if (limitRaw) {
      const n = Number.parseInt(limitRaw, 10);
      if (!Number.isInteger(n) || n < 1 || n > 200) {
        throw Errors.validation('limit 必须为 1-200 之间的整数');
      }
      query.limit = n;
    }

    const offsetRaw = c.req.query('offset');
    if (offsetRaw) {
      const n = Number.parseInt(offsetRaw, 10);
      if (!Number.isInteger(n) || n < 0) {
        throw Errors.validation('offset 必须为非负整数');
      }
      query.offset = n;
    }

    const res = ctx.itemService.listItems([space.id], auth.actor.id, query, {
      includeAttachments: true,
      includeExternalLinks: true,
    });
    return c.json(res);
  });

  /** POST /api/v1/spaces/:spaceId/items：确定性新建任务 */
  app.post('/spaces/:spaceId/items', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const input = await parseJsonBody(c, CreateItemRequestSchema);

    const created = ctx.itemService.createItem(space, auth.actor.id, input, 'api');
    return c.json(created, 201);
  });

  /** GET /api/v1/spaces/:spaceId/items/:seq：获取单条任务完整活快照详情 */
  app.get('/spaces/:spaceId/items/:seq', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const seq = parseSeqParam(c.req.param('seq'));

    const item = ctx.itemService.getItemBySeq(space.id, seq);
    return c.json({ item });
  });

  /** PATCH /api/v1/spaces/:spaceId/items/:seq：增量更新（支持 expected_version 强 CAS 409） */
  app.patch('/spaces/:spaceId/items/:seq', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const seq = parseSeqParam(c.req.param('seq'));
    const input = await parseJsonBody(c, UpdateItemRequestSchema);

    const updated = ctx.itemService.updateItem(
      space,
      seq,
      auth.actor.id,
      input,
      'api',
    );
    return c.json(updated);
  });

  /** POST /api/v1/spaces/:spaceId/items/:seq/cue：语义化呼叫接口（推入 cue 并触发 item.cued） */
  app.post('/spaces/:spaceId/items/:seq/cue', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const seq = parseSeqParam(c.req.param('seq'));
    const input = await parseJsonBody(c, CueItemRequestSchema);

    const result = ctx.itemService.cueItem(
      space,
      seq,
      auth.actor.id,
      input,
      'api',
    );
    return c.json(result);
  });

  /** GET /api/v1/spaces/:spaceId/items/:seq/events：查询任务审计流水（默认折叠，时间倒序） */
  app.get('/spaces/:spaceId/items/:seq/events', requireAuth, (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);
    const seq = parseSeqParam(c.req.param('seq'));

    const list = ctx.itemService.listItemEvents(space.id, seq);
    return c.json({ events: list });
  });

  /** POST /api/v1/spaces/:spaceId/undo：基于 event.prev_state 完整原子撤销 */
  app.post('/spaces/:spaceId/undo', requireAuth, async (c) => {
    const auth = getAuth(c);
    const { space } = resolveSpaceOrThrow(ctx.db, c.req.param('spaceId'), auth);

    // 兼容空 Body（默认撤销当前空间最近一次写操作）
    let input: { event_id?: string; target_seq?: number } = {};
    const raw = await c.req.text();
    if (raw.trim().length > 0) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(raw);
      } catch {
        throw Errors.validation('请求体必须为合法的 JSON');
      }
      const checked = UndoRequestSchema.safeParse(parsedJson);
      if (!checked.success) {
        throw Errors.validation(
          checked.error.issues[0]?.message ?? '撤销参数校验失败',
          checked.error.issues,
        );
      }
      input = checked.data;
    }

    const undone = ctx.itemService.undo(space, auth.actor.id, input, 'ui');
    return c.json(undone);
  });

  return app;
}
