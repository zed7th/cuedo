import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulid';
import {
  renderItemSnapshotMarkdown,
  statusToGitIssueState,
  type ExternalLink,
  type GitIntegration,
  type GitProvider,
  type ItemStatus,
  type ItemWithRelations,
  type SyncDirection,
} from '@cuedo/shared';
import { constantTimeEqual, hmacSha256Hex, sha256Hex } from '../crypto.ts';
import type { AppDb } from '../db/index.ts';
import {
  externalLinks,
  gitIntegrations,
  items,
  spaceMembers,
  spaces,
} from '../db/schema.ts';
import { Errors } from '../errors.ts';
import {
  toExternalLinkDto,
  type ItemMutationPayload,
  type ItemService,
} from './item-service.ts';
import type { SettingsService } from './settings.ts';

/** 规范化的远端 Git Issue 抽象 */
export interface RemoteGitIssue {
  externalId: string;
  externalUrl: string;
  title: string;
  body: string;
  state: 'open' | 'closed';
  labels: string[];
}

/** 计算防回环同步哈希：基于规范化 { title, state, has_cue_label, body } */
export function computeGitSyncHash(input: {
  title: string;
  state: 'open' | 'closed';
  has_cue_label: boolean;
  body: string;
}): string {
  const normalized = JSON.stringify({
    title: input.title.trim(),
    state: input.state,
    has_cue_label: Boolean(input.has_cue_label),
    body: input.body.replace(/\r\n/g, '\n').trim(),
  });
  return sha256Hex(normalized);
}

