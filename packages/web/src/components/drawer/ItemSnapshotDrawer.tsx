import {
  useCallback,
  useEffect,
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
  Calendar,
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
  X,
  Zap,
} from 'lucide-react';
import { api, ApiClientError } from '../../lib/api.ts';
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
} from '../../lib/format.ts';
import { ActorBadge } from '../ui/ActorBadge.tsx';
import { Lightbox } from '../ui/Lightbox.tsx';
import { MarkdownView } from '../ui/MarkdownView.tsx';
import { StatusBadge } from '../ui/StatusBadge.tsx';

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
  if (kind === 'pr') return <GitPullRequest size={13} style={{ color: 'var(--done-color)' }} />;
  if (kind === 'commit') return <GitCommitHorizontal size={13} style={{ color: 'var(--doing-color)' }} />;
  if (kind === 'file') return <FileCode2 size={13} style={{ color: 'var(--cue-color)' }} />;
  return <Globe size={13} style={{ color: 'var(--text-muted)' }} />;
}

/**
 * 右侧滑出“活快照抽屉（Living Snapshot Drawer）”
 * - 绝不做评论水楼，只呈现并编辑干净的活快照（body / notes / progress / links / attachments / Git Issue）
 * - 底部审计流水（Event）默认折叠，提供醒目的一键撤销（Undo）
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

  // 使用 ref 持有易变回调与编辑态，防止父组件重渲染或后台 SSE 静默刷新打断用户正在输入的草稿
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

  // 仅在切换具体任务（spaceKey / seq 变更）时重置抽屉内编辑态并拉取快照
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

  // 外部 SSE 刷新或同任务更新（refreshToken > 0）时仅静默刷新快照，不打断用户当前编辑态
  const prevRefreshTokenRef = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken === prevRefreshTokenRef.current) return;
    prevRefreshTokenRef.current = refreshToken;
    if (seq === null) return;
    void loadItem(true);
  }, [refreshToken, seq, loadItem]);

  // 展开审计流水时加载
  useEffect(() => {
    if (eventsOpen && seq !== null) {
      void loadEvents();
    }
  }, [eventsOpen, seq, refreshToken, loadEvents]);

  // 获取当前空间 Git 集成配置，仅在抽屉打开或切换空间时拉取一次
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

  // Esc 关闭抽屉（若灯箱打开则交给灯箱处理）
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lightboxId) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, lightboxId]);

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

  /** 一键撤销（不传 eventId 则撤销该任务最近一次可撤销变更） */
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
      {/* 移动端轻遮罩（桌面端允许点击列表切换） */}
      <div
        className="fixed inset-0 z-30 lg:hidden"
        style={{ backgroundColor: 'var(--bg-overlay)' }}
        onMouseDown={onClose}
      />

      <aside
        onPaste={handleDrawerPaste}
        className="fixed top-0 right-0 bottom-0 z-40 w-full sm:w-[500px] lg:w-[540px] flex flex-col animate-drawer-in"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderLeft: '1px solid var(--border-default)',
          boxShadow: 'var(--shadow-drawer)',
        }}
      >
        {/* 抽屉顶栏 */}
        <div
          className="flex items-center justify-between gap-2 px-5 h-13 shrink-0"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-seq text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              {formatSeq(seq)}
            </span>
            {item && (
              <>
                <span
                  className="font-seq text-[11px] px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  v{item.version}
                </span>
                <StatusBadge status={item.status} compact />
              </>
            )}
            {saving && (
              <Loader2 size={13} className="animate-spin" style={{ color: 'var(--text-muted)' }} />
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {item && item.status === 'cue' ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void patchItem({ status: 'done' }, `已通过 ${formatSeq(item.seq)}`)}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--done-bg)',
                    color: 'var(--done-color)',
                    border: '1px solid var(--done-border)',
                  }}
                >
                  <Check size={12} strokeWidth={2.5} />
                  <span>通过 Done</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void patchItem({ status: 'todo' }, '已退回 Todo')}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <RotateCcw size={11} />
                  <span>退回</span>
                </button>
              </>
            ) : (
              item &&
              item.status !== 'canceled' && (
                <button
                  type="button"
                  onClick={() => {
                    setCueProgress(item.snapshot.progress ?? '');
                    setCueTargetId(item.cue_to_id ?? item.creator_id);
                    setCuePanelOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--cue-bg)',
                    color: 'var(--cue-color)',
                    border: '1px solid var(--cue-border)',
                  }}
                >
                  <Zap size={12} className="fill-current" />
                  <span>Cue 呼叫</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭活快照抽屉"
              className="rounded-md p-1.5 transition-colors cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = 'var(--text-muted)';
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* 抽屉内容滚动体 */}
        {loading && !item ? (
          <div className="flex-1 flex items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            <Loader2 size={15} className="animate-spin mr-2" />
            正在读取活快照…
          </div>
        ) : !item ? null : (
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
            {/* 快捷发起 Cue 折叠面板 */}
            {cuePanelOpen && (
              <form
                onSubmit={handleCueSubmit}
                className="rounded-xl p-3.5 space-y-3 animate-fade-up"
                style={{
                  backgroundColor: 'var(--cue-bg)',
                  border: '1px solid var(--cue-border)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--cue-color)' }}>
                    <Zap size={12} className="fill-current" />
                    发起 Cue 呼叫（交棒验收 / 拍板）
                  </span>
                  <button
                    type="button"
                    onClick={() => setCuePanelOpen(false)}
                    className="cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X size={13} />
                  </button>
                </div>
                <textarea
                  rows={2}
                  required
                  value={cueProgress}
                  onChange={(e) => setCueProgress(e.target.value)}
                  placeholder="写明待验收成果、PR 摘要或需要拍板的问题…"
                  className="cuedo-input w-full px-3 py-2 text-xs resize-none"
                />
                <div className="flex items-center justify-between gap-2">
                  <select
                    value={cueTargetId}
                    onChange={(e) => setCueTargetId(e.target.value)}
                    className="cuedo-input px-2.5 py-1.5 text-xs flex-1"
                  >
                    <option value="">默认呼叫创建人</option>
                    {members.map((m) => (
                      <option key={m.actor_id} value={m.actor_id}>
                        呼叫 {m.actor.name} (@{m.actor.handle})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={saving || !cueProgress.trim()}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-bg)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    确认 Cue
                  </button>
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
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
                className="w-full bg-transparent border-0 outline-none text-[17px] font-semibold leading-snug rounded px-1 -mx-1 transition-colors focus:ring-1"
                style={{ color: 'var(--text-primary)' }}
              />
              <div className="flex items-center gap-3 mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span>
                  由 {item.creator?.name ?? '成员'} 创建于 {formatRelativeTime(item.created_at)}
                </span>
                <span>·</span>
                <span>更新于 {formatRelativeTime(item.updated_at)}</span>
              </div>
            </div>

            {/* 2. 紧凑元数据网格 */}
            <div
              className="rounded-xl p-3.5 grid grid-cols-2 gap-x-4 gap-y-3 text-xs"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {/* 状态 */}
              <div>
                <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  状态
                </div>
                <select
                  value={item.status}
                  onChange={(e) => void patchItem({ status: e.target.value as ItemStatus })}
                  className="cuedo-input w-full px-2 py-1 text-xs cursor-pointer"
                >
                  {ITEM_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 优先级 */}
              <div>
                <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  优先级
                </div>
                <select
                  value={item.priority}
                  onChange={(e) => void patchItem({ priority: e.target.value as ItemPriority })}
                  className="cuedo-input w-full px-2 py-1 text-xs cursor-pointer"
                >
                  {ITEM_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 负责人 */}
              <div>
                <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                  负责人（执行人）
                </div>
                <select
                  value={item.assignee_id ?? ''}
                  onChange={(e) =>
                    void patchItem({ assignee_id: e.target.value ? e.target.value : null })
                  }
                  className="cuedo-input w-full px-2 py-1 text-xs cursor-pointer"
                >
                  <option value="">未指派</option>
                  {members.map((m) => (
                    <option key={m.actor_id} value={m.actor_id}>
                      {m.actor.kind === 'agent' ? '🤖 ' : ''}
                      {m.actor.name} (@{m.actor.handle})
                    </option>
                  ))}
                </select>
              </div>

              {/* 截止日期 */}
              <div>
                <div className="text-[11px] mb-1 flex items-center justify-between" style={{ color: 'var(--text-muted)' }}>
                  <span className="inline-flex items-center gap-1">
                    <Calendar size={10} />
                    截止日期
                  </span>
                  {item.due_at && (
                    <button
                      type="button"
                      onClick={() => void patchItem({ due_at: null })}
                      className="text-[10px] hover:underline cursor-pointer"
                    >
                      清除
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={dateInputVal}
                  onChange={(e) => {
                    const val = e.target.value;
                    void patchItem({
                      due_at: val ? new Date(`${val}T23:59:59.000Z`).toISOString() : null,
                    });
                  }}
                  className="cuedo-input w-full px-2 py-1 text-xs"
                />
              </div>

              {/* Cue 呼叫对象（仅 Cue 状态时显示编辑） */}
              {item.status === 'cue' && (
                <div className="col-span-2">
                  <div className="text-[11px] mb-1" style={{ color: 'var(--cue-color)' }}>
                    Cue 呼叫对象（等待谁验收/拍板）
                  </div>
                  <select
                    value={item.cue_to_id ?? item.creator_id}
                    onChange={(e) =>
                      void patchItem({ cue_to_id: e.target.value ? e.target.value : null })
                    }
                    className="cuedo-input w-full px-2 py-1 text-xs cursor-pointer"
                  >
                    {members.map((m) => (
                      <option key={m.actor_id} value={m.actor_id}>
                        {m.actor.name} (@{m.actor.handle})
                      </option>
                    ))}
                  </select>
                </div>
              )}

      {/* 父任务关联（弱父子短号） */}
              <div className="col-span-2 flex items-center justify-between gap-2 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <span className="text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                  父任务短号
                </span>
                <div className="flex items-center gap-1.5">
                  {item.parent_seq && onSelectSeq && (
                    <button
                      type="button"
                      onClick={() => onSelectSeq(item.parent_seq!)}
                      className="font-seq text-[11px] px-1.5 py-0.5 rounded hover:underline cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--doing-color)',
                      }}
                    >
                      跳转 {formatSeq(item.parent_seq)}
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
                    placeholder="留空或填数字如 12"
                    className="cuedo-input w-28 px-2 py-0.5 text-[11px] font-seq text-right"
                  />
                </div>
              </div>

              {/* 标签行 */}
              <div className="col-span-2 pt-1" style={{ borderTop: '1px solid var(--border-subtle)' }}>
                <div className="flex items-center flex-wrap gap-1.5">
                  <Tag size={11} style={{ color: 'var(--text-muted)' }} className="shrink-0" />
                  {item.tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px]"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>#{t}</span>
                      <button
                        type="button"
                        onClick={() => void patchItem({ tags_remove: [t] })}
                        className="opacity-60 hover:opacity-100 cursor-pointer"
                        aria-label={`移除标签 ${t}`}
                      >
                        <X size={10} />
                      </button>
                    </span>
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
                      <input
                        type="text"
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
                        className="cuedo-input w-24 px-1.5 py-0.5 text-[11px]"
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setAddingTag(true)}
                      className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Plus size={11} />
                      <span>标签</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 3. 最新一句话进展（progress） */}
            <section>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  最新一句话进展
                </h3>
                {!editingProgress && (
                  <button
                    type="button"
                    onClick={() => {
                      setProgressDraft(item.snapshot.progress ?? '');
                      setEditingProgress(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil size={11} />
                    <span>编辑</span>
                  </button>
                )}
              </div>

              {editingProgress ? (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    autoFocus
                    value={progressDraft}
                    onChange={(e) => setProgressDraft(e.target.value)}
                    placeholder="用一句话记录当前最新进度、PR 状态或待确认事项…"
                    className="cuedo-input w-full px-3 py-2 text-xs resize-none"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingProgress(false)}
                      className="rounded-md px-2.5 py-1 text-xs cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void patchItem({ progress: progressDraft.trim() || null });
                        setEditingProgress(false);
                      }}
                      className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
                    >
                      保存
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => {
                    setProgressDraft(item.snapshot.progress ?? '');
                    setEditingProgress(true);
                  }}
                  className="rounded-xl px-3.5 py-2.5 text-xs leading-relaxed cursor-text transition-colors"
                  style={{
                    backgroundColor: item.status === 'cue' ? 'var(--cue-bg)' : 'var(--bg-subtle)',
                    border: `1px solid ${item.status === 'cue' ? 'var(--cue-border)' : 'var(--border-subtle)'}`,
                    color: item.snapshot.progress ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {item.snapshot.progress || '点击记录一句话最新进展…'}
                </div>
              )}
            </section>

            {/* 4. 目标与说明（body - Markdown 预览与一键切换编辑） */}
            <section>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  目标与说明
                </h3>
                {!editingBody && (
                  <button
                    type="button"
                    onClick={() => {
                      setBodyDraft(item.snapshot.body);
                      setEditingBody(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil size={11} />
                    <span>编辑 Markdown</span>
                  </button>
                )}
              </div>

              {editingBody ? (
                <div className="space-y-2">
                  <textarea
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
                    className="cuedo-input w-full px-3 py-2.5 text-xs font-seq leading-relaxed resize-y"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      ⌘+Enter 快捷保存
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingBody(false)}
                        className="rounded-md px-2.5 py-1 text-xs cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void patchItem({ body: bodyDraft });
                          setEditingBody(false);
                        }}
                        className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer"
                        style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
                      >
                        保存说明
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  onDoubleClick={() => {
                    setBodyDraft(item.snapshot.body);
                    setEditingBody(true);
                  }}
                  className="rounded-xl px-4 py-3"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <MarkdownView content={item.snapshot.body} emptyText="暂无详细说明（点击右上角或双击编辑）" />
                </div>
              )}
            </section>

            {/* 5. 要点 / 约束（notes[]） */}
            <section>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  要点与约束 ({item.snapshot.notes.length})
                </h3>
              </div>

              <div className="space-y-1.5">
                {item.snapshot.notes.map((note, idx) => (
                  <div
                    key={`${idx}-${note}`}
                    className="group flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <span
                        className="mt-1 w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--border-strong)' }}
                      />
                      <span className="leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {note}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="删除此要点"
                      onClick={() => void patchItem({ remove_notes: [note] })}
                      className="opacity-0 group-hover:opacity-100 rounded p-0.5 transition-opacity cursor-pointer shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X size={12} />
                    </button>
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
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="+ 添加一条约束、避坑点或验收标准（回车保存）"
                    className="cuedo-input flex-1 px-3 py-1.5 text-xs"
                  />
                  {noteInput.trim() && (
                    <button
                      type="submit"
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
                    >
                      添加
                    </button>
                  )}
                </form>
              </div>
            </section>

            {/* 6. 产出链接（links[]） */}
            <section>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                  <Link2 size={12} />
                  产出链接 ({item.snapshot.links.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setAddingLink((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Plus size={12} />
                  <span>添加链接</span>
                </button>
              </div>

              {addingLink && (
                <form
                  onSubmit={handleAddLink}
                  className="mb-2.5 rounded-xl p-3 space-y-2"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <div className="flex items-center gap-2">
                    <select
                      value={linkKind}
                      onChange={(e) => setLinkKind(e.target.value as ItemLinkKind)}
                      className="cuedo-input px-2 py-1.5 text-xs"
                    >
                      {ITEM_LINK_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {LINK_KIND_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={linkUri}
                      onChange={(e) => setLinkUri(e.target.value)}
                      placeholder="URL、PR 链接、Commit 或文件路径"
                      className="cuedo-input flex-1 px-2.5 py-1.5 text-xs font-seq"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={linkLabel}
                      onChange={(e) => setLinkLabel(e.target.value)}
                      placeholder="展示标题（可选，留空自动推断）"
                      className="cuedo-input flex-1 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
                    >
                      保存
                    </button>
                  </div>
                </form>
              )}

              {item.snapshot.links.length === 0 ? (
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  暂无关联 PR、Commit、文件或外链。
                </div>
              ) : (
                <div className="space-y-1.5">
                  {item.snapshot.links.map((lk) => {
                    const isHttp = /^https?:\/\//i.test(lk.uri);
                    return (
                      <div
                        key={`${lk.kind}-${lk.uri}`}
                        className="group flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <LinkKindIcon kind={lk.kind} />
                          <span
                            className="text-[10px] font-seq uppercase px-1.5 py-0.5 rounded shrink-0"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-muted)',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            {LINK_KIND_LABEL[lk.kind]}
                          </span>
                          {isHttp ? (
                            <a
                              href={lk.uri}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="truncate font-medium hover:underline inline-flex items-center gap-1"
                              style={{ color: 'var(--doing-color)' }}
                            >
                              <span className="truncate">{lk.label}</span>
                              <ExternalLink size={11} className="shrink-0" />
                            </a>
                          ) : (
                            <span className="truncate font-seq" style={{ color: 'var(--text-primary)' }}>
                              {lk.label}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          title="移除链接"
                          onClick={() => void patchItem({ remove_link_uris: [lk.uri] })}
                          className="opacity-0 group-hover:opacity-100 rounded p-0.5 cursor-pointer shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 7. 附件画廊（支持拖拽上传、点击上传、Cmd+V 贴图、灯箱放大与视频流式播放） */}
            <section>
              <div className="flex items-center justify-between mb-1.5">
                <h3 className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                  <Paperclip size={12} />
                  附件画廊 ({attachments.length})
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
                    className="inline-flex items-center gap-1 text-[11px] cursor-pointer disabled:opacity-50"
                    style={{ color: 'var(--text-muted)' }}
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
                className="rounded-xl p-2.5 transition-colors"
                style={{
                  backgroundColor: dragOverAtt ? 'var(--doing-bg)' : 'var(--bg-canvas)',
                  border: `1px dashed ${dragOverAtt ? 'var(--doing-color)' : 'var(--border-default)'}`,
                }}
              >
                {attachments.length === 0 ? (
                  <div className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    拖拽文件到此处，或聚焦抽屉按 <span className="font-seq">Cmd+V</span> 直接粘贴截图
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {attachments.map((att) => {
                      const isImg = isImageMime(att.mime_type);
                      const isVid = isVideoMime(att.mime_type);
                      return (
                        <div
                          key={att.id}
                          className="group relative rounded-lg overflow-hidden cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            border: '1px solid var(--border-default)',
                          }}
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
                                <span className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center">
                                  <Play size={14} className="fill-current ml-0.5" />
                                </span>
                                <span className="text-[10px] text-white/75">点击播放视频</span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-center gap-1 text-center px-2">
                                <FileIcon size={20} style={{ color: 'var(--text-muted)' }} />
                                <span className="text-[10px] font-seq" style={{ color: 'var(--text-muted)' }}>
                                  {formatBytes(att.size_bytes)}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="px-2 py-1.5">
                            <div
                              className="text-[11px] font-medium truncate"
                              style={{ color: 'var(--text-primary)' }}
                            >
                              {att.filename}
                            </div>
                            {att.caption && (
                              <div
                                title={att.caption}
                                className="text-[10px] truncate mt-0.5"
                                style={{ color: 'var(--text-muted)' }}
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

            {/* 8. Git Issue 绑定卡片 */}
            <section
              className="rounded-xl p-3.5"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                  <GitBranch size={12} />
                  Git Issue 双向同步
                </h3>
                {gitIntegrations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setGitPanelOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] cursor-pointer"
                    style={{ color: 'var(--doing-color)' }}
                  >
                    <Plus size={11} />
                    <span>推送 / 绑定</span>
                  </button>
                )}
              </div>

              {gitPanelOpen && gitIntegrations.length > 0 && (
                <form
                  onSubmit={handleGitBindSubmit}
                  className="mb-3 rounded-lg p-3 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                  }}
                >
                  <select
                    value={selectedGitId}
                    onChange={(e) => setSelectedGitId(e.target.value)}
                    className="cuedo-input w-full px-2.5 py-1.5 text-xs"
                  >
                    {gitIntegrations.map((g) => (
                      <option key={g.id} value={g.id}>
                        [{g.provider}] {g.repo}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-2 text-xs">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={gitMode === 'create'}
                        onChange={() => setGitMode('create')}
                      />
                      <span>一键推送新建远程 Issue</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={gitMode === 'bind'}
                        onChange={() => setGitMode('bind')}
                      />
                      <span>绑定已有编号</span>
                    </label>
                  </div>

                  {gitMode === 'bind' && (
                    <input
                      type="text"
                      required
                      value={externalIssueId}
                      onChange={(e) => setExternalIssueId(e.target.value)}
                      placeholder="输入 Issue 编号，如 128"
                      className="cuedo-input w-full px-2.5 py-1.5 text-xs font-seq"
                    />
                  )}

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setGitPanelOpen(false)}
                      className="rounded px-2.5 py-1 text-xs cursor-pointer"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      disabled={gitBusy}
                      className="rounded-md px-3 py-1 text-xs font-medium cursor-pointer disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent-bg)', color: 'var(--accent-fg)' }}
                    >
                      {gitBusy ? '处理中…' : gitMode === 'create' ? '推送新建' : '确认绑定'}
                    </button>
                  </div>
                </form>
              )}

              {externalLinks.length === 0 ? (
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {gitIntegrations.length > 0
                    ? '尚未关联 Git Issue，点击右上角即可一键推送或绑定。'
                    : '空间尚未绑定 Git 仓库，可在「空间设置 → Git 同步」中配置。'}
                </div>
              ) : (
                <div className="space-y-2">
                  {externalLinks.map((ext) => (
                    <div
                      key={ext.id}
                      className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-default)',
                      }}
                    >
                      <div className="min-w-0">
                        <a
                          href={ext.external_url}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="font-medium inline-flex items-center gap-1.5 hover:underline"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span className="uppercase text-[10px] font-seq" style={{ color: 'var(--text-muted)' }}>
                            {ext.provider}
                          </span>
                          <span className="font-seq truncate">
                            {ext.repo}#{ext.external_id}
                          </span>
                          <ExternalLink size={11} />
                        </a>
                        <div className="text-[10px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          上次同步：{formatRelativeTime(ext.last_synced_at)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={gitBusy}
                          title="手动触发双向同步"
                          onClick={() => void handleSyncGitLink(ext.id)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] cursor-pointer disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            border: '1px solid var(--border-default)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <RefreshCw size={11} className={gitBusy ? 'animate-spin' : ''} />
                          <span>同步</span>
                        </button>
                        <button
                          type="button"
                          disabled={gitBusy}
                          title="解除绑定"
                          onClick={() => void handleUnbindGitLink(ext.id)}
                          className="rounded p-1 cursor-pointer disabled:opacity-50"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 9. 默认折叠的审计流水（Event）+ 醒目一键撤销 */}
            <section
              className="rounded-xl overflow-hidden"
              style={{
                border: '1px solid var(--border-default)',
                backgroundColor: 'var(--bg-canvas)',
              }}
            >
              <button
                type="button"
                onClick={() => setEventsOpen((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {eventsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <History size={13} />
                  <span>审计流水与一键撤销（默认折叠）</span>
                </span>
                <span className="font-seq text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  v{item.version}
                </span>
              </button>

              {eventsOpen && (
                <div className="p-4 space-y-3.5">
                  {/* 醒目一键撤销按钮 */}
                  <div
                    className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      基于 <span className="font-seq">prev_state</span> 完整原子回滚最近一次变更
                    </div>
                    <button
                      type="button"
                      disabled={undoBusy || item.version <= 1}
                      onClick={() => void handleUndo()}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium cursor-pointer shrink-0 disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--accent-bg)',
                        color: 'var(--accent-fg)',
                      }}
                    >
                      <Undo2 size={12} />
                      <span>{undoBusy ? '撤销中…' : '一键撤销最近变更'}</span>
                    </button>
                  </div>

                  {eventsLoading ? (
                    <div className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      正在加载事件时间轴…
                    </div>
                  ) : events.length === 0 ? (
                    <div className="py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      暂无审计记录
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {events.map((ev) => {
                        const diffEntries = Object.entries(ev.diff);
                        return (
                          <div
                            key={ev.id}
                            className="rounded-lg p-3 text-xs space-y-1.5"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <ActorBadge
                                  actor={ev.actor ?? actorMap.get(ev.actor_id)}
                                  actorMap={actorMap}
                                  size="xs"
                                />
                                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                                  {EVENT_TYPE_LABEL[ev.type]}
                                </span>
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px]"
                                  style={{
                                    backgroundColor: 'var(--bg-subtle)',
                                    color: 'var(--text-muted)',
                                  }}
                                >
                                  {EVENT_SOURCE_LABEL[ev.source]}
                                </span>
                                <span className="font-seq text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                  v{ev.item_version}
                                </span>
                              </div>
                              <span
                                title={formatDateTime(ev.created_at)}
                                className="text-[11px] shrink-0"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {formatRelativeTime(ev.created_at)}
                              </span>
                            </div>

                            {ev.raw_input && (
                              <div
                                className="text-[11px] italic px-2 py-1 rounded"
                                style={{
                                  backgroundColor: 'var(--bg-subtle)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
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
                                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                                      {DIFF_FIELD_LABEL[field] ?? field}:
                                    </span>
                                    <span
                                      className="line-through opacity-65"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      {formatDiffValue(change.from)}
                                    </span>
                                    <span style={{ color: 'var(--text-muted)' }}>→</span>
                                    <span style={{ color: 'var(--text-primary)' }}>
                                      {formatDiffValue(change.to)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {ev.prev_state && (
                              <div className="pt-1 flex justify-end">
                                <button
                                  type="button"
                                  disabled={undoBusy}
                                  onClick={() => void handleUndo(ev.id)}
                                  className="inline-flex items-center gap-1 text-[11px] hover:underline cursor-pointer disabled:opacity-45"
                                  style={{ color: 'var(--doing-color)' }}
                                >
                                  <Undo2 size={11} />
                                  <span>回滚此步变更</span>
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

      {/* 全屏附件灯箱（支持图片放大、视频流式播放、左右切换、删除） */}
      <Lightbox
        attachments={attachments}
        activeId={lightboxId}
        onSelect={setLightboxId}
        onDelete={handleDeleteAttachment}
      />
    </>
  );
}
