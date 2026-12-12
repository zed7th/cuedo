import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  formatSeq,
  ITEM_LINK_KINDS,
  ITEM_PRIORITIES,
  ITEM_STATUSES,
  normalizeTag,
  parseLinkSpec,
  type ActorSummary,
  type Attachment,
  type GitIntegration,
  type ItemEvent,
  type ItemLinkKind,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
  type UpdateItemRequest,
} from '@cuedo/shared';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileIcon,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Globe,
  History,
  Link2,
  Loader2,
  Paperclip,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Tag,
  Trash2,
  Undo2,
  Upload,
  User,
  X,
  Zap,
} from 'lucide-react';
import { api, ApiClientError } from '@/lib/api.ts';
import {
  DIFF_FIELD_LABEL,
  EVENT_SOURCE_LABEL,
  EVENT_TYPE_LABEL,
  formatBytes,
  formatDateTime,
  formatDiffValue,
  formatRelativeTime,
  isImageMime,
  isVideoMime,
  LINK_KIND_LABEL,
  PRIORITY_META,
  STATUS_META,
} from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';
import { Input } from '../ui/input.tsx';
import { Lightbox } from '../ui/Lightbox.tsx';
import { MarkdownView } from '../ui/MarkdownView.tsx';
import { StatusIcon } from '../ui/StatusBadge.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { Textarea } from '../ui/textarea.tsx';

interface ItemSnapshotDrawerProps {
  spaceKey: string;
  seq: number | null;
  members: SpaceMember[];
  actorMap: Map<string, ActorSummary>;
  refreshToken: number;
  onClose: () => void;
  onSelectSeq?: (seq: number) => void;
  onItemChanged: (item: ItemWithRelations) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

/** 链接类型小图标 */
function LinkKindIcon({ kind }: { kind: ItemLinkKind }) {
  if (kind === 'pr') return <GitPullRequest size={13} className="text-[var(--done-color)]" />;
  if (kind === 'commit') return <GitCommitHorizontal size={13} className="text-[var(--doing-color)]" />;
  if (kind === 'file') return <FileCode2 size={13} className="text-[var(--cue-color)]" />;
  return <Globe size={13} className="text-[var(--text-muted)]" />;
}

/**
 * Linear Issue Detail 级右侧滑出“活快照抽屉（Living Snapshot Drawer）”
 * - 桌面端呈 L2 纯白浮动圆角面板，与 L1 嵌入工作区几何呼应；移动端全高贴边
 * - 无框轻量两列键值属性区（全 Radix Select，零原生 select）
 * - 完整保留活快照分区（进展 / Markdown 说明 / 要点约束 / 产出链接 / 附件画廊+灯箱 / Git 双向同步 / 折叠审计与原子回滚）
 */
export function ItemSnapshotDrawer({
  spaceKey,
  seq,
  members,
  actorMap,
  refreshToken,
  onClose,
  onSelectSeq,
  onItemChanged,
  onNotify,
}: ItemSnapshotDrawerProps) {
  const [item, setItem] = useState<ItemWithRelations | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // 标题与正文编辑状态
  const [titleDraft, setTitleDraft] = useState('');
  const [parentSeqDraft, setParentSeqDraft] = useState('');
  const [editingBody, setEditingBody] = useState(false);
  const [bodyDraft, setBodyDraft] = useState('');

  // 最新进展行内编辑
  const [editingProgress, setEditingProgress] = useState(false);
  const [progressDraft, setProgressDraft] = useState('');

  // 快捷 Cue 呼叫浮层
  const [cuePanelOpen, setCuePanelOpen] = useState(false);
  const [cueProgress, setCueProgress] = useState('');
  const [cueTargetId, setCueTargetId] = useState('');

  // 标签 / 要点 / 产出链接新增
  const [tagInput, setTagInput] = useState('');
  const [addingTag, setAddingTag] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [addingLink, setAddingLink] = useState(false);
  const [linkKind, setLinkKind] = useState<ItemLinkKind>('pr');
  const [linkUri, setLinkUri] = useState('');
  const [linkLabel, setLinkLabel] = useState('');

  // 附件上传与灯箱预览
  const [uploadingAtt, setUploadingAtt] = useState(false);
  const [dragOverAtt, setDragOverAtt] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Git Issue 绑定卡片
  const [gitIntegrations, setGitIntegrations] = useState<GitIntegration[]>([]);
  const [gitPanelOpen, setGitPanelOpen] = useState(false);
  const [gitMode, setGitMode] = useState<'create' | 'bind'>('create');
  const [selectedGitId, setSelectedGitId] = useState('');
  const [externalIssueId, setExternalIssueId] = useState('');
  const [gitBusy, setGitBusy] = useState(false);

  // 审计流水（默认折叠）
  const [eventsOpen, setEventsOpen] = useState(false);
  const [events, setEvents] = useState<ItemEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);

  // 使用 ref 持有易变回调与编辑态，避免后台 SSE 静默刷新打断用户输入
  const onCloseRef = useRef(onClose);
  const onNotifyRef = useRef(onNotify);
  const editingBodyRef = useRef(editingBody);
  const editingProgressRef = useRef(editingProgress);
  onCloseRef.current = onClose;
  onNotifyRef.current = onNotify;
  editingBodyRef.current = editingBody;
  editingProgressRef.current = editingProgress;

  const loadItem = useCallback(
    async (preserveDrafts = false) => {
      if (seq === null) return;
      if (!preserveDrafts) setLoading(true);
      try {
        const detail = await api.getItem(spaceKey, seq);
        setItem(detail);
        setTitleDraft(detail.title);
        setParentSeqDraft(detail.parent_seq ? String(detail.parent_seq) : '');
        if (!preserveDrafts || !editingBodyRef.current) {
          setBodyDraft(detail.snapshot.body);
        }
        if (!preserveDrafts || !editingProgressRef.current) {
          setProgressDraft(detail.snapshot.progress ?? '');
        }
      } catch (err) {
        onNotifyRef.current('error', err instanceof ApiClientError ? err.message : '加载任务详情失败');
        onCloseRef.current();
      } finally {
        if (!preserveDrafts) setLoading(false);
      }
    },
    [spaceKey, seq],
  );