/** 将 git_integrations 数据库行转为脱敏 DTO（不暴露 access_token） */
export function toGitIntegrationDto(
  row: typeof gitIntegrations.$inferSelect,
  publicUrl: string,
  includeSecret = false,
): GitIntegration {
  const webhookPath = `/api/v1/webhooks/git/${row.id}`;
  const webhookUrl = publicUrl ? `${publicUrl}${webhookPath}` : webhookPath;

  return {
    id: row.id,
    space_id: row.spaceId,
    provider: row.provider,
    base_url: row.baseUrl ?? null,
    repo: row.repo,
    has_token: row.accessToken.length > 0,
    sync_direction: row.syncDirection,
    cue_label: row.cueLabel,
    auto_sync_new_items: row.autoSyncNewItems === 1,
    enabled: row.enabled === 1,
    webhook_url: webhookUrl,
    ...(includeSecret ? { webhook_secret: row.webhookSecret } : {}),
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

/** 渲染同步到 Git Issue 的正文 Markdown */
function renderItemBodyForGit(item: ItemWithRelations): string {
  return renderItemSnapshotMarkdown(
    {
      seq: item.seq,
      title: item.title,
      status: item.status,
      priority: item.priority,
      tags: item.tags,
      version: item.version,
      snapshot: item.snapshot,
      assignee_handle: item.assignee?.handle ?? null,
      cue_to_handle: item.cue_to?.handle ?? null,
      due_at: item.due_at,
    },
    item.attachments ?? [],
  );
}

/** 校验不同 Git 平台的入站 Webhook 签名 */
export function verifyGitWebhookSignature(
  provider: GitProvider,
  secret: string,
  rawBody: string,
  headers: Headers,
): boolean {
  if (!secret) return false;

  if (provider === 'github') {
    const header = headers.get('x-hub-signature-256');
    if (!header || !header.startsWith('sha256=')) return false;
    const expected = `sha256=${hmacSha256Hex(secret, rawBody)}`;
    return constantTimeEqual(header.trim(), expected);
  }

  if (provider === 'gitlab') {
    const token = headers.get('x-gitlab-token');
    if (!token) return false;
    return constantTimeEqual(token.trim(), secret);
  }

  if (provider === 'gitea') {
    const sig = headers.get('x-gitea-signature');
    if (!sig) return false;
    const expected = hmacSha256Hex(secret, rawBody);
    return constantTimeEqual(sig.trim().toLowerCase(), expected.toLowerCase());
  }

  return false;
}

/** 解析 GitHub / GitLab / Gitea 的 Issue Webhook 载荷 */
function parseIncomingGitIssuePayload(
  provider: GitProvider,
  payload: Record<string, unknown>,
): RemoteGitIssue | null {
  if (provider === 'github' || provider === 'gitea') {
    const issue = payload.issue as Record<string, unknown> | undefined;
    if (!issue || issue.number === undefined) return null;
    const labelsRaw = Array.isArray(issue.labels) ? issue.labels : [];
    const labels = labelsRaw
      .map((l) => (typeof l === 'string' ? l : (l as Record<string, unknown>)?.name))
      .filter((x): x is string => typeof x === 'string');

    const rawState = String(issue.state ?? 'open').toLowerCase();
    return {
      externalId: String(issue.number),
      externalUrl: String(issue.html_url ?? issue.url ?? ''),
      title: String(issue.title ?? '').trim() || `Issue #${issue.number}`,
      body: String(issue.body ?? ''),
      state: rawState === 'closed' ? 'closed' : 'open',
      labels,
    };
  }

  if (provider === 'gitlab') {
    const attrs = payload.object_attributes as Record<string, unknown> | undefined;
    if (!attrs || attrs.iid === undefined) return null;
    const labelsRaw = Array.isArray(payload.labels)
      ? payload.labels
      : Array.isArray(attrs.labels)
        ? attrs.labels
        : [];
    const labels = labelsRaw
      .map((l) => (typeof l === 'string' ? l : (l as Record<string, unknown>)?.title))
      .filter((x): x is string => typeof x === 'string');

    const rawState = String(attrs.state ?? 'opened').toLowerCase();
    return {
      externalId: String(attrs.iid),
      externalUrl: String(attrs.url ?? ''),
      title: String(attrs.title ?? '').trim() || `Issue #${attrs.iid}`,
      body: String(attrs.description ?? ''),
      state: rawState === 'closed' ? 'closed' : 'open',
      labels,
    };
  }

  return null;
}

/**
 * Git Issue 双向同步服务（支持 GitHub / GitLab / Gitea，内置哈希防回环）
 */
export class GitSyncService {
  private readonly db: AppDb;
  private readonly itemService: ItemService;
  private readonly settings: SettingsService;
  private readonly fetchFn: typeof fetch;

  constructor(
    db: AppDb,
    itemService: ItemService,
    settings: SettingsService,
    fetchFn: typeof fetch = fetch,
  ) {
    this.db = db;
    this.itemService = itemService;
    this.settings = settings;
    this.fetchFn = fetchFn;
  }

  /** 获取对应 Git 平台 API 根地址 */
  private getApiBaseUrl(integration: typeof gitIntegrations.$inferSelect): string {
    if (integration.baseUrl) {
      return integration.baseUrl.replace(/\/+$/, '');
    }
    if (integration.provider === 'github') return 'https://api.github.com';
    if (integration.provider === 'gitlab') return 'https://gitlab.com/api/v4';
    return 'https://gitea.com/api/v1';
  }

  /** 拉取远端单条 Issue 信息 */
  async fetchRemoteIssue(
    integration: typeof gitIntegrations.$inferSelect,
    externalId: string,
  ): Promise<RemoteGitIssue> {
    const base = this.getApiBaseUrl(integration);
    let url = '';
    const headers: Record<string, string> = { Accept: 'application/json' };

    if (integration.provider === 'github') {
      url = `${base}/repos/${integration.repo}/issues/${encodeURIComponent(externalId)}`;
      headers.Authorization = `Bearer ${integration.accessToken}`;
      headers['X-GitHub-Api-Version'] = '2022-11-28';
    } else if (integration.provider === 'gitlab') {
      const encodedRepo = encodeURIComponent(integration.repo);
      url = `${base}/projects/${encodedRepo}/issues/${encodeURIComponent(externalId)}`;
      headers['PRIVATE-TOKEN'] = integration.accessToken;
    } else {
      url = `${base}/repos/${integration.repo}/issues/${encodeURIComponent(externalId)}`;
      headers.Authorization = `token ${integration.accessToken}`;
    }

    const res = await this.fetchFn(url, { method: 'GET', headers });
    if (!res.ok) {
      throw Errors.llmError(
        `拉取远端 Git Issue 失败（HTTP ${res.status}）`,
      );
    }
    const data = (await res.json()) as Record<string, unknown>;

    if (integration.provider === 'gitlab') {
      const labels = Array.isArray(data.labels)
        ? data.labels.filter((x): x is string => typeof x === 'string')
        : [];
      return {
        externalId: String(data.iid ?? externalId),
        externalUrl: String(data.web_url ?? ''),
        title: String(data.title ?? ''),
        body: String(data.description ?? ''),
        state: String(data.state ?? 'opened') === 'closed' ? 'closed' : 'open',
        labels,
      };
    }

    const labels = Array.isArray(data.labels)
      ? data.labels
          .map((l) => (typeof l === 'string' ? l : (l as Record<string, unknown>)?.name))
          .filter((x): x is string => typeof x === 'string')
      : [];

    return {
      externalId: String(data.number ?? externalId),
      externalUrl: String(data.html_url ?? data.url ?? ''),
      title: String(data.title ?? ''),
      body: String(data.body ?? ''),
      state: String(data.state ?? 'open') === 'closed' ? 'closed' : 'open',
      labels,
    };
  }

  /** 在远端 Git 仓库推送新建 Issue */
  async createRemoteIssue(
    integration: typeof gitIntegrations.$inferSelect,
    item: ItemWithRelations,
  ): Promise<RemoteGitIssue> {
    const base = this.getApiBaseUrl(integration);
    const bodyMd = renderItemBodyForGit(item);
    const labels: string[] = [...item.tags];
    if (
      item.status === 'cue' &&
      integration.cueLabel &&
      !labels.includes(integration.cueLabel)
    ) {
      labels.push(integration.cueLabel);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    let url = '';
    let reqBody: Record<string, unknown> = {};

    if (integration.provider === 'github') {
      url = `${base}/repos/${integration.repo}/issues`;
      headers.Authorization = `Bearer ${integration.accessToken}`;
      headers['X-GitHub-Api-Version'] = '2022-11-28';
      reqBody = { title: item.title, body: bodyMd, labels };
    } else if (integration.provider === 'gitlab') {
      const encodedRepo = encodeURIComponent(integration.repo);
      url = `${base}/projects/${encodedRepo}/issues`;
      headers['PRIVATE-TOKEN'] = integration.accessToken;
      reqBody = {
        title: item.title,
        description: bodyMd,
        labels: labels.join(','),
      };
    } else {
      url = `${base}/repos/${integration.repo}/issues`;
      headers.Authorization = `token ${integration.accessToken}`;
      reqBody = { title: item.title, body: bodyMd };
    }

    const res = await this.fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(reqBody),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw Errors.llmError(
        `在远端 Git 仓库创建 Issue 失败（HTTP ${res.status}）`,
        errText.slice(0, 500),
      );
    }
    const data = (await res.json()) as Record<string, unknown>;

    if (integration.provider === 'gitlab') {
      return {
        externalId: String(data.iid ?? ''),
        externalUrl: String(data.web_url ?? ''),
        title: item.title,
        body: bodyMd,
        state: 'open',
        labels,
      };
    }

    return {
      externalId: String(data.number ?? ''),
      externalUrl: String(data.html_url ?? data.url ?? ''),
      title: item.title,
      body: bodyMd,
      state: 'open',
      labels,
    };
  }

  /** 将 CueDo 任务变更推送更新至已绑定的远端 Git Issue */
  async pushItemUpdateToLink(
    integration: typeof gitIntegrations.$inferSelect,
    link: typeof externalLinks.$inferSelect,
    item: ItemWithRelations,
  ): Promise<boolean> {
    if (link.syncDirection === 'pull_only' || integration.enabled !== 1) {
      return false;
    }

    const state = statusToGitIssueState(item.status);
    const hasCueLabel = Boolean(
      item.status === 'cue' && integration.cueLabel.trim().length > 0,
    );
    const bodyMd = renderItemBodyForGit(item);
    const syncHash = computeGitSyncHash({
      title: item.title,
      state,
      has_cue_label: hasCueLabel,
      body: bodyMd,
    });

    // 哈希一致则跳过，彻底防回环
    if (syncHash === link.lastSyncedHash) {
      return false;
    }

    const base = this.getApiBaseUrl(integration);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const labels = [...item.tags];
    if (hasCueLabel && !labels.includes(integration.cueLabel)) {
      labels.push(integration.cueLabel);
    } else if (!hasCueLabel && integration.cueLabel) {
      const idx = labels.indexOf(integration.cueLabel);
      if (idx >= 0) labels.splice(idx, 1);
    }

    let url = '';
    let method: 'PATCH' | 'PUT' = 'PATCH';
    let reqBody: Record<string, unknown> = {};

    if (integration.provider === 'github') {
      url = `${base}/repos/${integration.repo}/issues/${encodeURIComponent(link.externalId)}`;
      headers.Authorization = `Bearer ${integration.accessToken}`;
      headers['X-GitHub-Api-Version'] = '2022-11-28';
      reqBody = { title: item.title, body: bodyMd, state, labels };
    } else if (integration.provider === 'gitlab') {
      const encodedRepo = encodeURIComponent(integration.repo);
      url = `${base}/projects/${encodedRepo}/issues/${encodeURIComponent(link.externalId)}`;
      method = 'PUT';
      headers['PRIVATE-TOKEN'] = integration.accessToken;
      reqBody = {
        title: item.title,
        description: bodyMd,
        state_event: state === 'closed' ? 'close' : 'reopen',
        labels: labels.join(','),
      };
    } else {
      url = `${base}/repos/${integration.repo}/issues/${encodeURIComponent(link.externalId)}`;
      headers.Authorization = `token ${integration.accessToken}`;
      reqBody = { title: item.title, body: bodyMd, state };
    }

    const res = await this.fetchFn(url, {
      method,
      headers,
      body: JSON.stringify(reqBody),
    });
    if (!res.ok) {
      return false;
    }

    const now = new Date().toISOString();
    this.db
      .update(externalLinks)
      .set({ lastSyncedHash: syncHash, lastSyncedAt: now })
      .where(eq(externalLinks.id, link.id))
      .run();

    return true;
  }

  /** 绑定已有远端 Issue 或一键创建远端 Issue 并落库 external_links */
  async createExternalLink(
    space: typeof spaces.$inferSelect,
    seq: number,
    input: {
      integration_id: string;
      create_remote: boolean;
      external_id?: string;
      sync_direction?: SyncDirection;
    },
  ): Promise<ExternalLink> {
    const integration = this.db
      .select()
      .from(gitIntegrations)
      .where(
        and(
          eq(gitIntegrations.id, input.integration_id),
          eq(gitIntegrations.spaceId, space.id),
        ),
      )
      .get();
    if (!integration) {
      throw Errors.notFound('目标 Git 集成配置不存在');
    }

    const item = this.itemService.getItemBySeq(space.id, seq);
    const direction = input.sync_direction ?? integration.syncDirection;

    let remote: RemoteGitIssue;
    if (input.create_remote) {
      remote = await this.createRemoteIssue(integration, item);
    } else {
      remote = await this.fetchRemoteIssue(integration, input.external_id!);
    }

    const hasCueLabel = Boolean(
      integration.cueLabel && remote.labels.includes(integration.cueLabel),
    );
    const syncHash = computeGitSyncHash({
      title: remote.title,
      state: remote.state,
      has_cue_label: hasCueLabel,
      body: remote.body,
    });

    const id = ulid();
    const now = new Date().toISOString();

    try {
      this.db
        .insert(externalLinks)
        .values({
          id,
          spaceId: space.id,
          itemId: item.id,
          integrationId: integration.id,
          provider: integration.provider,
          repo: integration.repo,
          externalId: remote.externalId,
          externalUrl: remote.externalUrl || `https://github.com/${integration.repo}/issues/${remote.externalId}`,
          syncDirection: direction,
          lastSyncedHash: syncHash,
          lastSyncedAt: now,
        })
        .run();
    } catch {
      throw Errors.conflict('该任务或远端 Issue 已被绑定');
    }

    const row = this.db
      .select()
      .from(externalLinks)
      .where(eq(externalLinks.id, id))
      .get()!;
    return toExternalLinkDto(row);
  }

  /** 手动立即触发指定 external_link 的同步（push_only / bidirectional 先推本地变化，pull_only 拉取远端） */
  async syncExternalLink(
    space: typeof spaces.$inferSelect,
    seq: number,
    linkId: string,
    actorId: string,
  ): Promise<{ external_link: ExternalLink; synced: boolean; item: ItemWithRelations }> {
    const item = this.itemService.getItemBySeq(space.id, seq);
    const link = this.db
      .select()
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.id, linkId),
          eq(externalLinks.itemId, item.id),
          eq(externalLinks.spaceId, space.id),
        ),
      )
      .get();
    if (!link) {
      throw Errors.notFound('外部 Issue 绑定记录不存在');
    }
    if (!link.integrationId) {
      throw Errors.validation('关联的 Git 集成已删除，无法同步');
    }
    const integration = this.db
      .select()
      .from(gitIntegrations)
      .where(eq(gitIntegrations.id, link.integrationId))
      .get();
    if (!integration) {
      throw Errors.notFound('关联的 Git 集成配置不存在');
    }

    let synced = false;
    if (link.syncDirection === 'push_only') {
      synced = await this.pushItemUpdateToLink(integration, link, item);
    } else if (link.syncDirection === 'pull_only') {
      const remote = await this.fetchRemoteIssue(integration, link.externalId);
      synced = this.applyRemoteIssueToLocal(space, integration, link, remote, actorId);
    } else {
      // bidirectional：先推送本地变更；若本地无新变化则拉取远端变更对齐
      synced = await this.pushItemUpdateToLink(integration, link, item);
      if (!synced) {
        const remote = await this.fetchRemoteIssue(integration, link.externalId);
        synced = this.applyRemoteIssueToLocal(
          space,
          integration,
          link,
          remote,
          actorId,
        );
      }
    }

    const updatedLink = this.db
      .select()
      .from(externalLinks)
      .where(eq(externalLinks.id, link.id))
      .get()!;
    const latestItem = this.itemService.getItemBySeq(space.id, seq);
    return {
      external_link: toExternalLinkDto(updatedLink),
      synced,
      item: latestItem,
    };
  }

  /** 将远端 Issue 状态/标题/正文同步回本地 CueDo 任务（含防回环校验） */
  private applyRemoteIssueToLocal(
    space: typeof spaces.$inferSelect,
    integration: typeof gitIntegrations.$inferSelect,
    link: typeof externalLinks.$inferSelect,
    remote: RemoteGitIssue,
    actorId: string,
  ): boolean {
    if (link.syncDirection === 'push_only') return false;

    const hasCueLabel = Boolean(
      integration.cueLabel &&
        remote.labels.some(
          (l) => l.toLowerCase() === integration.cueLabel.toLowerCase(),
        ),
    );
    const incomingHash = computeGitSyncHash({
      title: remote.title,
      state: remote.state,
      has_cue_label: hasCueLabel,
      body: remote.body,
    });

    // 防回环核心校验：内容与上次同步哈希完全一致，立即跳过
    if (incomingHash === link.lastSyncedHash) {
      return false;
    }

    const itemRow = this.db
      .select()
      .from(items)
      .where(eq(items.id, link.itemId))
      .get();
    if (!itemRow) return false;

    let nextStatus: ItemStatus = itemRow.status;
    if (remote.state === 'closed') {
      if (itemRow.status !== 'done' && itemRow.status !== 'canceled') {
        nextStatus = 'done';
      }
    } else {
      if (hasCueLabel) {
        nextStatus = 'cue';
      } else if (itemRow.status === 'done' || itemRow.status === 'canceled') {
        nextStatus = 'todo';
      } else if (itemRow.status === 'cue' && !hasCueLabel && integration.cueLabel) {
        nextStatus = 'doing';
      }
    }

    const now = new Date().toISOString();
    // 先更新 lastSyncedHash 再写本地任务，防止同步写入后二次触发外推回环
    this.db
      .update(externalLinks)
      .set({ lastSyncedHash: incomingHash, lastSyncedAt: now })
      .where(eq(externalLinks.id, link.id))
      .run();

    this.itemService.updateItem(
      space,
      itemRow.seq,
      actorId,
      {
        title: remote.title.slice(0, 200),
        status: nextStatus,
        body: remote.body,
        source: 'git_sync',
        raw_input: `${integration.provider}:${integration.repo}#${remote.externalId}`,
      },
      'git_sync',
      'external.synced',
    );

    return true;
  }

  /** 处理入站 Git Webhook（验签 -> 解析 Issue -> 防回环同步本地任务或按需新建） */
  handleIncomingWebhook(
    integrationId: string,
    rawBody: string,
    headers: Headers,
  ): { handled: boolean; skipped_reason?: string; item_seq?: number } {
    const integration = this.db
      .select()
      .from(gitIntegrations)
      .where(eq(gitIntegrations.id, integrationId))
      .get();
    if (!integration || integration.enabled !== 1) {
      throw Errors.notFound('Git 集成配置不存在或已禁用');
    }

    if (
      !verifyGitWebhookSignature(
        integration.provider,
        integration.webhookSecret,
        rawBody,
        headers,
      )
    ) {
      throw Errors.unauthorized('Git Webhook 签名校验失败');
    }

    if (integration.syncDirection === 'push_only') {
      return { handled: false, skipped_reason: 'push_only' };
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      throw Errors.validation('无效的 Webhook JSON 载荷');
    }

    const remote = parseIncomingGitIssuePayload(integration.provider, payload);
    if (!remote) {
      return { handled: false, skipped_reason: 'non_issue_event' };
    }

    const space = this.db
      .select()
      .from(spaces)
      .where(eq(spaces.id, integration.spaceId))
      .get();
    if (!space) {
      throw Errors.notFound('所属空间不存在');
    }

    // 选取该空间首位 owner 作为 git_sync 事件归属执行者
    const ownerRow =
      this.db
        .select()
        .from(spaceMembers)
        .where(
          and(
            eq(spaceMembers.spaceId, space.id),
            eq(spaceMembers.role, 'owner'),
          ),
        )
        .get() ??
      this.db
        .select()
        .from(spaceMembers)
        .where(eq(spaceMembers.spaceId, space.id))
        .get();
    if (!ownerRow) {
      return { handled: false, skipped_reason: 'no_space_member' };
    }

    // 查找已有 external_links 绑定
    const existingLink = this.db
      .select()
      .from(externalLinks)
      .where(
        and(
          eq(externalLinks.provider, integration.provider),
          eq(externalLinks.repo, integration.repo),
          eq(externalLinks.externalId, remote.externalId),
        ),
      )
      .get();

    if (existingLink) {
      const updated = this.applyRemoteIssueToLocal(
        space,
        integration,
        existingLink,
        remote,
        ownerRow.actorId,
      );
      if (!updated) {
        return { handled: false, skipped_reason: 'echo_loop_hash_matched' };
      }
      const itemRow = this.db
        .select({ seq: items.seq })
        .from(items)
        .where(eq(items.id, existingLink.itemId))
        .get();
      return { handled: true, item_seq: itemRow?.seq };
    }

    // 未绑定过的新 Issue：自动在目标空间建单并写入 external_links
    const hasCueLabel = Boolean(
      integration.cueLabel &&
        remote.labels.some(
          (l) => l.toLowerCase() === integration.cueLabel.toLowerCase(),
        ),
    );
    const initialStatus: 'todo' | 'cue' | 'done' =
      remote.state === 'closed' ? 'done' : hasCueLabel ? 'cue' : 'todo';

    const created = this.itemService.createItem(
      space,
      ownerRow.actorId,
      {
        title: remote.title.slice(0, 200),
        status: initialStatus,
        body: remote.body,
        tags: remote.labels.filter(
          (l) => l.toLowerCase() !== integration.cueLabel.toLowerCase(),
        ),
        source: 'git_sync',
        raw_input: `${integration.provider}:${integration.repo}#${remote.externalId}`,
      },
      'git_sync',
    );

    const syncHash = computeGitSyncHash({
      title: remote.title,
      state: remote.state,
      has_cue_label: hasCueLabel,
      body: remote.body,
    });

    const now = new Date().toISOString();
    this.db
      .insert(externalLinks)
      .values({
        id: ulid(),
        spaceId: space.id,
        itemId: created.item.id,
        integrationId: integration.id,
        provider: integration.provider,
        repo: integration.repo,
        externalId: remote.externalId,
        externalUrl:
          remote.externalUrl ||
          `https://github.com/${integration.repo}/issues/${remote.externalId}`,
        syncDirection: integration.syncDirection,
        lastSyncedHash: syncHash,
        lastSyncedAt: now,
      })
      .run();

    return { handled: true, item_seq: created.item.seq };
  }

  /** 监听本地任务写事件：自动推送已绑定链接或 auto_sync_new_items 仓库（忽略来源为 git_sync 的变更防回环） */
  handleLocalMutation(mutation: ItemMutationPayload): void {
    if (mutation.source === 'git_sync') return;

    const links = this.db
      .select()
      .from(externalLinks)
      .where(eq(externalLinks.itemId, mutation.item.id))
      .all();

    for (const link of links) {
      if (!link.integrationId || link.syncDirection === 'pull_only') continue;
      const integration = this.db
        .select()
        .from(gitIntegrations)
        .where(eq(gitIntegrations.id, link.integrationId))
        .get();
      if (!integration || integration.enabled !== 1) continue;
      queueMicrotask(() => {
        void this.pushItemUpdateToLink(integration, link, mutation.item).catch(
          () => {},
        );
      });
    }

    // 新建任务时，若空间内存在开启 auto_sync_new_items 的推送集成则自动建远端 Issue
    if (mutation.eventType === 'item.created' && links.length === 0) {
      const autoIntegrations = this.db
        .select()
        .from(gitIntegrations)
        .where(
          and(
            eq(gitIntegrations.spaceId, mutation.space.id),
            eq(gitIntegrations.enabled, 1),
            eq(gitIntegrations.autoSyncNewItems, 1),
          ),
        )
        .all();

      for (const integration of autoIntegrations) {
        if (integration.syncDirection === 'pull_only') continue;
        queueMicrotask(() => {
          void this.createExternalLink(mutation.space, mutation.item.seq, {
            integration_id: integration.id,
            create_remote: true,
          }).catch(() => {});
        });
      }
    }
  }

  /** 构造当前实例的 GitIntegration 公开视图 */
  formatIntegration(
    row: typeof gitIntegrations.$inferSelect,
    fallbackOrigin = '',
    includeSecret = false,
  ): GitIntegration {
    const publicUrl = this.settings.getPublicUrl(fallbackOrigin);
    return toGitIntegrationDto(row, publicUrl, includeSecret);
  }
}
