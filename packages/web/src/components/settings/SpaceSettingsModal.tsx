import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  DEFAULT_WEBHOOK_EVENTS,
  EVENT_TYPES,
  GIT_PROVIDERS,
  SLUG_REGEX,
  SYNC_DIRECTIONS,
  type Actor,
  type ActorSummary,
  type EventType,
  type GitIntegration,
  type GitProvider,
  type InviteLink,
  type SpaceMember,
  type SpaceRole,
  type SpaceSummary,
  type SyncDirection,
  type Webhook,
  type WebhookDelivery,
} from '@cuedo/shared';
import { Check, Copy, GitBranch, Link2, Loader2, Send, Settings2, Trash2, User, UserPlus, Users, Webhook as WebhookIcon } from 'lucide-react';
import { AddIcon, AgentIcon } from '@/components/ui/WorkspaceIcons';
import { api, ApiClientError } from '@/lib/api.ts';
import { copyToClipboard, EVENT_TYPE_LABEL, formatDateTime, formatRelativeTime } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { CustomCheckbox } from '../ui/CustomCheckbox.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';
import { Input } from '../ui/input.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Switch } from '../ui/switch.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { Textarea } from '../ui/textarea.tsx';

interface SpaceSettingsModalProps {
  open: boolean;
  space: SpaceSummary;
  members: SpaceMember[];
  currentActor: ActorSummary;
  actorMap: Map<string, ActorSummary>;
  onClose: () => void;
  onUpdated: (newSlug?: string) => void;
  onDeleted: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

type SettingsTab = 'general' | 'members' | 'invites' | 'git' | 'webhooks';

const SYNC_DIRECTION_LABELS: Record<SyncDirection, string> = {
  bidirectional: '双向同步',
  pull_only: '仅从 Git 拉取',
  push_only: '仅向 Git 推送',
};

const ROLE_OPTIONS: SelectOption<SpaceRole>[] = [
  { value: 'member', label: '成员', sublabel: 'Member' },
  { value: 'owner', label: '管理员', sublabel: 'Owner' },
];

const GIT_PROVIDER_OPTIONS: SelectOption<GitProvider>[] = GIT_PROVIDERS.map((p) => ({
  value: p,
  label: p.toUpperCase(),
}));

const SYNC_DIRECTION_OPTIONS: SelectOption<SyncDirection>[] = SYNC_DIRECTIONS.map((d) => ({
  value: d,
  label: SYNC_DIRECTION_LABELS[d],
}));

/** 空间设置弹窗：成员管理、免 SMTP 邀请链接、Git 仓库同步、Outgoing Webhook、空间信息 */
export function SpaceSettingsModal({
  open,
  space,
  members,
  currentActor,
  actorMap,
  onClose,
  onUpdated,
  onDeleted,
  onNotify,
}: SpaceSettingsModalProps) {
  const isOwner = space.my_role === 'owner';
  const [tab, setTab] = useState<SettingsTab>('members');

  // 基础信息表单
  const [name, setName] = useState(space.name);
  const [slug, setSlug] = useState(space.slug);
  const [description, setDescription] = useState(space.description ?? '');
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 成员管理
  const [allActors, setAllActors] = useState<Actor[]>([]);
  const [selectedActorId, setSelectedActorId] = useState('');
  const [addMemberRole, setAddMemberRole] = useState<SpaceRole>('member');
  const [memberBusy, setMemberBusy] = useState(false);

  // 邀请链接
  const [invites, setInvites] = useState<InviteLink[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [inviteRole, setInviteRole] = useState<SpaceRole>('member');
  const [inviteMaxUses, setInviteMaxUses] = useState('');
  const [inviteExpiresHours, setInviteExpiresHours] = useState('168');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Git 集成
  const [gitList, setGitList] = useState<GitIntegration[]>([]);
  const [gitLoading, setGitLoading] = useState(false);
  const [gitProvider, setGitProvider] = useState<GitProvider>('github');
  const [gitBaseUrl, setGitBaseUrl] = useState('');
  const [gitRepo, setGitRepo] = useState('');
  const [gitToken, setGitToken] = useState('');
  const [gitDirection, setGitDirection] = useState<SyncDirection>('bidirectional');
  const [gitCueLabel, setGitCueLabel] = useState('cue');
  const [gitAutoSync, setGitAutoSync] = useState(false);
  const [justCreatedGit, setJustCreatedGit] = useState<GitIntegration | null>(null);

  // Outgoing Webhooks
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [webhooksLoading, setWebhooksLoading] = useState(false);
  const [whName, setWhName] = useState('');
  const [whUrl, setWhUrl] = useState('');
  const [whSecret, setWhSecret] = useState('');
  const [whEvents, setWhEvents] = useState<(EventType | '*')[]>([...DEFAULT_WEBHOOK_EVENTS]);
  const [testingWhId, setTestingWhId] = useState<string | null>(null);
  const [expandedWhId, setExpandedWhId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<Record<string, WebhookDelivery[]>>({});

  // 仅在弹窗打开或切换不同 Space 时重置表单草稿
  const spaceRef = useRef(space);
  spaceRef.current = space;
  const prevOpenSpaceRef = useRef<{ open: boolean; id: string }>({ open: false, id: '' });

  useEffect(() => {
    const prev = prevOpenSpaceRef.current;
    const shouldReset = open && (!prev.open || prev.id !== space.id);
    prevOpenSpaceRef.current = { open, id: space.id };
    if (!shouldReset) return;
    setName(spaceRef.current.name);
    setSlug(spaceRef.current.slug);
    setDescription(spaceRef.current.description ?? '');
    setConfirmDelete(false);
    setJustCreatedGit(null);
  }, [open, space.id]);

  const loadActors = useCallback(async () => {
    try {
      const list = await api.listActors();
      setAllActors(list);
    } catch {
      // 忽略
    }
  }, []);

  const loadInvites = useCallback(async () => {
    if (!isOwner) return;
    setInvitesLoading(true);
    try {
      const list = await api.listInvites(space.slug);
      setInvites(list);
    } catch {
      setInvites([]);
    } finally {
      setInvitesLoading(false);
    }
  }, [space.slug, isOwner]);

  const loadGitIntegrations = useCallback(async () => {
    setGitLoading(true);
    try {
      const list = await api.listGitIntegrations(space.slug);
      setGitList(list);
    } catch {
      setGitList([]);
    } finally {
      setGitLoading(false);
    }
  }, [space.slug]);

  const loadWebhooks = useCallback(async () => {
    if (!isOwner) return;
    setWebhooksLoading(true);
    try {
      const list = await api.listWebhooks(space.slug);
      setWebhooks(list);
    } catch {
      setWebhooks([]);
    } finally {
      setWebhooksLoading(false);
    }
  }, [space.slug, isOwner]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'members') void loadActors();
    if (tab === 'invites') void loadInvites();
    if (tab === 'git') void loadGitIntegrations();
    if (tab === 'webhooks') void loadWebhooks();
  }, [open, tab, loadActors, loadInvites, loadGitIntegrations, loadWebhooks]);

  const handleCopy = async (id: string, text: string, label = '已复制到剪贴板') => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      onNotify('success', label);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  /** 保存空间基础设置 */
  const handleSaveGeneral = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const cleanSlug = slug.trim().toLowerCase();
    if (!SLUG_REGEX.test(cleanSlug)) {
      onNotify('error', 'Slug 格式不合法（仅支持小写字母、数字和连字符）');
      return;
    }
    setSavingGeneral(true);
    try {
      const updated = await api.updateSpace(space.slug, {
        name: name.trim(),
        slug: cleanSlug,
        description: description.trim() || null,
      });
      onNotify('success', '空间信息已更新');
      onUpdated(updated.slug !== space.slug ? updated.slug : undefined);
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '更新空间失败');
    } finally {
      setSavingGeneral(false);
    }
  };

  const handleDeleteSpace = async () => {
    try {
      await api.deleteSpace(space.slug);
      onNotify('success', `已删除空间「${space.name}」`);
      onClose();
      onDeleted();
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '删除空间失败');
    }
  };

  /** 拉入已有成员/Agent */
  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedActorId) return;
    setMemberBusy(true);
    try {
      await api.addSpaceMember(space.slug, {
        actor_id: selectedActorId,
        role: addMemberRole,
      });
      setSelectedActorId('');
      onNotify('success', '已添加到当前空间');
      onUpdated();
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '添加成员失败');
    } finally {
      setMemberBusy(false);
    }
  };

  const handleChangeMemberRole = async (actorId: string, role: SpaceRole) => {
    setMemberBusy(true);
    try {
      await api.updateSpaceMember(space.slug, actorId, { role });
      onNotify('success', '成员角色已更新');
      onUpdated();
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '修改角色失败');
    } finally {
      setMemberBusy(false);
    }
  };

  const handleRemoveMember = async (member: SpaceMember) => {
    setMemberBusy(true);
    try {
      await api.removeSpaceMember(space.slug, member.actor_id);
      onNotify(
        'success',
        member.actor_id === currentActor.id ? '已退出该空间' : `已移除 ${member.actor.name}`,
      );
      if (member.actor_id === currentActor.id) {
        onClose();
        onDeleted();
      } else {
        onUpdated();
      }
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '移除成员失败');
    } finally {
      setMemberBusy(false);
    }
  };

  /** 生成免 SMTP 邀请链接 */
  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const maxUses = inviteMaxUses.trim() ? Number.parseInt(inviteMaxUses.trim(), 10) : null;
      const expiresHours = inviteExpiresHours.trim()
        ? Number.parseFloat(inviteExpiresHours.trim())
        : null;
      const created = await api.createInvite(space.slug, {
        role: inviteRole,
        max_uses: Number.isFinite(maxUses) && maxUses && maxUses > 0 ? maxUses : null,
        expires_in_hours:
          Number.isFinite(expiresHours) && expiresHours && expiresHours > 0 ? expiresHours : null,
      });
      setInvites((prev) => [created, ...prev]);
      const fullUrl = created.invite_url || `${window.location.origin}/invite/${created.token}`;
      await handleCopy(created.id, fullUrl, '邀请链接已生成并复制到剪贴板');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '创建邀请链接失败');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      await api.revokeInvite(space.slug, inviteId);
      await loadInvites();
      onNotify('success', '邀请链接已吊销');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '吊销失败');
    }
  };

  /** 创建 Git 仓库双向同步集成 */
  const handleCreateGit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createGitIntegration(space.slug, {
        provider: gitProvider,
        base_url: gitBaseUrl.trim() || null,
        repo: gitRepo.trim(),
        access_token: gitToken.trim(),
        sync_direction: gitDirection,
        cue_label: gitCueLabel.trim(),
        auto_sync_new_items: gitAutoSync,
        enabled: true,
      });
      setJustCreatedGit(created);
      setGitList((prev) => [created, ...prev]);
      setGitRepo('');
      setGitToken('');
      setGitBaseUrl('');
      onNotify('success', 'Git 仓库集成已创建，请将入站 Webhook URL 配置到代码托管平台');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '添加 Git 集成失败');
    }
  };

  const handleToggleGit = async (item: GitIntegration) => {
    try {
      const updated = await api.updateGitIntegration(space.slug, item.id, {
        enabled: !item.enabled,
      });
      setGitList((prev) => prev.map((g) => (g.id === item.id ? updated : g)));
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '更新状态失败');
    }
  };

  const handleDeleteGit = async (id: string) => {
    try {
      await api.deleteGitIntegration(space.slug, id);
      setGitList((prev) => prev.filter((g) => g.id !== id));
      onNotify('success', '已删除 Git 仓库集成');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '删除失败');
    }
  };

  /** 创建 Outgoing Webhook */
  const handleCreateWebhook = async (e: FormEvent) => {
    e.preventDefault();
    if (whEvents.length === 0) {
      onNotify('error', '请至少选择一个订阅事件');
      return;
    }
    try {
      const created = await api.createWebhook(space.slug, {
        name: whName.trim(),
        url: whUrl.trim(),
        secret: whSecret.trim() || undefined,
        events: whEvents,
        enabled: true,
      });
      setWebhooks((prev) => [created, ...prev]);
      setWhName('');
      setWhUrl('');
      setWhSecret('');
      onNotify('success', 'Outgoing Webhook 已创建');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '创建 Webhook 失败');
    }
  };

  const handleTestWebhook = async (wh: Webhook) => {
    setTestingWhId(wh.id);
    try {
      const res = await api.testWebhook(space.slug, wh.id);
      if (res.ok) {
        onNotify('success', `测试投递成功 (HTTP ${res.response_status ?? 200})`);
      } else {
        onNotify('error', `测试投递失败：${res.error_message ?? `HTTP ${res.response_status}`}`);
      }
      if (expandedWhId === wh.id) {
        const logs = await api.listWebhookDeliveries(space.slug, wh.id);
        setDeliveries((prev) => ({ ...prev, [wh.id]: logs }));
      }
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '测试 Webhook 失败');
    } finally {
      setTestingWhId(null);
    }
  };

  const handleToggleDeliveries = async (whId: string) => {
    if (expandedWhId === whId) {
      setExpandedWhId(null);
      return;
    }
    setExpandedWhId(whId);
    try {
      const logs = await api.listWebhookDeliveries(space.slug, whId);
      setDeliveries((prev) => ({ ...prev, [whId]: logs }));
    } catch {
      // 忽略
    }
  };

  const candidateActorOptions: SelectOption<string>[] = useMemo(() => {
    const memberIds = new Set(members.map((m) => m.actor_id));
    const candidates = allActors.filter((a) => !memberIds.has(a.id));
    return candidates.map((a) => ({
      value: a.id,
      label: a.name,
      sublabel: `@${a.handle}`,
      icon:
        a.kind === 'agent' ? (
          <AgentIcon size={12} className="text-[var(--doing-color)]" />
        ) : (
          <User size={12} className="text-[var(--text-muted)]" />
        ),
    }));
  }, [allActors, members]);

  const tabs: { id: SettingsTab; label: string; icon: typeof Users; ownerOnly?: boolean }[] = [
    { id: 'members', label: '成员管理', icon: Users },
    { id: 'invites', label: '邀请链接', icon: Link2, ownerOnly: true },
    { id: 'git', label: 'Git 同步', icon: GitBranch },
    { id: 'webhooks', label: '事件通知', icon: WebhookIcon, ownerOnly: true },
    { id: 'general', label: '空间信息', icon: Settings2 },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`空间设置 · ${space.name}`}
      subtitle={`/${space.slug} · ${space.member_count} 名成员 · ${isOwner ? '空间管理员' : '空间成员'}`}
      maxWidthClass="max-w-3xl"
    >
      {/* 顶部清爽 shadcn Underline Tabs */}
      <Tabs
        className="sticky top-0 z-10 bg-[var(--surface-card)]"
        value={tab}
        onValueChange={(v) => {
          if (
            v === 'members' ||
            v === 'invites' ||
            v === 'git' ||
            v === 'webhooks' ||
            v === 'general'
          ) {
            setTab(v);
          }
        }}
      >
        <TabsList variant="underline">
          {tabs
            .filter((t) => !t.ownerOnly || isOwner)
            .map((t) => {
              const Icon = t.icon;
              return (
                <TabsTrigger key={t.id} value={t.id} className="shrink-0">
                  <Icon size={15} strokeWidth={1.85} />
                  <span>{t.label}</span>
                </TabsTrigger>
              );
            })}
        </TabsList>
      </Tabs>

      <div className="settings-body p-4 sm:p-6 space-y-5">
        {/* Tab 1: 成员管理 */}
        {tab === 'members' && (
          <div className="space-y-4">
            {isOwner && (
              <form
                onSubmit={handleAddMember}
                className="rounded-xl p-4 flex flex-wrap items-center gap-2.5 bg-[var(--surface-workspace)] border border-[var(--border-default)]"
              >
                <UserPlus size={14} className="shrink-0 text-[var(--text-muted)]" />
                <CustomSelect
                  value={selectedActorId}
                  options={candidateActorOptions}
                  onChange={setSelectedActorId}
                  placeholder={
                    candidateActorOptions.length > 0
                      ? '选择要加入空间的用户或 Agent…'
                      : '没有可添加的成员，请使用邀请链接'
                  }
                  disabled={candidateActorOptions.length === 0}
                  className="flex-1 min-w-[200px]"
                  ariaLabel="选择站内成员或 Agent"
                />
                <CustomSelect
                  value={addMemberRole}
                  options={ROLE_OPTIONS}
                  onChange={setAddMemberRole}
                  menuWidthClass="min-w-[140px]"
                  className="w-[116px]"
                  ariaLabel="新增成员角色"
                />
                <Button type="submit" disabled={!selectedActorId || memberBusy}>
                  拉入空间
                </Button>
              </form>
            )}

            <div className="rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] bg-[var(--surface-card)]">
              {members.map((m) => {
                const isSelf = m.actor_id === currentActor.id;
                return (
                  <div
                    key={m.actor_id}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ActorBadge actor={m.actor} actorMap={actorMap} showHandle />
                      {isSelf && (
                        <Badge variant="subtle" className="text-[10px]">
                          我
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isOwner ? (
                        <CustomSelect
                          value={m.role}
                          options={ROLE_OPTIONS}
                          disabled={memberBusy}
                          onChange={(role) => void handleChangeMemberRole(m.actor_id, role)}
                          align="right"
                          menuWidthClass="min-w-[140px]"
                          className="w-[104px]"
                          ariaLabel="修改成员角色"
                        />
                      ) : (
                        <span className="font-seq text-xs text-[var(--text-muted)]">
                          {m.role === 'owner' ? '管理员' : '成员'}
                        </span>
                      )}

                      {(isOwner || isSelf) && (
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={memberBusy}
                          onClick={() => void handleRemoveMember(m)}
                          title={isSelf ? '退出此空间' : '移除成员'}
                        >
                          {isSelf ? '退出' : '移除'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Tab 2: 免 SMTP 邀请链接 */}
        {tab === 'invites' && isOwner && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateInvite}
              className="rounded-xl p-4 space-y-3 bg-[var(--surface-workspace)] border border-[var(--border-default)]"
            >
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                生成免邮箱验证的邀请链接
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                将链接通过微信、飞书或 Slack 发给协作者，打开后无需配置 SMTP
                即可直接注册并加入当前空间。
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs mb-1 text-[var(--text-muted)]">加入角色</label>
                  <CustomSelect
                    value={inviteRole}
                    options={ROLE_OPTIONS}
                    onChange={setInviteRole}
                    ariaLabel="邀请链接角色"
                  />
                </div>
                <div>
                  <label
                    htmlFor="SpaceSettingsModal-inviteMaxUses"
                    className="block text-xs mb-1 text-[var(--text-muted)]"
                  >
                    使用次数上限（留空不限）
                  </label>
                  <Input
                    id="SpaceSettingsModal-inviteMaxUses"
                    type="number"
                    min={1}
                    max={1000}
                    value={inviteMaxUses}
                    onChange={(e) => setInviteMaxUses(e.target.value)}
                    placeholder="例如 5"
                    className="font-seq"
                  />
                </div>
                <div>
                  <label
                    htmlFor="SpaceSettingsModal-inviteExpiresHours"
                    className="block text-xs mb-1 text-[var(--text-muted)]"
                  >
                    有效期（小时，留空永久）
                  </label>
                  <Input
                    id="SpaceSettingsModal-inviteExpiresHours"
                    type="number"
                    min={1}
                    max={8760}
                    value={inviteExpiresHours}
                    onChange={(e) => setInviteExpiresHours(e.target.value)}
                    placeholder="168 (7 天)"
                    className="font-seq"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit">
                  <AddIcon size={13} />
                  <span>生成并复制邀请链接</span>
                </Button>
              </div>
            </form>

            {invitesLoading ? (
              <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                加载邀请链接中…
              </div>
            ) : invites.length === 0 ? (
              <div className="py-6 text-center text-[12px] text-[var(--text-muted)]">
                尚未生成邀请链接。
              </div>
            ) : (
              <div className="space-y-2">
                {invites.map((inv) => {
                  const fullUrl = inv.invite_url || `${window.location.origin}/invite/${inv.token}`;
                  const revoked = Boolean(inv.revoked_at);
                  const expired = inv.expires_at
                    ? new Date(inv.expires_at).getTime() < Date.now()
                    : false;
                  const exhausted = inv.max_uses !== null && inv.used_count >= inv.max_uses;
                  const inactive = revoked || expired || exhausted;

                  return (
                    <div
                      key={inv.id}
                      className={cn(
                        'rounded-xl p-3 text-[12px] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[var(--surface-card)] border border-[var(--border-subtle)]',
                        inactive && 'opacity-55',
                      )}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-seq truncate max-w-[340px] text-[var(--text-primary)]">
                            {fullUrl}
                          </span>
                          <Badge variant="secondary" className="text-[11px]">
                            {inv.role === 'owner' ? '管理员' : '成员'}
                          </Badge>
                          {inactive && (
                            <Badge variant="destructive" className="text-[11px]">
                              {revoked ? '已吊销' : exhausted ? '已用尽' : '已过期'}
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs text-[var(--text-muted)]">
                          已使用 <span className="font-seq">{inv.used_count}</span>
                          {inv.max_uses ? ` / ${inv.max_uses}` : ' 次'} ·{' '}
                          {inv.expires_at ? `过期于 ${formatDateTime(inv.expires_at)}` : '永不过期'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!inactive && (
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => void handleCopy(inv.id, fullUrl, '邀请链接已复制')}
                          >
                            {copiedId === inv.id ? <Check size={11} /> : <Copy size={11} />}
                            <span>复制</span>
                          </Button>
                        )}
                        {!revoked && (
                          <Button
                            variant="destructive"
                            size="xs"
                            onClick={() => void handleRevokeInvite(inv.id)}
                          >
                            吊销
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Git 仓库双向同步 */}
        {tab === 'git' && (
          <div className="space-y-4">
            {justCreatedGit && (
              <div className="rounded-xl p-4 space-y-2 text-[12px] bg-[var(--cue-bg)] border border-[var(--cue-border)]">
                <div className="font-medium text-[var(--cue-color)]">
                  请将以下入站 Webhook 配置到 {justCreatedGit.provider.toUpperCase()} 仓库设置中
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-seq truncate text-[var(--text-primary)]">
                    URL:{' '}
                    {justCreatedGit.webhook_url ||
                      `${window.location.origin}/api/v1/webhooks/git/${justCreatedGit.id}`}
                  </span>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() =>
                      void handleCopy(
                        'git-wh-url',
                        justCreatedGit.webhook_url ||
                          `${window.location.origin}/api/v1/webhooks/git/${justCreatedGit.id}`,
                        '入站 Webhook URL 已复制',
                      )
                    }
                    className="shrink-0"
                  >
                    复制 URL
                  </Button>
                </div>
                {justCreatedGit.webhook_secret && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-seq truncate text-[var(--text-primary)]">
                      Secret: {justCreatedGit.webhook_secret}
                    </span>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        void handleCopy(
                          'git-wh-sec',
                          justCreatedGit.webhook_secret ?? '',
                          'Webhook Secret 已复制',
                        )
                      }
                      className="shrink-0"
                    >
                      复制 Secret
                    </Button>
                  </div>
                )}
              </div>
            )}

            {isOwner && (
              <form
                onSubmit={handleCreateGit}
                className="rounded-xl p-4 space-y-3 bg-[var(--surface-workspace)] border border-[var(--border-default)]"
              >
                <div className="text-[13px] font-medium text-[var(--text-primary)]">
                  绑定 Git 仓库（支持 GitHub / GitLab / Gitea 双向防回环同步）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs mb-1 text-[var(--text-muted)]">托管平台</label>
                    <CustomSelect
                      value={gitProvider}
                      options={GIT_PROVIDER_OPTIONS}
                      onChange={setGitProvider}
                      ariaLabel="托管平台"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="SpaceSettingsModal-gitRepo"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      仓库路径（owner/repo）
                    </label>
                    <Input
                      id="SpaceSettingsModal-gitRepo"
                      required
                      value={gitRepo}
                      onChange={(e) => setGitRepo(e.target.value)}
                      placeholder="例如 octocat/cuedo"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="SpaceSettingsModal-gitToken"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      Personal Access Token
                    </label>
                    <Input
                      id="SpaceSettingsModal-gitToken"
                      type="password"
                      required
                      value={gitToken}
                      onChange={(e) => setGitToken(e.target.value)}
                      placeholder="需具备 Issues 读写权限"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="SpaceSettingsModal-gitBaseUrl"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      自建实例地址（GitHub 留空）
                    </label>
                    <Input
                      id="SpaceSettingsModal-gitBaseUrl"
                      type="url"
                      value={gitBaseUrl}
                      onChange={(e) => setGitBaseUrl(e.target.value)}
                      placeholder="https://git.example.com"
                      className="font-seq"
                    />
                  </div>
                  <div>
                    <label className="block text-xs mb-1 text-[var(--text-muted)]">同步方向</label>
                    <CustomSelect
                      value={gitDirection}
                      options={SYNC_DIRECTION_OPTIONS}
                      onChange={setGitDirection}
                      ariaLabel="同步方向"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="SpaceSettingsModal-gitCueLabel"
                      className="block text-xs mb-1 text-[var(--text-muted)]"
                    >
                      Cue 状态映射 Label（留空不打标）
                    </label>
                    <Input
                      id="SpaceSettingsModal-gitCueLabel"
                      value={gitCueLabel}
                      onChange={(e) => setGitCueLabel(e.target.value)}
                      placeholder="cue"
                      className="font-seq"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <CustomCheckbox
                    checked={gitAutoSync}
                    onChange={setGitAutoSync}
                    label="新建任务自动推送创建远程 Issue"
                  />
                  <Button type="submit" className="shrink-0">
                    <AddIcon size={13} />
                    <span>绑定仓库</span>
                  </Button>
                </div>
              </form>
            )}

            {gitLoading ? (
              <div className="py-5 text-center text-[12px] text-[var(--text-muted)]">
                加载 Git 仓库配置…
              </div>
            ) : gitList.length === 0 ? (
              <div className="py-5 text-center text-[12px] text-[var(--text-muted)]">
                当前空间暂未绑定 Git 仓库。
              </div>
            ) : (
              <div className="space-y-2">
                {gitList.map((g) => {
                  const whUrlDisplay =
                    g.webhook_url || `${window.location.origin}/api/v1/webhooks/git/${g.id}`;
                  return (
                    <div
                      key={g.id}
                      className="rounded-xl p-4 text-[12px] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="secondary" className="uppercase font-seq text-[10px]">
                            {g.provider}
                          </Badge>
                          <span className="font-seq font-medium text-[var(--text-primary)]">
                            {g.repo}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            · {SYNC_DIRECTION_LABELS[g.sync_direction]}
                          </span>
                          {g.cue_label && (
                            <Badge variant="cue" className="text-[11px]">
                              label:{g.cue_label}
                            </Badge>
                          )}
                        </div>
                        <div className="text-xs font-seq truncate text-[var(--text-muted)]">
                          入站 Webhook: {whUrlDisplay}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            void handleCopy(`git-${g.id}`, whUrlDisplay, 'Webhook URL 已复制')
                          }
                        >
                          <Copy size={11} />
                          <span>复制回调</span>
                        </Button>
                        {isOwner && (
                          <>
                            <div className="inline-flex items-center gap-1.5">
                              <Switch
                                checked={g.enabled}
                                onCheckedChange={() => void handleToggleGit(g)}
                                aria-label={g.enabled ? '暂停同步' : '启用同步'}
                              />
                              <span className="text-xs text-[var(--text-muted)]">
                                {g.enabled ? '启用' : '暂停'}
                              </span>
                            </div>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => void handleDeleteGit(g.id)}
                              className="text-[var(--danger-color)] hover:text-[var(--danger-color)] hover:bg-[var(--danger-bg)]"
                              aria-label="删除 Git 集成"
                            >
                              <Trash2 size={12.5} />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Outgoing Webhooks */}
        {tab === 'webhooks' && isOwner && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateWebhook}
              className="rounded-xl p-4 space-y-3 bg-[var(--surface-workspace)] border border-[var(--border-default)]"
            >
              <div className="text-[13px] font-medium text-[var(--text-primary)]">
                添加 Webhook，将选中的任务事件发送到外部服务
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
                  通知名称
                  <Input
                    required
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="名称，如 飞书群通知机器人"
                  />
                </label>
                <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
                  接收地址（URL）
                  <Input
                    type="url"
                    required
                    value={whUrl}
                    onChange={(e) => setWhUrl(e.target.value)}
                    placeholder="https://example.com/webhook"
                    className="font-seq"
                  />
                </label>
              </div>
              <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
                签名密钥（选填）
                <Input
                  value={whSecret}
                  onChange={(e) => setWhSecret(e.target.value)}
                  placeholder="至少 8 位，留空则自动生成"
                  className="font-seq"
                />
              </label>
              <div>
                <div className="text-xs mb-1.5 text-[var(--text-muted)]">订阅事件</div>
                <div className="flex flex-wrap gap-1.5">
                  {(['*', ...EVENT_TYPES] as const).map((ev) => {
                    const checked = whEvents.includes(ev);
                    return (
                      <button
                        key={ev}
                        aria-pressed={checked}
                        type="button"
                        onClick={() => {
                          if (ev === '*') {
                            setWhEvents(checked ? [...DEFAULT_WEBHOOK_EVENTS] : ['*']);
                          } else {
                            const withoutStar = whEvents.filter((x) => x !== '*');
                            setWhEvents(
                              checked ? withoutStar.filter((x) => x !== ev) : [...withoutStar, ev],
                            );
                          }
                        }}
                        className={cn(
                          'rounded-lg px-2.5 py-1 text-xs cursor-pointer transition-colors border',
                          checked
                            ? 'bg-[var(--accent-bg)] text-[var(--accent-fg)] border-[var(--accent-bg)]'
                            : 'bg-[var(--surface-card)] text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)]',
                        )}
                      >
                        {ev === '*' ? '全部事件 (*)' : EVENT_TYPE_LABEL[ev]}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end">
                <Button type="submit">
                  <AddIcon size={13} />
                  <span>创建 Webhook</span>
                </Button>
              </div>
            </form>

            {webhooksLoading ? (
              <div className="py-5 text-center text-[12px] text-[var(--text-muted)]">
                加载 Webhooks…
              </div>
            ) : webhooks.length === 0 ? (
              <div className="py-5 text-center text-[12px] text-[var(--text-muted)]">
                还没有配置事件通知。
              </div>
            ) : (
              <div className="space-y-2.5">
                {webhooks.map((wh) => {
                  const logs = deliveries[wh.id] ?? [];
                  const expanded = expandedWhId === wh.id;
                  return (
                    <div
                      key={wh.id}
                      className="rounded-xl overflow-hidden text-[12px] bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                    >
                      <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[var(--text-primary)]">{wh.name}</span>
                            <Badge variant={wh.enabled ? 'done' : 'subtle'} className="text-[11px]">
                              {wh.enabled ? '启用中' : '已停用'}
                            </Badge>
                          </div>
                          <div className="font-seq text-xs truncate text-[var(--text-muted)]">
                            {wh.url}
                          </div>
                          {wh.secret && (
                            <div className="font-seq text-[11px] text-[var(--cue-color)]">
                              签名密钥：{wh.secret}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            variant="secondary"
                            size="xs"
                            disabled={testingWhId === wh.id}
                            onClick={() => void handleTestWebhook(wh)}
                          >
                            {testingWhId === wh.id ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Send size={11} />
                            )}
                            <span>测试</span>
                          </Button>
                          <Button
                            variant="secondary"
                            size="xs"
                            onClick={() => void handleToggleDeliveries(wh.id)}
                          >
                            {expanded ? '收起日志' : '投递日志'}
                          </Button>
                          <Switch
                            checked={wh.enabled}
                            aria-label={wh.enabled ? '停用 Webhook' : '启用 Webhook'}
                            onCheckedChange={async () => {
                              try {
                                const upd = await api.updateWebhook(space.slug, wh.id, {
                                  enabled: !wh.enabled,
                                });
                                setWebhooks((prev) => prev.map((x) => (x.id === wh.id ? upd : x)));
                              } catch (err) {
                                onNotify(
                                  'error',
                                  err instanceof ApiClientError ? err.message : '操作失败',
                                );
                              }
                            }}
                          />
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={async () => {
                              try {
                                await api.deleteWebhook(space.slug, wh.id);
                                setWebhooks((prev) => prev.filter((x) => x.id !== wh.id));
                                onNotify('success', 'Webhook 已删除');
                              } catch (err) {
                                onNotify(
                                  'error',
                                  err instanceof ApiClientError ? err.message : '删除失败',
                                );
                              }
                            }}
                            className="text-[var(--danger-color)] hover:text-[var(--danger-color)] hover:bg-[var(--danger-bg)]"
                            aria-label="删除 Webhook"
                          >
                            <Trash2 size={12.5} />
                          </Button>
                        </div>
                      </div>

                      {expanded && (
                        <div className="px-3.5 py-2.5 space-y-1.5 bg-[var(--bg-subtle)] border-t border-[var(--border-subtle)]">
                          {logs.length === 0 ? (
                            <div className="text-xs py-2 text-center text-[var(--text-muted)]">
                              暂无投递日志
                            </div>
                          ) : (
                            logs.slice(0, 10).map((d) => (
                              <div
                                key={d.id}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <Badge
                                    variant={
                                      d.status === 'success'
                                        ? 'done'
                                        : d.status === 'failed'
                                          ? 'destructive'
                                          : 'cue'
                                    }
                                    className="font-seq text-[10px]"
                                  >
                                    {d.status}
                                  </Badge>
                                  <span className="font-seq text-[var(--text-secondary)]">
                                    HTTP {d.response_status ?? '—'} · 第 {d.attempt} 次
                                  </span>
                                  {d.error_message && (
                                    <span className="truncate text-[var(--danger-color)]">
                                      {d.error_message}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 text-[var(--text-muted)]">
                                  {formatRelativeTime(d.updated_at)}
                                </span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 5: 基础信息与危险操作 */}
        {tab === 'general' && (
          <div className="space-y-5">
            <form onSubmit={handleSaveGeneral} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="SpaceSettingsModal-name"
                    className="block text-[13px] font-medium mb-1 text-[var(--text-secondary)]"
                  >
                    空间名称
                  </label>
                  <Input
                    id="SpaceSettingsModal-name"
                    required
                    disabled={!isOwner}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="SpaceSettingsModal-slug"
                    className="block text-[13px] font-medium mb-1 text-[var(--text-secondary)]"
                  >
                    空间地址标识（Slug）
                  </label>
                  <Input
                    id="SpaceSettingsModal-slug"
                    required
                    disabled={!isOwner}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value.toLowerCase())}
                    className="font-seq"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[13px] font-medium mb-1 text-[var(--text-secondary)]">
                  空间简介
                </label>
                <Textarea
                  rows={2}
                  disabled={!isOwner}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="resize-none"
                />
              </div>
              {isOwner && (
                <div className="flex justify-end">
                  <Button type="submit" disabled={savingGeneral}>
                    {savingGeneral ? '保存中…' : '保存更改'}
                  </Button>
                </div>
              )}
            </form>

            {isOwner && (
              <div className="rounded-xl p-4 space-y-2.5 bg-[var(--danger-bg)] border border-[var(--danger-border)]">
                <div className="text-[13px] font-medium text-[var(--danger-color)]">
                  危险操作：删除空间
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  删除后将级联清除该空间下所有任务、审计事件、附件和集成配置，且无法恢复。
                </p>
                {confirmDelete ? (
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="destructive-solid"
                      size="sm"
                      onClick={() => void handleDeleteSpace()}
                    >
                      确认永久删除「{space.name}」
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                      取消
                    </Button>
                  </div>
                ) : (
                  <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
                    删除此空间
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