  const loadEvents = useCallback(async () => {
    if (seq === null) return;
    setEventsLoading(true);
    try {
      const list = await api.listItemEvents(spaceKey, seq);
      setEvents(list);
    } catch {
      // 忽略次要加载失败
    } finally {
      setEventsLoading(false);
    }
  }, [spaceKey, seq]);

  useEffect(() => {
    if (seq === null) {
      setItem(null);
      return;
    }
    setEditingBody(false);
    setEditingProgress(false);
    setCuePanelOpen(false);
    setGitPanelOpen(false);
    setEventsOpen(false);
    void loadItem(false);
  }, [seq, spaceKey, loadItem]);

  const prevRefreshTokenRef = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken === prevRefreshTokenRef.current) return;
    prevRefreshTokenRef.current = refreshToken;
    if (seq === null) return;
    void loadItem(true);
  }, [refreshToken, seq, loadItem]);

  useEffect(() => {
    if (eventsOpen && seq !== null) {
      void loadEvents();
    }
  }, [eventsOpen, seq, refreshToken, loadEvents]);

  const isOpen = seq !== null;
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    api
      .listGitIntegrations(spaceKey)
      .then((list) => {
        if (!active) return;
        setGitIntegrations(list);
        setSelectedGitId((prev) =>
          prev && list.some((g) => g.id === prev) ? prev : (list[0]?.id ?? ''),
        );
      })
      .catch(() => {
        if (active) setGitIntegrations([]);
      });
    return () => {
      active = false;
    };
  }, [spaceKey, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // 若 Radix Portal 下拉菜单正打开，交由菜单自行处理 Esc，避免误关抽屉
      if (e.key === 'Escape' && !lightboxId) {
        if (document.querySelector('[data-cuedo-portal-menu="true"]')) return;
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, lightboxId]);

  // 自定义下拉菜单选项
  const statusOptions: SelectOption<ItemStatus>[] = useMemo(
    () =>
      ITEM_STATUSES.map((s) => ({
        value: s,
        label: STATUS_META[s].label,
        icon: <StatusIcon status={s} size={12} pulse={false} />,
      })),
    [],
  );

  const priorityOptions: SelectOption<ItemPriority>[] = useMemo(
    () =>
      ITEM_PRIORITIES.map((p) => ({
        value: p,
        label: PRIORITY_META[p].label,
        icon: (
          <span
            className="size-1.5 rounded-full"
            style={{
              backgroundColor:
                p === 'urgent'
                  ? 'var(--urgent-color)'
                  : p === 'low'
                    ? 'var(--text-muted)'
                    : 'var(--text-secondary)',
            }}
          />
        ),
      })),
    [],
  );

  const memberSelectOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: '未指派' },
      ...members.map((m) => ({
        value: m.actor_id,
        label: m.actor.name,
        sublabel: `@${m.actor.handle}`,
        icon:
          m.actor.kind === 'agent' ? (
            <Bot size={12} className="text-[var(--doing-color)]" />
          ) : (
            <User size={12} className="text-[var(--text-muted)]" />
          ),
      })),
    ],
    [members],
  );

  const cueTargetOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: '默认呼叫创建人' },
      ...members.map((m) => ({
        value: m.actor_id,
        label: m.actor.name,
        sublabel: `@${m.actor.handle}`,
        icon:
          m.actor.kind === 'agent' ? (
            <Bot size={12} className="text-[var(--doing-color)]" />
          ) : (
            <User size={12} className="text-[var(--text-muted)]" />
          ),
      })),
    ],
    [members],
  );

  const linkKindOptions: SelectOption<ItemLinkKind>[] = useMemo(
    () =>
      ITEM_LINK_KINDS.map((k) => ({
        value: k,
        label: LINK_KIND_LABEL[k],
        icon: <LinkKindIcon kind={k} />,
      })),
    [],
  );

  const gitIntegrationOptions: SelectOption<string>[] = useMemo(
    () =>
      gitIntegrations.map((g) => ({
        value: g.id,
        label: g.repo,
        sublabel: g.provider.toUpperCase(),
      })),
    [gitIntegrations],
  );

  if (seq === null) return null;

  /** 统一带 CAS 乐观锁的更新方法 */
  const patchItem = async (payload: UpdateItemRequest, successMsg?: string) => {
    if (!item) return;
    setSaving(true);
    try {
      const res = await api.updateItem(spaceKey, item.seq, {
        expected_version: item.version,
        ...payload,
      });
      setItem(res.item);
      setTitleDraft(res.item.title);
      setParentSeqDraft(res.item.parent_seq ? String(res.item.parent_seq) : '');
      setBodyDraft(res.item.snapshot.body);
      setProgressDraft(res.item.snapshot.progress ?? '');
      onItemChanged(res.item);
      if (eventsOpen) void loadEvents();
      if (successMsg) onNotify('success', successMsg);
    } catch (err) {
      if (err instanceof ApiClientError && err.versionConflict) {
        const latest = err.versionConflict.latest_item;
        setItem(latest);
        setTitleDraft(latest.title);
        setBodyDraft(latest.snapshot.body);
        setProgressDraft(latest.snapshot.progress ?? '');
        onItemChanged(latest);
        onNotify('info', '任务已被他人更新，已自动刷新为最新版本，请确认后重试');
      } else {
        onNotify('error', err instanceof ApiClientError ? err.message : '更新任务失败');
      }
    } finally {
      setSaving(false);
    }
  };

  /** 提交 Cue 呼叫 */
  const handleCueSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!item || !cueProgress.trim()) return;
    setSaving(true);
    try {
      const res = await api.cueItem(spaceKey, item.seq, {
        expected_version: item.version,
        progress: cueProgress.trim(),
        cue_to_id: cueTargetId || null,
      });
      setItem(res.item);
      setProgressDraft(res.item.snapshot.progress ?? '');
      setCuePanelOpen(false);
      setCueProgress('');
      onItemChanged(res.item);
      if (eventsOpen) void loadEvents();
      onNotify('success', `已将 ${formatSeq(item.seq)} 推入 Cue`);
    } catch (err) {
      if (err instanceof ApiClientError && err.versionConflict) {
        setItem(err.versionConflict.latest_item);
        onNotify('info', '版本已更新，请重新确认后发送 Cue');
      } else {
        onNotify('error', err instanceof ApiClientError ? err.message : '发起 Cue 失败');
      }
    } finally {
      setSaving(false);
    }
  };

  /** 上传一个或多个附件并绑定至当前任务 */
  const handleUploadAttachments = async (files: File[]) => {
    if (!item || files.length === 0) return;
    setUploadingAtt(true);
    try {
      for (const file of files) {
        await api.uploadAttachment(spaceKey, file, { itemSeq: item.seq });
      }
      const updated = await api.getItem(spaceKey, item.seq);
      setItem(updated);
      onItemChanged(updated);
      onNotify('success', `已上传 ${files.length} 个附件`);
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '上传附件失败');
    } finally {
      setUploadingAtt(false);
    }
  };

  const handleDeleteAttachment = async (att: Attachment) => {
    if (!item) return;
    try {
      await api.deleteAttachment(att.id);
      if (lightboxId === att.id) setLightboxId(null);
      const updated = await api.getItem(spaceKey, item.seq);
      setItem(updated);
      onItemChanged(updated);
      onNotify('success', '附件已删除');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '删除附件失败');
    }
  };

  /** 抽屉内支持直接 Cmd+V 粘贴截图 */
  const handleDrawerPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const pastedFiles: File[] = [];
    for (const clip of Array.from(e.clipboardData.items)) {
      if (clip.kind === 'file') {
        const f = clip.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void handleUploadAttachments(pastedFiles);
    }
  };

  const handleDropFiles = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverAtt(false);
    const list = Array.from(e.dataTransfer.files);
    if (list.length > 0) void handleUploadAttachments(list);
  };

  /** 添加产出链接 */
  const handleAddLink = async (e: FormEvent) => {
    e.preventDefault();
    if (!linkUri.trim()) return;
    const parsed = parseLinkSpec(linkUri.trim());
    const finalUri = linkUri.trim();
    const finalLabel = linkLabel.trim() || parsed?.label || finalUri.slice(0, 60);
    await patchItem({
      add_links: [{ kind: linkKind, uri: finalUri, label: finalLabel }],
    });
    setLinkUri('');
    setLinkLabel('');
    setAddingLink(false);
  };

  /** 绑定或新建 Git Issue */
  const handleGitBindSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!item || !selectedGitId) return;
    if (gitMode === 'bind' && !externalIssueId.trim()) return;
    setGitBusy(true);
    try {
      await api.createExternalLink(spaceKey, item.seq, {
        integration_id: selectedGitId,
        create_remote: gitMode === 'create',
        external_id: gitMode === 'bind' ? externalIssueId.trim() : undefined,
      });
      const refreshed = await api.getItem(spaceKey, item.seq);
      setItem(refreshed);
      onItemChanged(refreshed);
      setGitPanelOpen(false);
      setExternalIssueId('');
      onNotify('success', gitMode === 'create' ? '已推送创建远程 Git Issue' : '已绑定远程 Git Issue');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : 'Git Issue 关联失败');
    } finally {
      setGitBusy(false);
    }
  };

  const handleSyncGitLink = async (linkId: string) => {
    if (!item) return;
    setGitBusy(true);
    try {
      const res = await api.syncExternalLink(spaceKey, item.seq, linkId);
      setItem(res.item);
      onItemChanged(res.item);
      if (eventsOpen) void loadEvents();
      onNotify('success', res.synced ? '双向同步完成' : '内容已是最新，无需同步');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '同步失败');
    } finally {
      setGitBusy(false);
    }
  };

  const handleUnbindGitLink = async (linkId: string) => {
    if (!item) return;
    setGitBusy(true);
    try {
      await api.deleteExternalLink(spaceKey, item.seq, linkId);
      const refreshed = await api.getItem(spaceKey, item.seq);
      setItem(refreshed);
      onItemChanged(refreshed);
      onNotify('success', '已解除 Git Issue 绑定');
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '解绑失败');
    } finally {
      setGitBusy(false);
    }
  };

  /** 一键撤销 */
  const handleUndo = async (eventId?: string) => {
    if (!item) return;
    setUndoBusy(true);
    try {
      const res = await api.undo(
        spaceKey,
        eventId ? { event_id: eventId } : { target_seq: item.seq },
      );
      setItem(res.item);
      setTitleDraft(res.item.title);
      setParentSeqDraft(res.item.parent_seq ? String(res.item.parent_seq) : '');
      setBodyDraft(res.item.snapshot.body);
      setProgressDraft(res.item.snapshot.progress ?? '');
      onItemChanged(res.item);
      if (eventsOpen) void loadEvents();
      onNotify('success', `已撤销 ${formatSeq(item.seq)} 的变更`);
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '撤销失败');
    } finally {
      setUndoBusy(false);
    }
  };

  const attachments = item?.attachments ?? [];
  const externalLinks = item?.external_links ?? [];
  const dateInputVal = item?.due_at ? item.due_at.slice(0, 10) : '';

  return (
    <>
      {/* 移动端轻遮罩 */}
      <div
        className="fixed inset-0 z-30 lg:hidden bg-[var(--bg-overlay)] backdrop-blur-[2px]"
        onMouseDown={onClose}
      />

      <aside
        onPaste={handleDrawerPaste}
        className={cn(
          'fixed top-0 right-0 bottom-0 z-40 w-full sm:w-[490px] lg:w-[520px] flex flex-col animate-drawer-in overflow-hidden',
          'bg-[var(--surface-card)] border-l border-[var(--border-default)] shadow-[var(--shadow-drawer)]',
          'lg:top-2 lg:bottom-2 lg:right-2 lg:rounded-[12px] lg:border',
        )}
      >
        {/* 顶栏（52px，干净克制） */}
        <div className="flex items-center justify-between gap-2 px-5 h-[52px] shrink-0 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-seq text-[12.5px] font-medium text-[var(--text-primary)]">
              {formatSeq(seq)}
            </span>
            {item && (
              <>
                <span className="text-[var(--border-strong)]">·</span>
                <span className="font-seq text-[11.5px] text-[var(--text-muted)]">
                  v{item.version}
                </span>
              </>
            )}
            {saving && <Loader2 size={12.5} className="animate-spin ml-1 text-[var(--text-muted)]" />}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {item && item.status === 'cue' ? (
              <>
                <Button
                  variant="success"
                  size="sm"
                  disabled={saving}
                  onClick={() => void patchItem({ status: 'done' }, `已通过 ${formatSeq(item.seq)}`)}
                >
                  <Check size={12} strokeWidth={2.5} />
                  <span>通过</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={saving}
                  onClick={() => void patchItem({ status: 'todo' }, '已退回 Todo')}
                >
                  <RotateCcw size={11} />
                  <span>退回</span>
                </Button>
              </>
            ) : (
              item &&
              item.status !== 'canceled' && (
                <Button
                  variant="cue"
                  size="sm"
                  onClick={() => {
                    setCueProgress(item.snapshot.progress ?? '');
                    setCueTargetId(item.cue_to_id ?? item.creator_id);
                    setCuePanelOpen((v) => !v);
                  }}
                >
                  <Zap size={11.5} className="fill-current" />
                  <span>Cue</span>
                </Button>
              )
            )}

            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              aria-label="关闭活快照抽屉"
            >
              <X size={15} />
            </Button>
          </div>
        </div>

        {/* 抽屉内容滚动体 */}
        {loading && !item ? (
          <div className="flex-1 flex items-center justify-center text-[12.5px] text-[var(--text-muted)]">
            <Loader2 size={14} className="animate-spin mr-2" />
            正在读取活快照…
          </div>
        ) : !item ? null : (
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            {/* 快捷发起 Cue 折叠面板 */}
            {cuePanelOpen && (
              <form
                onSubmit={handleCueSubmit}
                className="rounded-xl p-3.5 space-y-3 animate-fade-up bg-[var(--cue-bg)] border border-[var(--cue-border)]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-medium flex items-center gap-1.5 text-[var(--cue-color)]">
                    <Zap size={12} className="fill-current" />
                    发起 Cue 呼叫（交棒验收 / 拍板）
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setCuePanelOpen(false)}
                    className="size-5"
                    aria-label="收起 Cue 面板"
                  >
                    <X size={12.5} />
                  </Button>
                </div>
                <Textarea
                  rows={2}
                  required
                  value={cueProgress}
                  onChange={(e) => setCueProgress(e.target.value)}
                  placeholder="写明待验收成果、PR 摘要或需要拍板的问题…"
                  className="resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <CustomSelect
                    value={cueTargetId}
                    options={cueTargetOptions}
                    onChange={setCueTargetId}
                    className="flex-1"
                    ariaLabel="Cue 呼叫对象"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saving || !cueProgress.trim()}
                    className="shrink-0"
                  >
                    确认 Cue
                  </Button>
                </div>
              </form>
            )}

            {/* 1. 标题行内编辑 */}
            <div>
              <input
                type="text"
                value={titleDraft}
                maxLength={200}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = titleDraft.trim();
                  if (trimmed && trimmed !== item.title) {
                    void patchItem({ title: trimmed });
                  } else {
                    setTitleDraft(item.title);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="w-full bg-transparent border-0 outline-none text-[17.5px] font-medium tracking-[-0.02em] leading-snug rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors text-[var(--text-primary)] focus:bg-[var(--bg-subtle)]"
              />
              <div className="flex items-center gap-2 mt-1.5 text-[11.5px] text-[var(--text-muted)]">
                <span>
                  {item.creator?.name ?? '成员'} 创建于 {formatRelativeTime(item.created_at)}
                </span>
                <span>·</span>
                <span>更新于 {formatRelativeTime(item.updated_at)}</span>
              </div>
            </div>

            {/* 2. Linear Issue Detail 级两列轻量键值属性区（全 Radix Select，无框轻量） */}
            <div className="py-3.5 space-y-2 text-[12.5px] border-y border-[var(--border-subtle)]">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5">
                {/* 状态 */}
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-[54px] shrink-0 text-[12px] text-[var(--text-muted)]">
                    状态
                  </span>
                  <div className="flex-1 min-w-0">
                    <CustomSelect
                      variant="ghost"
                      value={item.status}
                      options={statusOptions}
                      onChange={(val) => void patchItem({ status: val })}
                      ariaLabel="任务状态"
                    />
                  </div>
                </div>

                {/* 优先级 */}
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-[54px] shrink-0 text-[12px] text-[var(--text-muted)]">
                    优先级
                  </span>
                  <div className="flex-1 min-w-0">
                    <CustomSelect
                      variant="ghost"
                      value={item.priority}
                      options={priorityOptions}
                      onChange={(val) => void patchItem({ priority: val })}
                      ariaLabel="任务优先级"
                    />
                  </div>
                </div>

                {/* 负责人 */}
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-[54px] shrink-0 text-[12px] text-[var(--text-muted)]">
                    负责人
                  </span>
                  <div className="flex-1 min-w-0">
                    <CustomSelect
                      variant="ghost"
                      value={item.assignee_id ?? ''}
                      options={memberSelectOptions}
                      onChange={(val) => void patchItem({ assignee_id: val || null })}
                      ariaLabel="负责人"
                    />
                  </div>
                </div>

                {/* 截止日期 */}
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-[54px] shrink-0 text-[12px] text-[var(--text-muted)]">
                    截止
                  </span>
                  <div className="flex-1 min-w-0 flex items-center gap-1">
                    <label
                      className={cn(
                        'flex-1 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] transition-colors cursor-pointer hover:bg-[var(--bg-hover)]',
                        dateInputVal ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]',
                      )}
                    >
                      <input
                        type="date"
                        value={dateInputVal}
                        onChange={(e) => {
                          const val = e.target.value;
                          void patchItem({
                            due_at: val ? new Date(`${val}T23:59:59.000Z`).toISOString() : null,
                          });
                        }}
                        className="w-full bg-transparent border-0 outline-none text-[12px] font-seq cursor-pointer text-inherit"
                      />
                    </label>
                    {item.due_at && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        title="清除截止日期"
                        onClick={() => void patchItem({ due_at: null })}
                        className="size-5 shrink-0"
                      >
                        <X size={11} />
                      </Button>
                    )}
                  </div>
                </div>

                {/* Cue 呼叫对象（仅 Cue 状态时显示） */}
                {item.status === 'cue' && (
                  <div className="sm:col-span-2 flex items-center gap-2 min-w-0">
                    <span className="w-[54px] shrink-0 text-[12px] text-[var(--cue-color)]">
                      呼叫
                    </span>
                    <div className="flex-1 min-w-0">
                      <CustomSelect
                        variant="ghost"
                        value={item.cue_to_id ?? item.creator_id}
                        options={cueTargetOptions}
                        onChange={(val) => void patchItem({ cue_to_id: val || null })}
                        ariaLabel="Cue 呼叫对象"
                      />
                    </div>
                  </div>
                )}

                {/* 父任务短号 */}
                <div className="sm:col-span-2 flex items-center gap-2 min-w-0">
                  <span className="w-[54px] shrink-0 text-[12px] text-[var(--text-muted)]">
                    父任务
                  </span>
                  <div className="flex-1 flex items-center gap-2">
                    {item.parent_seq && onSelectSeq && (
                      <button
                        type="button"
                        onClick={() => onSelectSeq(item.parent_seq!)}
                        className="font-seq text-[11.5px] px-1.5 py-0.5 rounded-md hover:underline cursor-pointer bg-[var(--bg-subtle)] text-[var(--doing-color)]"
                      >
                        {formatSeq(item.parent_seq)}
                      </button>
                    )}
                    <input
                      type="text"
                      value={parentSeqDraft}
                      onChange={(e) => setParentSeqDraft(e.target.value.replace(/[^\d]/g, ''))}
                      onBlur={() => {
                        const trimmed = parentSeqDraft.trim();
                        const nextNum = trimmed ? Number.parseInt(trimmed, 10) : null;
                        if (nextNum === item.seq) {
                          setParentSeqDraft(item.parent_seq ? String(item.parent_seq) : '');
                          onNotify('error', '不能将任务自身设为父任务');
                          return;
                        }
                        if (nextNum !== item.parent_seq) {
                          void patchItem({ parent_seq: nextNum && nextNum > 0 ? nextNum : null });
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      placeholder="无（输入短号数字如 12）"
                      className="w-40 bg-transparent border-0 outline-none rounded-md px-2 py-1 text-[12px] font-seq transition-colors text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-subtle)]"
                    />
                  </div>
                </div>
              </div>

              {/* 标签行 */}
              <div className="flex items-start gap-2 pt-1">
                <span className="w-[54px] shrink-0 text-[12px] pt-1 text-[var(--text-muted)]">
                  标签
                </span>
                <div className="flex-1 flex items-center flex-wrap gap-1.5">
                  {item.tags.map((t) => (
                    <Badge key={t} variant="secondary" className="gap-1 py-0.5 px-2 text-[11.5px]">
                      <span>#{t}</span>
                      <button
                        type="button"
                        onClick={() => void patchItem({ tags_remove: [t] })}
                        className="opacity-55 hover:opacity-100 cursor-pointer"
                        aria-label={`移除标签 ${t}`}
                      >
                        <X size={10} />
                      </button>
                    </Badge>
                  ))}

                  {addingTag ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const clean = normalizeTag(tagInput);
                        if (clean) void patchItem({ tags_add: [clean] });
                        setTagInput('');
                        setAddingTag(false);
                      }}
                      className="inline-flex items-center"
                    >
                      <Input
                        inputSize="sm"
                        autoFocus
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onBlur={() => {
                          const clean = normalizeTag(tagInput);
                          if (clean) void patchItem({ tags_add: [clean] });
                          setTagInput('');
                          setAddingTag(false);
                        }}
                        placeholder="输入标签回车"
                        className="w-24 h-6 text-[11.5px]"
                      />
                    </form>
                  ) : (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => setAddingTag(true)}
                      className="h-6 text-[var(--text-muted)]"
                    >
                      <Tag size={10.5} />
                      <span>添加标签</span>
                    </Button>
                  )}
                </div>
              </div>
            </div>

            {/* 3. 最新一句话进展（progress） */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[12px] font-medium text-[var(--text-secondary)]">最新进展</h3>
                {!editingProgress && (
                  <button
                    type="button"
                    onClick={() => {
                      setProgressDraft(item.snapshot.progress ?? '');
                      setEditingProgress(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <Pencil size={11} />
                    <span>编辑</span>
                  </button>
                )}
              </div>

              {editingProgress ? (
                <div className="space-y-2">
                  <Textarea
                    rows={2}
                    autoFocus
                    value={progressDraft}
                    onChange={(e) => setProgressDraft(e.target.value)}
                    placeholder="用一句话记录当前最新进度、PR 状态或待确认事项…"
                    className="resize-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setEditingProgress(false)}>
                      取消
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        void patchItem({ progress: progressDraft.trim() || null });
                        setEditingProgress(false);
                      }}
                    >
                      保存
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => {
                    setProgressDraft(item.snapshot.progress ?? '');
                    setEditingProgress(true);
                  }}
                  className={cn(
                    'relative rounded-xl px-3.5 py-2.5 text-[12.5px] leading-relaxed cursor-text transition-colors overflow-hidden border',
                    item.status === 'cue'
                      ? 'bg-[var(--cue-bg)] border-[var(--cue-border)]'
                      : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)]',
                    item.snapshot.progress
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)]',
                  )}
                >
                  {item.status === 'cue' && (
                    <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[var(--cue-dot)]" />
                  )}
                  <span className={item.status === 'cue' ? 'pl-1 block' : 'block'}>
                    {item.snapshot.progress || '点击记录一句话最新进展…'}
                  </span>
                </div>
              )}
            </section>

            {/* 4. 目标与说明（body - Markdown） */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[12px] font-medium text-[var(--text-secondary)]">目标与说明</h3>
                {!editingBody && (
                  <button
                    type="button"
                    onClick={() => {
                      setBodyDraft(item.snapshot.body);
                      setEditingBody(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <Pencil size={11} />
                    <span>编辑</span>
                  </button>
                )}
              </div>

              {editingBody ? (
                <div className="space-y-2">
                  <Textarea
                    rows={7}
                    autoFocus
                    value={bodyDraft}
                    onChange={(e) => setBodyDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        void patchItem({ body: bodyDraft });
                        setEditingBody(false);
                      }
                    }}
                    placeholder="支持简洁 Markdown：标题、列表、代码块、链接…"
                    className="font-seq resize-y"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--text-muted)]">⌘+Enter 快捷保存</span>
                    <div className="flex items-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setEditingBody(false)}>
                        取消
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          void patchItem({ body: bodyDraft });
                          setEditingBody(false);
                        }}
                      >
                        保存说明
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  onDoubleClick={() => {
                    setBodyDraft(item.snapshot.body);
                    setEditingBody(true);
                  }}
                  className="rounded-xl px-4 py-3 bg-[var(--surface-workspace)] border border-[var(--border-subtle)]"
                >
                  <MarkdownView
                    content={item.snapshot.body}
                    emptyText="暂无详细说明（点击右上角或双击编辑）"
                  />
                </div>
              )}
            </section>

            {/* 5. 要点与约束（notes[]） */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[12px] font-medium text-[var(--text-secondary)]">
                  要点与约束
                  {item.snapshot.notes.length > 0 && (
                    <span className="font-seq ml-1.5 text-[var(--text-muted)]">
                      {item.snapshot.notes.length}
                    </span>
                  )}
                </h3>
              </div>

              <div className="space-y-1.5">
                {item.snapshot.notes.map((note, idx) => (
                  <div
                    key={`${idx}-${note}`}
                    className="group flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-[12.5px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="mt-[7px] size-1 rounded-full shrink-0 bg-[var(--text-muted)]" />
                      <span className="leading-relaxed text-[var(--text-primary)]">{note}</span>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title="删除此要点"
                      onClick={() => void patchItem({ remove_notes: [note] })}
                      className="size-5 opacity-0 group-hover:opacity-100 shrink-0"
                    >
                      <X size={11.5} />
                    </Button>
                  </div>
                ))}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = noteInput.trim();
                    if (!trimmed) return;
                    void patchItem({ add_notes: [trimmed] });
                    setNoteInput('');
                  }}
                  className="flex items-center gap-2 pt-0.5"
                >
                  <Input
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="+ 添加一条约束、避坑点或验收标准（回车保存）"
                    className="flex-1 text-[12px]"
                  />
                  {noteInput.trim() && (
                    <Button type="submit" size="sm">
                      添加
                    </Button>
                  )}
                </form>
              </div>
            </section>

            {/* 6. 产出链接（links[]） */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[12px] font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Link2 size={12} />
                  <span>产出链接</span>
                  {item.snapshot.links.length > 0 && (
                    <span className="font-seq text-[var(--text-muted)]">
                      {item.snapshot.links.length}
                    </span>
                  )}
                </h3>
                <button
                  type="button"
                  onClick={() => setAddingLink((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11.5px] cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <Plus size={12} />
                  <span>添加</span>
                </button>
              </div>

              {addingLink && (
                <form
                  onSubmit={handleAddLink}
                  className="mb-2.5 rounded-xl p-3 space-y-2 animate-fade-up bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                >
                  <div className="flex items-center gap-2">
                    <CustomSelect
                      value={linkKind}
                      options={linkKindOptions}
                      onChange={setLinkKind}
                      menuWidthClass="min-w-[110px]"
                      className="w-[96px] shrink-0"
                      ariaLabel="链接类型"
                    />
                    <Input
                      required
                      value={linkUri}
                      onChange={(e) => setLinkUri(e.target.value)}
                      placeholder="URL、PR 链接、Commit 或文件路径"
                      className="flex-1 font-seq text-[12px]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Input
                      value={linkLabel}
                      onChange={(e) => setLinkLabel(e.target.value)}
                      placeholder="展示标题（可选，留空自动推断）"
                      className="flex-1 text-[12px]"
                    />
                    <Button type="submit" size="sm">
                      保存
                    </Button>
                  </div>
                </form>
              )}

              {item.snapshot.links.length === 0 ? (
                <div className="text-[12px] text-[var(--text-muted)]">
                  暂无关联 PR、Commit、文件或外链。
                </div>
              ) : (
                <div className="space-y-1.5">
                  {item.snapshot.links.map((lk) => {
                    const isHttp = /^https?:\/\//i.test(lk.uri);
                    return (
                      <div
                        key={`${lk.kind}-${lk.uri}`}
                        className="group flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <LinkKindIcon kind={lk.kind} />
                          <Badge variant="outline" className="text-[10px] font-seq uppercase">
                            {LINK_KIND_LABEL[lk.kind]}
                          </Badge>
                          {isHttp ? (
                            <a
                              href={lk.uri}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="truncate font-medium hover:underline inline-flex items-center gap-1 text-[var(--doing-color)]"
                            >
                              <span className="truncate">{lk.label}</span>
                              <ExternalLink size={11} className="shrink-0" />
                            </a>
                          ) : (
                            <span className="truncate font-seq text-[var(--text-primary)]">
                              {lk.label}
                            </span>
                          )}
                        </div>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          title="移除链接"
                          onClick={() => void patchItem({ remove_link_uris: [lk.uri] })}
                          className="size-5 opacity-0 group-hover:opacity-100 shrink-0"
                        >
                          <Trash2 size={11.5} />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 7. 附件画廊 */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[12px] font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Paperclip size={12} />
                  <span>附件</span>
                  {attachments.length > 0 && (
                    <span className="font-seq text-[var(--text-muted)]">{attachments.length}</span>
                  )}
                </h3>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      if (files.length > 0) void handleUploadAttachments(files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingAtt}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 text-[11.5px] cursor-pointer disabled:opacity-50 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                  >
                    <Upload size={11} />
                    <span>{uploadingAtt ? '上传中…' : '上传 / 贴图'}</span>
                  </button>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverAtt(true);
                }}
                onDragLeave={() => setDragOverAtt(false)}
                onDrop={handleDropFiles}
                className={cn(
                  'rounded-xl p-2.5 transition-colors border',
                  dragOverAtt
                    ? 'bg-[var(--doing-bg)] border-dashed border-[var(--doing-color)]'
                    : 'bg-[var(--surface-workspace)] border-[var(--border-subtle)]',
                )}
              >
                {attachments.length === 0 ? (
                  <div className="py-4 text-center text-[12px] text-[var(--text-muted)]">
                    拖拽文件到此处，或聚焦抽屉按 <span className="font-seq">Cmd+V</span> 粘贴截图
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {attachments.map((att) => {
                      const isImg = isImageMime(att.mime_type);
                      const isVid = isVideoMime(att.mime_type);
                      return (
                        <div
                          key={att.id}
                          className="linear-card group relative rounded-lg overflow-hidden cursor-pointer"
                          onClick={() => setLightboxId(att.id)}
                        >
                          <div className="aspect-[4/3] w-full flex items-center justify-center overflow-hidden bg-black/5">
                            {isImg ? (
                              <img
                                src={att.url}
                                alt={att.caption ?? att.filename}
                                className="w-full h-full object-cover transition-transform group-hover:scale-[1.03]"
                              />
                            ) : isVid ? (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-white gap-1">
                                <span className="size-8 rounded-full bg-white/20 flex items-center justify-center">
                                  <Play size={14} className="fill-current ml-0.5" />
                                </span>
                                <span className="text-[10px] text-white/75">播放视频</span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center gap-1 text-center px-2">
                                <FileIcon size={18} className="text-[var(--text-muted)]" />
                                <span className="text-[10px] font-seq text-[var(--text-muted)]">
                                  {formatBytes(att.size_bytes)}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="px-2 py-1.5">
                            <div className="text-[11px] font-medium truncate text-[var(--text-primary)]">
                              {att.filename}
                            </div>
                            {att.caption && (
                              <div
                                title={att.caption}
                                className="text-[10px] truncate mt-0.5 text-[var(--text-muted)]"
                              >
                                {att.caption}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            title="删除附件"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteAttachment(att);
                            }}
                            className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 rounded-md p-1 bg-black/65 text-white transition-opacity cursor-pointer"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* 8. Git Issue 双向同步 */}
            <section className="rounded-xl p-3.5 bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[12px] font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <GitBranch size={12} />
                  <span>Git Issue 双向同步</span>
                </h3>
                {gitIntegrations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setGitPanelOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11.5px] cursor-pointer text-[var(--doing-color)] hover:underline"
                  >
                    <Plus size={11} />
                    <span>推送 / 绑定</span>
                  </button>
                )}
              </div>

              {gitPanelOpen && gitIntegrations.length > 0 && (
                <form
                  onSubmit={handleGitBindSubmit}
                  className="mb-3 rounded-xl p-3 space-y-2.5 animate-fade-up bg-[var(--surface-card)] border border-[var(--border-default)]"
                >
                  <CustomSelect
                    value={selectedGitId}
                    options={gitIntegrationOptions}
                    onChange={setSelectedGitId}
                    ariaLabel="选择 Git 仓库"
                  />

                  <Tabs
                    value={gitMode}
                    onValueChange={(v) => {
                      if (v === 'create' || v === 'bind') setGitMode(v);
                    }}
                  >
                    <TabsList variant="segmented" className="grid grid-cols-2 w-full">
                      <TabsTrigger value="create" className="text-[11.5px]">
                        推送新建 Issue
                      </TabsTrigger>
                      <TabsTrigger value="bind" className="text-[11.5px]">
                        绑定已有编号
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {gitMode === 'bind' && (
                    <Input
                      required
                      value={externalIssueId}
                      onChange={(e) => setExternalIssueId(e.target.value)}
                      placeholder="输入 Issue 编号，如 128"
                      className="font-seq text-[12px]"
                    />
                  )}

                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setGitPanelOpen(false)}>
                      取消
                    </Button>
                    <Button type="submit" size="sm" disabled={gitBusy}>
                      {gitBusy ? '处理中…' : gitMode === 'create' ? '推送新建' : '确认绑定'}
                    </Button>
                  </div>
                </form>
              )}

              {externalLinks.length === 0 ? (
                <div className="text-[12px] text-[var(--text-muted)]">
                  {gitIntegrations.length > 0
                    ? '尚未关联 Git Issue，点击右上角即可一键推送或绑定。'
                    : '空间尚未绑定 Git 仓库，可在「空间设置 → Git 同步」中配置。'}
                </div>
              ) : (
                <div className="space-y-2">
                  {externalLinks.map((ext) => (
                    <div
                      key={ext.id}
                      className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12px] bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                    >
                      <div className="min-w-0">
                        <a
                          href={ext.external_url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="font-medium inline-flex items-center gap-1.5 hover:underline text-[var(--text-primary)]"
                        >
                          <span className="uppercase text-[10px] font-seq text-[var(--text-muted)]">
                            {ext.provider}
                          </span>
                          <span className="font-seq truncate">
                            {ext.repo}#{ext.external_id}
                          </span>
                          <ExternalLink size={11} />
                        </a>
                        <div className="text-[10.5px] mt-0.5 text-[var(--text-muted)]">
                          上次同步：{formatRelativeTime(ext.last_synced_at)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={gitBusy}
                          title="手动触发双向同步"
                          onClick={() => void handleSyncGitLink(ext.id)}
                        >
                          <RefreshCw size={10.5} className={gitBusy ? 'animate-spin' : ''} />
                          <span>同步</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          disabled={gitBusy}
                          title="解除绑定"
                          onClick={() => void handleUnbindGitLink(ext.id)}
                        >
                          <Trash2 size={11.5} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 9. 默认折叠的审计流水与一键撤销 */}
            <section className="rounded-xl overflow-hidden border border-[var(--border-subtle)] bg-[var(--surface-workspace)]">
              <button
                type="button"
                onClick={() => setEventsOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 text-[12px] cursor-pointer transition-colors bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {eventsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <History size={12.5} />
                  <span>审计流水与撤销</span>
                </span>
                <span className="font-seq text-[11px] text-[var(--text-muted)]">
                  v{item.version}
                </span>
              </button>

              {eventsOpen && (
                <div className="p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                    <div className="text-[11.5px] text-[var(--text-secondary)]">
                      原子回滚最近一次快照变更
                    </div>
                    <Button
                      size="xs"
                      disabled={undoBusy || item.version <= 1}
                      onClick={() => void handleUndo()}
                      className="shrink-0"
                    >
                      <Undo2 size={11.5} />
                      <span>{undoBusy ? '撤销中…' : '一键撤销'}</span>
                    </Button>
                  </div>

                  {eventsLoading ? (
                    <div className="py-4 text-center text-[12px] text-[var(--text-muted)]">
                      正在加载事件时间轴…
                    </div>
                  ) : events.length === 0 ? (
                    <div className="py-4 text-center text-[12px] text-[var(--text-muted)]">
                      暂无审计记录
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {events.map((ev) => {
                        const diffEntries = Object.entries(ev.diff);
                        return (
                          <div
                            key={ev.id}
                            className="rounded-lg p-3 text-[12px] space-y-1.5 bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                <ActorBadge
                                  actor={ev.actor ?? actorMap.get(ev.actor_id)}
                                  actorMap={actorMap}
                                  size="xs"
                                />
                                <span className="font-medium text-[var(--text-primary)]">
                                  {EVENT_TYPE_LABEL[ev.type]}
                                </span>
                                <Badge variant="subtle" className="text-[10px]">
                                  {EVENT_SOURCE_LABEL[ev.source]}
                                </Badge>
                                <span className="font-seq text-[10.5px] text-[var(--text-muted)]">
                                  v{ev.item_version}
                                </span>
                              </div>
                              <span
                                title={formatDateTime(ev.created_at)}
                                className="text-[11px] shrink-0 text-[var(--text-muted)]"
                              >
                                {formatRelativeTime(ev.created_at)}
                              </span>
                            </div>

                            {ev.raw_input && (
                              <div className="text-[11.5px] px-2.5 py-1 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                                “{ev.raw_input}”
                              </div>
                            )}

                            {diffEntries.length > 0 && (
                              <div className="space-y-1 pt-0.5">
                                {diffEntries.map(([field, change]) => (
                                  <div
                                    key={field}
                                    className="text-[11px] flex items-baseline gap-1.5 flex-wrap"
                                  >
                                    <span className="text-[var(--text-secondary)]">
                                      {DIFF_FIELD_LABEL[field] ?? field}:
                                    </span>
                                    <span className="line-through opacity-55 text-[var(--text-muted)]">
                                      {formatDiffValue(change.from)}
                                    </span>
                                    <span className="text-[var(--text-muted)]">→</span>
                                    <span className="text-[var(--text-primary)]">
                                      {formatDiffValue(change.to)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {ev.prev_state && (
                              <div className="pt-0.5 flex justify-end">
                                <button
                                  type="button"
                                  disabled={undoBusy}
                                  onClick={() => void handleUndo(ev.id)}
                                  className="inline-flex items-center gap-1 text-[11px] hover:underline cursor-pointer disabled:opacity-45 text-[var(--doing-color)]"
                                >
                                  <Undo2 size={10.5} />
                                  <span>回滚此步</span>
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </aside>

      {/* 全屏附件灯箱 */}
      <Lightbox
        attachments={attachments}
        activeId={lightboxId}
        onSelect={setLightboxId}
        onDelete={handleDeleteAttachment}
      />
    </>
  );
}
