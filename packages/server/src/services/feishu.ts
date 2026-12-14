import { randomUUID } from 'node:crypto';
import { and, asc, eq, lte, lt, ne } from 'drizzle-orm';
import type { FeishuPreferences } from '@cuedo/shared';
import { extractMentions } from '@cuedo/shared/markdown';
import type { AppDb } from '../db/index.ts';
import { actors, feishuDeliveries, identities, items, spaceMembers, spaces } from '../db/schema.ts';
import type { ItemMutationPayload } from './item-service.ts';
import type { IntegrationConfig } from './integration-config.ts';

type Reason = keyof FeishuPreferences;
type Delivery = typeof feishuDeliveries.$inferSelect;
const labels: Record<Reason, string> = {
  mentions: '提到了你',
  cue: '请你验收或决策',
  assignments: '将任务指派给你',
};
const apiRoot = 'https://open.feishu.cn/open-apis/';
const backoff = [10, 60, 300, 900];

class FeishuError extends Error {
  constructor(
    message: string,
    readonly retry = false,
    readonly refresh = false,
  ) {
    super(message);
  }
}

/** 按字段计算新增提及。再次保存未改动的正文、重排要点和历史回滚不重复发送。 */
export function newMentions({ item, diff, eventType }: ItemMutationPayload) {
  const found = new Set<string>();
  if (eventType === 'item.reverted') return found;
  const fields: Record<string, string | string[] | null> = {
    title: item.title,
    'snapshot.body': item.snapshot.body,
    'snapshot.progress': item.snapshot.progress,
    'snapshot.notes': item.snapshot.notes,
  };
  for (const [key, value] of Object.entries(fields)) {
    if (eventType !== 'item.created' && !diff[key]) continue;
    const from = diff[key]?.from;
    const before = new Set(typeof from === 'string' ? extractMentions(from) : []);
    for (const text of Array.isArray(value) ? value : [value]) {
      // 每条新要点都是一次独立输入，已有要点仅重排时不重复通知。
      if (!text || (Array.isArray(from) && from.includes(text))) continue;
      for (const handle of extractMentions(text)) if (!before.has(handle)) found.add(handle);
    }
  }
  return found;
}

export class FeishuService {
  private token?: { value: string; expires: number };
  private fetching?: Promise<string>;
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private closed = false;

  constructor(
    private db: AppDb,
    private config: IntegrationConfig,
    private fetchFn: typeof fetch,
  ) {}

  /** 设置保存后立即切换连接，旧凭据与旧应用的私聊目标不能混用。 */
  configure(next: IntegrationConfig['feishu']) {
    if (JSON.stringify(next) === JSON.stringify(this.config.feishu)) return;
    this.config.feishu = next;
    this.token = undefined;
    this.fetching = undefined;
    if (this.timer && !next.issue) void this.drain();
  }

  /** 强制重新请求应用令牌，校验保存的凭据，不发私聊。 */
  async checkCredentials() {
    const settings = this.config.feishu;
    if (!settings.appId || !settings.appSecret) return '请先保存 App ID 和 App Secret';
    try {
      await this.requestToken(settings);
      return null;
    } catch (error) {
      return error instanceof FeishuError ? error.message : '无法连接飞书，请检查网络与应用凭据';
    }
  }

  /** 只连接飞书官方接口，异常只保留诊断码，不记录凭证、请求或原始响应。 */
  private async request(path: string, init: RequestInit) {
    const res = await this.fetchFn(apiRoot + path, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok)
      throw new FeishuError(
        '飞书接口 HTTP ' + res.status,
        [408, 429].includes(res.status) || res.status >= 500 || res.status === 401,
        res.status === 401,
      );
    const data = (await res.json()) as Record<string, unknown>;
    if (typeof data.code === 'number' && data.code !== 0) {
      const expired = [99991661, 99991663, 99991664, 99991668].includes(data.code);
      const transient = [99991400, 230020, 230021, 230049].includes(data.code);
      throw new FeishuError('飞书错误码 ' + data.code, expired || transient, expired);
    }
    return data;
  }

