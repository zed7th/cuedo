import type {
  CliLoginOptions,
  CliDecision,
  AcceptInviteRequest,
  Actor,
  ActorSummary,
  AddSpaceMemberRequest,
  ApiErrorCode,
  ApiToken,
  AppSettingsView,
  ChangeInstanceRole,
  InstanceMembersResponse,
  Attachment,
  AuthProviders,
  MyConnections,
  ConnectionResult,
  ConnectionProvider,
  StartAuthorization,
  AuthorizationResponse,
  FeishuPreferences,
  ListCommentsResponse,
  CreateCommentRequest,
  CreateCommentResponse,
  DeleteCommentResponse,
  AuthMeResponse,
  CreateAgentRequest,
  CreateApiTokenRequest,
  CreateApiTokenResponse,
  CreateExternalLinkRequest,
  CreateGitIntegrationRequest,
  CreateInviteRequest,
  CreateItemRequest,
  CreateSpaceRequest,
  CreateWebhookRequest,
  CueItemRequest,
  EventDiff,
  ExternalLink,
  GitIntegration,
  GlobalCueResponse,
  HealthResponse,
  InviteLink,
  ItemEvent,
  ListItemsQuery,
  ItemWithRelations,
  LoginRequest,
  PublicInviteInfo,
  SetupRequest,
  Space,
  SpaceDetailResponse,
  SpaceMember,
  SpaceSummary,
  TestLlmResponse,
  TestWebhookResponse,
  UpdateAgentRequest,
  UpdateAppSettingsRequest,
  UpdateGitIntegrationRequest,
  UpdateItemRequest,
  UpdateSpaceMemberRequest,
  UpdateSpaceRequest,
  UpdateWebhookRequest,
  VersionConflictDetails,
  Webhook,
  WebhookDelivery,
} from '@cuedo/shared';

const API_BASE = '/api/v1';

/** 统一前端 API 异常，保留后端错误码与 409 版本冲突详情 */
export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | 'NETWORK_ERROR';
  readonly details?: unknown;

  constructor(
    status: number,
    code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** 若为 409 乐观锁冲突，返回强类型冲突载荷 */
  get versionConflict(): VersionConflictDetails | null {
    if (this.code !== 'VERSION_CONFLICT' || !this.details || typeof this.details !== 'object') {
      return null;
    }
    const d = this.details as Partial<VersionConflictDetails>;
    if (typeof d.current_version === 'number' && d.latest_item) {
      return d as VersionConflictDetails;
    }
    return null;
  }
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
}

/** 底层 JSON / FormData 请求封装（默认携带同源 Session Cookie） */
async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;

  if (opts.formData) {
    body = opts.formData;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers,
      body,
      signal: opts.signal,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '网络连接失败，请检查服务端是否运行';
    throw new ApiClientError(0, 'NETWORK_ERROR', msg);
  }

  const contentType = res.headers.get('content-type') ?? '';
  let parsed: unknown = null;
  if (contentType.includes('application/json')) {
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
  } else {
    const text = await res.text();
    parsed = text || null;
  }

  if (!res.ok) {
    const errObj =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? (parsed as { error?: { code?: ApiErrorCode; message?: string; details?: unknown } }).error
        : undefined;
    throw new ApiClientError(
      res.status,
      errObj?.code ?? 'INTERNAL_ERROR',
      errObj?.message ?? `请求失败 (${res.status})`,
      errObj?.details,
    );
  }

  return parsed as T;
}

/** 任务列表筛选参数 */
export type ListItemsParams = ListItemsQuery;

/** CueDo V1 全量类型安全 REST API 客户端 */
function commentPath(space: string, seq: number) {
  return `/spaces/${encodeURIComponent(space)}/items/${seq}/comments`;
}
export const api = {
  verifyCli: (user_code: string) =>
    request<CliLoginOptions>('/auth/cli/verify', { method: 'POST', body: { user_code } }),
  decideCli: (body: CliDecision) =>
    request<{ ok: boolean }>('/auth/cli/decision', { method: 'POST', body }),
  authProviders: () => request<AuthProviders>('/auth/providers'),
  authorize: async (body: StartAuthorization) => {
    const { url } = await request<AuthorizationResponse>('/auth/start', { method: 'POST', body });
    window.location.assign(url);
  },
  connections: () => request<MyConnections>('/me/connections'),
  disconnect: (provider: ConnectionProvider) =>
    request<ConnectionResult>('/me/connections/disconnect', { method: 'POST', body: { provider } }),
  saveFeishu: (body: FeishuPreferences) =>
    request<ConnectionResult>('/me/feishu', { method: 'PATCH', body }),
  testFeishu: () => request<ConnectionResult>('/me/feishu/test', { method: 'POST', body: {} }),
  listComments: (space: string, seq: number) => request<ListCommentsResponse>(commentPath(space, seq)),
  comment: (space: string, seq: number, body: CreateCommentRequest) =>
    request<CreateCommentResponse>(commentPath(space, seq), { method: 'POST', body }),
  deleteComment: (space: string, seq: number, id: string) =>
    request<DeleteCommentResponse>(commentPath(space, seq) + '/' + encodeURIComponent(id), {
      method: 'DELETE',
    }),

  // --- 4.1 健康检查与认证 ---
  health(): Promise<HealthResponse> {
    return request<HealthResponse>('/health');
  },

  setup(payload: SetupRequest): Promise<{ actor: ActorSummary; space: Space }> {
    return request<{ actor: ActorSummary; space: Space }>('/auth/setup', {
      method: 'POST',
      body: payload,
    });
  },

  login(payload: LoginRequest): Promise<{ actor: ActorSummary }> {
    return request<{ actor: ActorSummary }>('/auth/login', {
      method: 'POST',
      body: payload,
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/auth/logout', { method: 'POST' });
  },

  me(): Promise<AuthMeResponse> {
    return request<AuthMeResponse>('/auth/me');
  },

  // --- 4.2 跨空间的我的任务 ---
  globalCue(): Promise<GlobalCueResponse> {
    return request<GlobalCueResponse>('/me/cue');
  },

  // --- 4.3 空间、成员与免 SMTP 邀请 ---
  async listSpaces(): Promise<SpaceSummary[]> {
    const res = await request<{ spaces: SpaceSummary[] }>('/spaces');
    return res.spaces;
  },

  async createSpace(payload: CreateSpaceRequest): Promise<Space> {
    const res = await request<{ space: Space }>('/spaces', {
      method: 'POST',
      body: payload,
    });
    return res.space;
  },

  getSpace(spaceIdOrSlug: string): Promise<SpaceDetailResponse> {
    return request<SpaceDetailResponse>(`/spaces/${encodeURIComponent(spaceIdOrSlug)}`);
  },

  async updateSpace(spaceIdOrSlug: string, payload: UpdateSpaceRequest): Promise<Space> {
    const res = await request<{ space: Space }>(`/spaces/${encodeURIComponent(spaceIdOrSlug)}`, {
      method: 'PATCH',
      body: payload,
    });
    return res.space;
  },

  deleteSpace(spaceIdOrSlug: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/spaces/${encodeURIComponent(spaceIdOrSlug)}`, {
      method: 'DELETE',
    });
  },

  async addSpaceMember(spaceIdOrSlug: string, payload: AddSpaceMemberRequest): Promise<SpaceMember> {
    const res = await request<{ member: SpaceMember }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/members`,
      { method: 'POST', body: payload },
    );
    return res.member;
  },

  async updateSpaceMember(
    spaceIdOrSlug: string,
    actorId: string,
    payload: UpdateSpaceMemberRequest,
  ): Promise<SpaceMember> {
    const res = await request<{ member: SpaceMember }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/members/${encodeURIComponent(actorId)}`,
      { method: 'PATCH', body: payload },
    );
    return res.member;
  },

  removeSpaceMember(spaceIdOrSlug: string, actorId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/members/${encodeURIComponent(actorId)}`,
      { method: 'DELETE' },
    );
  },

  async listInvites(spaceIdOrSlug: string): Promise<InviteLink[]> {
    const res = await request<{ invites: InviteLink[] }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/invites`,
    );
    return res.invites;
  },

  async createInvite(spaceIdOrSlug: string, payload: CreateInviteRequest): Promise<InviteLink> {
    const res = await request<{ invite: InviteLink }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/invites`,
      { method: 'POST', body: payload },
    );
    return res.invite;
  },

  revokeInvite(spaceIdOrSlug: string, inviteId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/invites/${encodeURIComponent(inviteId)}`,
      { method: 'DELETE' },
    );
  },

  getPublicInvite(token: string): Promise<PublicInviteInfo> {
    return request<PublicInviteInfo>(`/invites/${encodeURIComponent(token)}`);
  },

  acceptInvite(
    token: string,
    payload: AcceptInviteRequest = {},
  ): Promise<{ actor: ActorSummary; space: Space; member: SpaceMember }> {
    return request<{ actor: ActorSummary; space: Space; member: SpaceMember }>(
      `/invites/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body: payload },
    );
  },

  // --- 4.4 Actor（含 Agent）与 API Token ---
  async listActors(kind?: 'human' | 'agent'): Promise<Actor[]> {
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    const res = await request<{ actors: Actor[] }>(`/actors${query}`);
    return res.actors;
  },

  async createAgent(payload: CreateAgentRequest): Promise<Actor> {
    const res = await request<{ actor: Actor }>('/actors/agents', {
      method: 'POST',
      body: payload,
    });
    return res.actor;
  },

  async updateAgent(actorId: string, payload: UpdateAgentRequest): Promise<Actor> {
    const res = await request<{ actor: Actor }>(`/actors/agents/${encodeURIComponent(actorId)}`, {
      method: 'PATCH',
      body: payload,
    });
    return res.actor;
  },

  deleteAgent(actorId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/actors/agents/${encodeURIComponent(actorId)}`, {
      method: 'DELETE',
    });
  },

  async listTokens(): Promise<ApiToken[]> {
    const res = await request<{ tokens: ApiToken[] }>('/tokens');
    return res.tokens;
  },

  createToken(payload: CreateApiTokenRequest): Promise<CreateApiTokenResponse> {
    return request<CreateApiTokenResponse>('/tokens', {
      method: 'POST',
      body: payload,
    });
  },

  revokeToken(tokenId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/tokens/${encodeURIComponent(tokenId)}`, {
      method: 'DELETE',
    });
  },

  // --- 4.5 任务、活快照、事件流水 ---
  async listItems(
    spaceIdOrSlug: string,
    params: ListItemsParams = {},
  ): Promise<{ items: ItemWithRelations[]; total: number }> {
    const search = new URLSearchParams();
    if (params.parent_seq !== undefined) search.set('parent_seq', String(params.parent_seq));
    if (params.statuses && params.statuses.length > 0) {
      search.set('statuses', params.statuses.join(','));
    }
    if (params.assignee) search.set('assignee', params.assignee);
    if (params.cue_to) search.set('cue_to', params.cue_to);
    if (params.tag) search.set('tag', params.tag);
    if (params.priority) search.set('priority', params.priority);
    if (params.keyword) search.set('keyword', params.keyword);
    if (params.include_canceled) search.set('include_canceled', 'true');
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.offset !== undefined) search.set('offset', String(params.offset));
    const qs = search.toString();
    return request<{ items: ItemWithRelations[]; total: number }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items${qs ? `?${qs}` : ''}`,
    );
  },

  createItem(
    spaceIdOrSlug: string,
    payload: CreateItemRequest,
  ): Promise<{ item: ItemWithRelations; event_id: string }> {
    return request<{ item: ItemWithRelations; event_id: string }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items`,
      { method: 'POST', body: { source: 'ui', ...payload } },
    );
  },

  async getItem(spaceIdOrSlug: string, seq: number): Promise<ItemWithRelations> {
    const res = await request<{ item: ItemWithRelations }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}`,
    );
    return res.item;
  },

  updateItem(
    spaceIdOrSlug: string,
    seq: number,
    payload: UpdateItemRequest,
  ): Promise<{ item: ItemWithRelations; event_id: string; diff: EventDiff }> {
    return request<{ item: ItemWithRelations; event_id: string; diff: EventDiff }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}`,
      { method: 'PATCH', body: { source: 'ui', ...payload } },
    );
  },

  cueItem(
    spaceIdOrSlug: string,
    seq: number,
    payload: CueItemRequest,
  ): Promise<{ item: ItemWithRelations; event_id: string }> {
    return request<{ item: ItemWithRelations; event_id: string }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}/cue`,
      { method: 'POST', body: { source: 'ui', ...payload } },
    );
  },

  async listItemEvents(spaceIdOrSlug: string, seq: number): Promise<ItemEvent[]> {
    const res = await request<{ events: ItemEvent[] }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}/events`,
    );
    return res.events;
  },

  // --- 4.7 附件上传与删除 ---
  async uploadAttachment(
    spaceIdOrSlug: string,
    file: File,
    options?: { itemSeq?: number; caption?: string },
  ): Promise<Attachment> {
    const formData = new FormData();
    formData.append('file', file);
    if (options?.itemSeq !== undefined) {
      formData.append('item_seq', String(options.itemSeq));
    }
    if (options?.caption) {
      formData.append('caption', options.caption);
    }
    const res = await request<{ attachment: Attachment }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/attachments`,
      { method: 'POST', formData },
    );
    return res.attachment;
  },

  deleteAttachment(attachmentId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/attachments/${encodeURIComponent(attachmentId)}`, {
      method: 'DELETE',
    });
  },

  // --- 4.8 Git Integrations & External Links ---
  async listGitIntegrations(spaceIdOrSlug: string): Promise<GitIntegration[]> {
    const res = await request<{ integrations: GitIntegration[] }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/git-integrations`,
    );
    return res.integrations;
  },

  async createGitIntegration(
    spaceIdOrSlug: string,
    payload: CreateGitIntegrationRequest,
  ): Promise<GitIntegration> {
    const res = await request<{ integration: GitIntegration }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/git-integrations`,
      { method: 'POST', body: payload },
    );
    return res.integration;
  },

  async updateGitIntegration(
    spaceIdOrSlug: string,
    integrationId: string,
    payload: UpdateGitIntegrationRequest,
  ): Promise<GitIntegration> {
    const res = await request<{ integration: GitIntegration }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/git-integrations/${encodeURIComponent(integrationId)}`,
      { method: 'PATCH', body: payload },
    );
    return res.integration;
  },

  deleteGitIntegration(spaceIdOrSlug: string, integrationId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/git-integrations/${encodeURIComponent(integrationId)}`,
      { method: 'DELETE' },
    );
  },

  async createExternalLink(
    spaceIdOrSlug: string,
    seq: number,
    payload: CreateExternalLinkRequest,
  ): Promise<ExternalLink> {
    const res = await request<{ external_link: ExternalLink }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}/external-links`,
      { method: 'POST', body: payload },
    );
    return res.external_link;
  },

  syncExternalLink(
    spaceIdOrSlug: string,
    seq: number,
    linkId: string,
  ): Promise<{ external_link: ExternalLink; synced: boolean; item: ItemWithRelations }> {
    return request<{ external_link: ExternalLink; synced: boolean; item: ItemWithRelations }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}/external-links/${encodeURIComponent(linkId)}/sync`,
      { method: 'POST' },
    );
  },

  deleteExternalLink(spaceIdOrSlug: string, seq: number, linkId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/items/${seq}/external-links/${encodeURIComponent(linkId)}`,
      { method: 'DELETE' },
    );
  },

  // --- 4.9 Outgoing Webhooks ---
  async listWebhooks(spaceIdOrSlug: string): Promise<Webhook[]> {
    const res = await request<{ webhooks: Webhook[] }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/webhooks`,
    );
    return res.webhooks;
  },

  async createWebhook(spaceIdOrSlug: string, payload: CreateWebhookRequest): Promise<Webhook> {
    const res = await request<{ webhook: Webhook }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/webhooks`,
      { method: 'POST', body: payload },
    );
    return res.webhook;
  },

  async updateWebhook(
    spaceIdOrSlug: string,
    webhookId: string,
    payload: UpdateWebhookRequest,
  ): Promise<Webhook> {
    const res = await request<{ webhook: Webhook }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/webhooks/${encodeURIComponent(webhookId)}`,
      { method: 'PATCH', body: payload },
    );
    return res.webhook;
  },

  deleteWebhook(spaceIdOrSlug: string, webhookId: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/webhooks/${encodeURIComponent(webhookId)}`,
      { method: 'DELETE' },
    );
  },

  testWebhook(spaceIdOrSlug: string, webhookId: string): Promise<TestWebhookResponse> {
    return request<TestWebhookResponse>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/webhooks/${encodeURIComponent(webhookId)}/test`,
      { method: 'POST' },
    );
  },

  async listWebhookDeliveries(spaceIdOrSlug: string, webhookId: string): Promise<WebhookDelivery[]> {
    const res = await request<{ deliveries: WebhookDelivery[] }>(
      `/spaces/${encodeURIComponent(spaceIdOrSlug)}/webhooks/${encodeURIComponent(webhookId)}/deliveries`,
    );
    return res.deliveries;
  },

  // --- 4.10 系统运行配置 ---
  instanceMembers: () => request<InstanceMembersResponse>('/settings/members'),
  changeInstanceRole: (id: string, body: ChangeInstanceRole) =>
    request<InstanceMembersResponse>('/settings/members/' + encodeURIComponent(id), {
      method: 'PATCH',
      body,
    }),
  testFeishuCredentials: () =>
    request<ConnectionResult>('/settings/test-feishu', { method: 'POST', body: {} }),
  getSettings(): Promise<AppSettingsView> {
    return request<AppSettingsView>('/settings');
  },

  updateSettings(payload: UpdateAppSettingsRequest): Promise<AppSettingsView> {
    return request<AppSettingsView>('/settings', {
      method: 'PATCH',
      body: payload,
    });
  },

  testLlm(): Promise<TestLlmResponse> {
    return request<TestLlmResponse>('/settings/test-llm', { method: 'POST' });
  },
};