  async profile(code: string, verifier: string) {
    const { appId, appSecret, callback, tenant } = this.config.feishu;
    const auth = await this.request('authen/v2/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: callback,
        code,
        code_verifier: verifier,
      }),
    });
    if (typeof auth.access_token !== 'string' || !auth.access_token || auth.error)
      throw new FeishuError('飞书授权失败');
    const info = await this.request('authen/v1/user_info', {
      headers: { Authorization: 'Bearer ' + auth.access_token },
    });
    const user = info.data as Record<string, unknown> | undefined;
    if (
      info.code !== 0 ||
      typeof user?.open_id !== 'string' ||
      !user.open_id.startsWith('ou_') ||
      (tenant && user.tenant_key !== tenant)
    )
      throw new FeishuError('无法确认飞书用户或企业');
    return {
      subject: user.open_id,
      tenantKey: typeof user.tenant_key === 'string' ? user.tenant_key : null,
      name: typeof user.name === 'string' ? user.name.slice(0, 80) : '飞书用户',
    };
  }

  private async requestToken({ appId, appSecret }: IntegrationConfig['feishu']) {
    const data = await this.request('auth/v3/tenant_access_token/internal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    });
    if (data.code !== 0 || typeof data.tenant_access_token !== 'string' || !data.tenant_access_token)
      throw new FeishuError('获取飞书应用凭据失败', true);
    return {
      value: data.tenant_access_token,
      expires: Date.now() + Math.max(0, Number(data.expire) - 120) * 1000,
    };
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expires) return this.token.value;
    if (this.fetching) return this.fetching;
    const settings = this.config.feishu;
    this.fetching = this.requestToken(settings)
      .then((token) => {
        if (settings !== this.config.feishu) throw new FeishuError('飞书应用已变更', true);
        this.token = token;
        return token.value;
      })
      .finally(() => {
        if (settings === this.config.feishu) this.fetching = undefined;
      });
    return this.fetching;
  }

  private async send(token: string, receiver: string, text: string, uuid: string) {
    const data = await this.request('im/v1/messages?receive_id_type=open_id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        receive_id: receiver,
        msg_type: 'text',
        content: JSON.stringify({ text }),
        uuid,
      }),
    });
    if (data.code !== 0) throw new FeishuError('发送消息返回无效', true);
  }

  async test(receiver: string) {
    try {
      const settings = this.config.feishu;
      const token = await this.getToken();
      if (settings !== this.config.feishu) return '飞书应用已变更，请刷新后重试';
      await this.send(
        token,
        receiver,
        'CueDo · 飞书提醒已连接。这是一条发给你自己的测试消息。',
        randomUUID(),
      );
      return null;
    } catch (err) {
      if (err instanceof FeishuError && err.refresh) this.token = undefined;
      return err instanceof FeishuError ? err.message : '无法连接飞书，请检查网络和应用配置';
    }
  }

  onMutation(m: ItemMutationPayload) {
    if (this.config.feishu.issue || m.eventType === 'item.reverted' || m.source === 'git_sync') return;
    const created = m.eventType === 'item.created';
    this.enqueue(
      m.space.id,
      m.item.id,
      m.actorId,
      m.eventId,
      newMentions(m),
      created || m.diff.cue_to_id || m.eventType === 'item.cued' ? m.item.cue_to_id : null,
      created || m.diff.assignee_id ? m.item.assignee_id : null,
    );
  }

  onComment(spaceId: string, itemId: string, senderId: string, id: string, body: string) {
    if (!this.config.feishu.issue)
      this.enqueue(spaceId, itemId, senderId, id, new Set(extractMentions(body)));
  }

  private enqueue(
    spaceId: string,
    itemId: string,
    senderId: string,
    eventId: string,
    handles: Set<string>,
    cue?: string | null,
    assigned?: string | null,
  ) {
    if (!handles.size && !cue && !assigned) return;
    const targets = this.db
      .select({ account: identities, handle: actors.handle })
      .from(identities)
      .innerJoin(actors, eq(actors.id, identities.actorId))
      .innerJoin(
        spaceMembers,
        and(eq(spaceMembers.actorId, actors.id), eq(spaceMembers.spaceId, spaceId)),
      )
      .where(
        and(
          eq(identities.provider, 'feishu'),
          eq(identities.issuer, this.config.feishu.appId),
          this.config.feishu.tenant ? eq(identities.tenantKey, this.config.feishu.tenant) : undefined,
          eq(actors.kind, 'human'),
          ne(actors.id, senderId),
        ),
      )
      .all();
    const now = new Date().toISOString();
    for (const { account, handle } of targets) {
      const reason =
        handles.has(handle) && account.mentions
          ? 'mentions'
          : cue === account.actorId && account.cue
            ? 'cue'
            : assigned === account.actorId && account.assignments
              ? 'assignments'
              : null;
      if (!reason) continue;
      this.db
        .insert(feishuDeliveries)
        .values({
          id: randomUUID(),
          identityId: account.id,
          eventId,
          itemId,
          senderId,
          reason,
          nextAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .run();
    }
    if (this.timer) void this.drain();
  }

  private recipient(job: Delivery) {
    return this.db
      .select({
        receiver: identities.subject,
        slug: spaces.slug,
        space: spaces.name,
        title: items.title,
        seq: items.seq,
        sender: actors.name,
      })
      .from(feishuDeliveries)
      .innerJoin(identities, eq(identities.id, feishuDeliveries.identityId))
      .innerJoin(items, eq(items.id, feishuDeliveries.itemId))
      .innerJoin(spaces, eq(spaces.id, items.spaceId))
      .innerJoin(
        spaceMembers,
        and(eq(spaceMembers.spaceId, items.spaceId), eq(spaceMembers.actorId, identities.actorId)),
      )
      .innerJoin(actors, eq(actors.id, feishuDeliveries.senderId))
      .where(
        and(
          eq(feishuDeliveries.id, job.id),
          eq(identities.issuer, this.config.feishu.appId),
          this.config.feishu.tenant ? eq(identities.tenantKey, this.config.feishu.tenant) : undefined,
          eq(identities[job.reason], true),
        ),
      )
      .get();
  }

  private async deliver(job: Delivery) {
    let status: Delivery['status'] = 'sent',
      error: string | null = null;
    const settings = this.config.feishu;
    const attempt = job.attempt + 1;
    try {
      const token = await this.getToken();
      if (this.closed) return;
      if (settings !== this.config.feishu) throw new FeishuError('飞书应用已变更', true);
      const target = this.recipient(job);
      if (!target) {
        this.db.delete(feishuDeliveries).where(eq(feishuDeliveries.id, job.id)).run();
        return;
      }
      const url =
        settings.publicUrl + '/spaces/' + encodeURIComponent(target.slug) + '?item=' + target.seq;
      const clean = (v: string) => v.replace(/[\r\n<>]/g, ' ');
      const message =
        clean(target.sender) +
        ' 在「' +
        clean(target.space) +
        '」' +
        labels[job.reason] +
        '\n' +
        clean(target.title) +
        '\n' +
        url;
      await this.send(token, target.receiver, message, job.id);
    } catch (err) {
      const problem = err instanceof FeishuError ? err : new FeishuError('飞书网络请求失败', true);
      if (problem.refresh) this.token = undefined;
      status = problem.retry && attempt <= backoff.length ? 'pending' : 'failed';
      error = problem.message;
    }
    if (this.closed) return;
    const nextAt = new Date(Date.now() + 1000 * (backoff[attempt - 1] ?? 0)).toISOString();
    this.db
      .update(feishuDeliveries)
      .set({ status, error, attempt, nextAt, updatedAt: new Date().toISOString() })
      .where(eq(feishuDeliveries.id, job.id))
      .run();
  }

  private async scan() {
    if (this.closed || this.config.feishu.issue) return;
    const now = new Date().toISOString();
    const jobs = this.db
      .select()
      .from(feishuDeliveries)
      .where(and(eq(feishuDeliveries.status, 'pending'), lte(feishuDeliveries.nextAt, now)))
      .orderBy(asc(feishuDeliveries.nextAt))
      .limit(30)
      .all();
    for (const job of jobs) {
      if (this.closed || this.config.feishu.issue) return;
      // 领取短租约，进程意外退出后由下一轮重试，飞书使用同一个 uuid 去重。
      const taken = this.db
        .update(feishuDeliveries)
        .set({ nextAt: new Date(Date.now() + 60000).toISOString() })
        .where(
          and(
            eq(feishuDeliveries.id, job.id),
            eq(feishuDeliveries.status, 'pending'),
            eq(feishuDeliveries.nextAt, job.nextAt),
          ),
        )
        .returning({ id: feishuDeliveries.id })
        .get();
      if (taken) await this.deliver(job);
    }
    if (jobs.length && !this.closed)
      this.db
        .delete(feishuDeliveries)
        .where(
          and(
            ne(feishuDeliveries.status, 'pending'),
            lt(feishuDeliveries.updatedAt, new Date(Date.now() - 30 * 86400000).toISOString()),
          ),
        )
        .run();
  }

  drain() {
    if (!this.running)
      this.running = this.scan()
        .catch(() => {
          console.error('飞书提醒队列处理失败，将在下一轮重试');
        })
        .finally(() => {
          this.running = undefined;
        });
    return this.running;
  }
  start() {
    if (this.timer || this.closed) return;
    this.timer = setInterval(() => void this.drain(), 5000);
    this.timer.unref?.();
    void this.drain();
  }
  stop() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
  }
}
