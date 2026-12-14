import { localDay, dueAtEndOfDay } from '@/lib/format';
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
  ITEM_LINK_KINDS,
  ITEM_PRIORITIES,
  ITEM_STATUSES,
  normalizeTag,
  parseLinkSpec,
  type ActorSummary,
  type Attachment,
  type GitIntegration,
  MAX_TITLE_LENGTH,
  type ItemLinkKind,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
  type UpdateItemRequest,
} from '@cuedo/shared';
import {
  Check,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minimize2,
  PanelRight,
  ListTree,
  ListChecks,
  ExternalLink,
  FileCode2,
  FileIcon,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Globe,
  Link2,
  Loader2,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Tag,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { AddIcon, AgentIcon, AttachmentIcon, CueIcon } from '@/components/ui/WorkspaceIcons';
import { api, ApiClientError } from '@/lib/api.ts';
import {
  copyToClipboard,
  formatBytes,
  formatDateTime,
  formatRelativeTime,
  isImageMime,
  isVideoMime,
  LINK_KIND_LABEL,
  PRIORITY_META,
  STATUS_META,
} from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { ItemActivity } from './ItemActivity';
import { Subtasks } from './Subtasks';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';
import { Input } from '../ui/input.tsx';
import { Lightbox } from '../ui/Lightbox.tsx';
import { MarkdownView } from '../ui/MarkdownView.tsx';
import { PriorityIcon } from '../ui/PriorityBadge.tsx';
import { StatusBadge, StatusIcon } from '../ui/StatusBadge.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { MarkdownEditor } from '../ui/MarkdownEditor';
import { ItemComments } from './ItemComments';

interface ItemSnapshotDrawerProps {
  order?: number[];
  currentActorId: string;
  commentsRevision: number;
  onCreateSubtask: () => void;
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

/** 保留同一组任务之间的视图偏好，切换任务时重新初始化编辑区。 */
export function ItemSnapshotDrawer(props: ItemSnapshotDrawerProps) {
  const [expanded, setExpanded] = useState(false);
  const [properties, setProperties] = useState(
    () => typeof window === 'undefined' || window.innerWidth > 540,
  );
  return (
    <TaskDetail
      key={JSON.stringify([props.spaceKey, props.seq])}
      {...props}
      expanded={expanded}
      properties={properties}
      toggleExpanded={() => setExpanded((v) => !v)}
      toggleProperties={() => setProperties((v) => !v)}
    />
  );
}

function TaskDetail({
  order = [],
  expanded,
  properties,
  toggleExpanded,
  toggleProperties,
  currentActorId,
  commentsRevision,
  onCreateSubtask,
  spaceKey,
  seq,
  members,
  actorMap,
  refreshToken,
  onClose,
  onSelectSeq,
  onItemChanged,
  onNotify,
}: ItemSnapshotDrawerProps & {
  expanded: boolean;
  properties: boolean;
  toggleExpanded: () => void;
  toggleProperties: () => void;
}) {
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
  const cueForm = useRef<HTMLFormElement>(null);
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

  const [section, setSection] = useState('');
  const [activityRevision, setActivityRevision] = useState(0);
  const [undoBusy, setUndoBusy] = useState(false);

  const itemRequest = useRef(0);
  const baseBody = useRef('');
  const baseCue = useRef<string | null>(null);
  const baseProgress = useRef<string | null>(null);
  const baseTitle = useRef('');
  const titleInput = useRef<HTMLTextAreaElement>(null);
  const parentInput = useRef<HTMLInputElement>(null);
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
      const request = ++itemRequest.current;
      if (!preserveDrafts) setLoading(true);
      try {
        const detail = await api.getItem(spaceKey, seq);
        if (request !== itemRequest.current) return;
        setItem(detail);
        if (document.activeElement !== titleInput.current) setTitleDraft(detail.title);
        if (document.activeElement !== parentInput.current)
          setParentSeqDraft(detail.parent_seq ? String(detail.parent_seq) : '');
        if (!preserveDrafts || !editingBodyRef.current) {
          setBodyDraft(detail.snapshot.body);
        }
        if (!preserveDrafts || !editingProgressRef.current) {
          setProgressDraft(detail.snapshot.progress ?? '');
        }
      } catch (err) {
        if (request !== itemRequest.current) return;
        onNotifyRef.current('error', err instanceof ApiClientError ? err.message : '加载任务详情失败');
        onCloseRef.current();
      } finally {
        if (request === itemRequest.current) setLoading(false);
      }
    },
    [spaceKey, seq],
  );

  useEffect(() => {
    if (seq === null) return;
    void loadItem(false);
    return () => {
      itemRequest.current++;
    };
  }, [seq, spaceKey, loadItem]);

  const prevRefreshTokenRef = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken === prevRefreshTokenRef.current) return;
    prevRefreshTokenRef.current = refreshToken;
    if (seq === null) return;
    void loadItem(true);
  }, [refreshToken, seq, loadItem]);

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
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !lightboxId &&
        !document.querySelector('[role=dialog],[role=menu],[role=listbox]')
      ) {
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
        label: STATUS_META[s].cnLabel,
        sublabel: s === 'cue' ? '待验收或决策' : undefined,
        icon: <StatusIcon status={s} size={12} />,
      })),
    [],
  );

  const priorityOptions: SelectOption<ItemPriority>[] = useMemo(
    () =>
      ITEM_PRIORITIES.map((p) => ({
        value: p,
        label: PRIORITY_META[p].shortLabel,
        sublabel: PRIORITY_META[p].hint,
        icon: <PriorityIcon priority={p} size={13} />,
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
            <AgentIcon size={12} className="text-[var(--doing-color)]" />
          ) : (
            <User size={12} className="text-[var(--text-muted)]" />
          ),
      })),
    ],
    [members],
  );

  const cueTargetOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: '默认发送给创建人' },
      ...members.map((m) => ({
        value: m.actor_id,
        label: m.actor.name,
        sublabel: `@${m.actor.handle}`,
        icon:
          m.actor.kind === 'agent' ? (
            <AgentIcon size={12} className="text-[var(--doing-color)]" />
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
    // SSE 更新了任务版本时，保留本地草稿并显式确认同一字段的覆盖。
    if (
      payload.body !== undefined &&
      editingBody &&
      baseBody.current !== item.snapshot.body &&
      !window.confirm('任务说明已被其他成员修改。仍要用当前草稿覆盖新内容吗？')
    )
      return;
    if (
      payload.progress !== undefined &&
      editingProgress &&
      baseProgress.current !== item.snapshot.progress &&
      !window.confirm('任务进展已被其他成员修改。仍要覆盖新进展吗？')
    )
      return;
    setSaving(true);
    try {
      const res = await api.updateItem(spaceKey, item.seq, {
        expected_version: item.version,
        ...payload,
      });
      itemRequest.current++;
      setItem(res.item);
      if (document.activeElement !== titleInput.current) setTitleDraft(res.item.title);
      if (document.activeElement !== parentInput.current)
        setParentSeqDraft(res.item.parent_seq ? String(res.item.parent_seq) : '');
      if (!editingBodyRef.current) setBodyDraft(res.item.snapshot.body);
      if (!editingProgressRef.current) setProgressDraft(res.item.snapshot.progress ?? '');
      onItemChanged(res.item);
      setActivityRevision((n) => n + 1);
      if (payload.add_notes) setNoteInput('');
      if (payload.body !== undefined) setEditingBody(false);
      if (payload.progress !== undefined) setEditingProgress(false);
      if (successMsg) onNotify('success', successMsg);
    } catch (err) {
      if (err instanceof ApiClientError && err.versionConflict) {
        const latest = err.versionConflict.latest_item;
        setItem(latest);
        setTitleDraft(latest.title);
        if (!editingBodyRef.current) setBodyDraft(latest.snapshot.body);
        if (!editingProgressRef.current) setProgressDraft(latest.snapshot.progress ?? '');
        onItemChanged(latest);
        onNotify('info', '任务已被他人更新，已自动刷新为最新版本，请确认后重试');
      } else {
        if (payload.parent_seq !== undefined)
          setParentSeqDraft(item.parent_seq ? String(item.parent_seq) : '');
        onNotify('error', err instanceof ApiClientError ? err.message : '更新任务失败');
      }
    } finally {
      setSaving(false);
    }
  };

  /** 提交 Cue 呼叫 */
  const handleCueSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!item || saving || !cueProgress.trim()) return;
    if (
      baseCue.current !== item.snapshot.progress &&
      !window.confirm('任务进展已有更新。仍要用这次 Cue 的说明覆盖吗？')
    )
      return;
    setSaving(true);
    try {
      const res = await api.cueItem(spaceKey, item.seq, {
        expected_version: item.version,
        progress: cueProgress.trim(),
        cue_to_id: cueTargetId || null,
      });
      itemRequest.current++;
      setItem(res.item);
      setProgressDraft(res.item.snapshot.progress ?? '');
      setCuePanelOpen(false);
      setCueProgress('');
      onItemChanged(res.item);
      setActivityRevision((n) => n + 1);
      onNotify('success', `已为任务 ${item.seq} 发送 Cue`);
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
      itemRequest.current++;
      setItem(res.item);
      onItemChanged(res.item);
      setActivityRevision((n) => n + 1);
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

  /** 按已确认的事件恢复到变更前。 */
  const handleUndo = async (eventId: string) => {
    if (!item) return;
    setUndoBusy(true);
    try {
      const res = await api.undo(spaceKey, { event_id: eventId });
      itemRequest.current++;
      setItem(res.item);
      if (document.activeElement !== titleInput.current) setTitleDraft(res.item.title);
      if (document.activeElement !== parentInput.current)
        setParentSeqDraft(res.item.parent_seq ? String(res.item.parent_seq) : '');
      if (!editingBodyRef.current) setBodyDraft(res.item.snapshot.body);
      if (!editingProgressRef.current) setProgressDraft(res.item.snapshot.progress ?? '');
      onItemChanged(res.item);
      setActivityRevision((n) => n + 1);
      onNotify('success', `已撤销任务 ${item.seq} 的变更`);
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '撤销失败');
    } finally {
      setUndoBusy(false);
    }
  };

  const attachments = item?.attachments ?? [];
  const externalLinks = item?.external_links ?? [];
  const index = order.indexOf(seq);
  const previous = index > 0 ? order[index - 1] : undefined;
  const next = index >= 0 ? order[index + 1] : undefined;
  const copyLink = async () => {
    const url = new URL(
      '/spaces/' + encodeURIComponent(item?.space_slug ?? spaceKey),
      window.location.origin,
    );
    url.searchParams.set('item', String(seq));
    const ok = await copyToClipboard(url.href);
    onNotify(ok ? 'success' : 'error', ok ? '已复制任务链接' : '复制失败，请检查剪贴板权限');
  };
  const dateInputVal = item?.due_at ? localDay(item.due_at) : '';

  return (
    <>
      <div className="fixed inset-0 z-30 lg:hidden bg-[var(--bg-overlay)]" onMouseDown={onClose} />
      <aside
        aria-label="任务详情"
        onPaste={handleDrawerPaste}
        data-expanded={expanded}
        className="item-detail animate-drawer-in"
      >
        <header className="detail-top">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="truncate text-[var(--text-muted)]">{item?.space_name ?? spaceKey}</span>
            <ChevronRight size={13} className="shrink-0 text-[var(--text-muted)]" />
            <span className="shrink-0 font-medium font-seq">任务 {seq}</span>
            {saving && <Loader2 size={13} className="animate-spin" />}
          </div>
          {onSelectSeq && index >= 0 && order.length > 1 && (
            <>
              <span className="detail-index font-seq">
                {index + 1} / {order.length}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="上一项"
                title="上一项"
                disabled={!previous || saving}
                onClick={() => previous && onSelectSeq(previous)}
              >
                <ChevronUp size={16} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="下一项"
                title="下一项"
                disabled={!next || saving}
                onClick={() => next && onSelectSeq(next)}
              >
                <ChevronDown size={16} />
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            title="复制任务链接"
            aria-label="复制任务链接"
            onClick={() => void copyLink()}
          >
            <Link2 size={16} />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="px-1 gap-1 md:size-7 md:p-0"
            title={properties ? '隐藏属性' : '显示属性'}
            aria-label={properties ? '隐藏属性' : '显示属性'}
            aria-expanded={properties}
            onClick={toggleProperties}
          >
            <PanelRight size={15} />
            <span className="md:hidden text-xs">属性</span>
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="hidden md:inline-flex"
            title={expanded ? '还原侧栏' : '展开详情'}
            aria-label={expanded ? '还原侧栏' : '展开详情'}
            onClick={toggleExpanded}
          >
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="关闭任务详情"
            title="关闭任务详情"
          >
            <X size={16} />
          </Button>
        </header>
        {!item ? (
          <div className="flex flex-1 items-center justify-center text-sm text-[var(--text-muted)]">
            {loading && (
              <>
                <Loader2 size={15} className="animate-spin mr-2" />
                正在加载任务…
              </>
            )}
          </div>
        ) : (
          <div className="drawer-body detail-layout" data-properties={properties}>
            <div className="detail-intro">
              {/* 1. 标题行内编辑 */}
              <div>
                <textarea
                  ref={titleInput}
                  rows={1}
                  title="修改标题后按 Enter 或点击别处保存"
                  aria-label="任务标题"
                  value={titleDraft}
                  onFocus={() => {
                    baseTitle.current = item.title;
                  }}
                  maxLength={MAX_TITLE_LENGTH}
                  onChange={(e) => setTitleDraft(e.target.value.replace(/[\r\n]+/g, ' '))}
                  onBlur={() => {
                    const trimmed = titleDraft.trim();
                    if (
                      trimmed &&
                      trimmed !== item.title &&
                      trimmed !== baseTitle.current &&
                      (baseTitle.current === item.title ||
                        window.confirm('标题已被其他成员修改。仍要保存你的标题吗？'))
                    ) {
                      void patchItem({ title: trimmed });
                    } else {
                      setTitleDraft(item.title);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  className="detail-title w-full bg-transparent border-0 outline-none font-semibold tracking-[-0.02em] leading-snug rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors text-[var(--text-primary)] focus:bg-[var(--bg-subtle)]"
                />
              </div>
              <div className="detail-meta">
                {!properties && item.status !== 'cue' && (
                  <StatusBadge compact status={item.status} chinese />
                )}
                <span title={formatDateTime(item.created_at)}>
                  {item.creator?.name ?? actorMap.get(item.creator_id)?.name ?? '成员'} 创建
                </span>
                <span title={formatDateTime(item.updated_at)}>
                  {formatRelativeTime(item.updated_at)}更新
                </span>
                <span className="font-seq">v{item.version}</span>
              </div>
            </div>
            <div className="detail-side" hidden={!properties}>
              <h3>任务属性</h3>
              {/* 任务属性共用窄屏与宽屏布局。 */}
              <div className="detail-fields">
                <div className="detail-values">
                  {/* 状态 */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-12 shrink-0 text-[12px] text-[var(--text-muted)]">状态</span>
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
                    <span className="w-12 shrink-0 text-[12px] text-[var(--text-muted)]">优先级</span>
                    <div className="flex-1 min-w-0">
                      <CustomSelect
                        variant="ghost"
                        value={item.priority}
                        options={priorityOptions}
                        onChange={(val) => void patchItem({ priority: val })}
                        minMenuWidth={228}
                        ariaLabel="优先级"
                      />
                    </div>
                  </div>

                  {/* 负责人 */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-12 shrink-0 text-[12px] text-[var(--text-muted)]">负责人</span>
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
                    <span className="w-12 shrink-0 text-[12px] text-[var(--text-muted)]">截止</span>
                    <div className="flex-1 min-w-0 flex items-center gap-1">
                      <label
                        className={cn(
                          'flex-1 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] transition-colors cursor-pointer hover:bg-[var(--bg-hover)]',
                          dateInputVal ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]',
                        )}
                      >
                        <input
                          type="date"
                          aria-label="截止日期"
                          value={dateInputVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            void patchItem({
                              due_at: dueAtEndOfDay(val),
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
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-12 shrink-0 text-[12px] text-[var(--cue-color)]">接收人</span>
                      <div className="flex-1 min-w-0">
                        <CustomSelect
                          variant="ghost"
                          value={item.cue_to_id ?? item.creator_id}
                          options={cueTargetOptions}
                          onChange={(val) => void patchItem({ cue_to_id: val || null })}
                          ariaLabel="验收或决策人"
                        />
                      </div>
                    </div>
                  )}

                  {/* 父任务短号 */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-12 shrink-0 text-[12px] text-[var(--text-muted)]">父任务</span>
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      {item.parent_seq && onSelectSeq && (
                        <button
                          type="button"
                          onClick={() => onSelectSeq(item.parent_seq!)}
                          className="font-seq text-xs px-1.5 py-0.5 rounded-md hover:underline cursor-pointer bg-[var(--bg-subtle)] text-[var(--doing-color)]"
                        >
                          {item.parent_seq}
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
                        ref={parentInput}
                        aria-label="父任务编号"
                        placeholder="输入编号"
                        className="min-w-0 w-full bg-transparent border-0 outline-none rounded-md px-2 py-1 text-[12px] font-seq transition-colors text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-subtle)]"
                      />
                    </div>
                  </div>
                </div>

                {/* 标签行 */}
                <div className="flex items-start gap-2 pt-1">
                  <span className="w-12 shrink-0 text-[12px] pt-1 text-[var(--text-muted)]">标签</span>
                  <div className="flex-1 flex items-center flex-wrap gap-1.5">
                    {item.tags.map((t) => (
                      <Badge key={t} variant="secondary" className="gap-1 py-0.5 px-2 text-xs">
                        <span>{t}</span>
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
                          className="w-24 h-6 text-xs"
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

              <dl className="detail-dates">
                <dt>创建于</dt>
                <dd>{formatDateTime(item.created_at)}</dd>
                <dt>更新于</dt>
                <dd>{formatDateTime(item.updated_at)}</dd>
                {item.completed_at && (
                  <>
                    <dt>完成于</dt>
                    <dd>{formatDateTime(item.completed_at)}</dd>
                  </>
                )}
              </dl>
            </div>
            <div className="detail-content">
              {/* 3. 最新一句话进展（progress） */}
              <section>
                <div className="progress-tools flex flex-wrap items-center gap-2 mb-2">
                  <div className="progress-label flex items-center gap-2">
                    <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
                      {item.status === 'cue' ? (
                        <span className="inline-flex items-center gap-1 text-[var(--cue-color)]">
                          <CueIcon size={15} />
                          Cue · 待{' '}
                          {item.cue_to?.name ??
                            actorMap.get(item.cue_to_id ?? item.creator_id)?.name ??
                            item.creator?.name ??
                            '接收人'}{' '}
                          确认
                        </span>
                      ) : (
                        '最新进展'
                      )}
                    </h3>
                    {!editingProgress && (
                      <button
                        type="button"
                        onClick={() => {
                          setProgressDraft(item.snapshot.progress ?? '');
                          baseProgress.current = item.snapshot.progress;
                          setEditingProgress(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                      >
                        <Pencil size={11} />
                        <span>编辑</span>
                      </button>
                    )}
                  </div>{' '}
                  {item && item.status === 'cue' ? (
                    <>
                      <Button
                        variant="success"
                        size="sm"
                        disabled={saving}
                        onClick={() =>
                          void patchItem({ status: 'done' }, `任务 ${item.seq} 已验收通过`)
                        }
                      >
                        <Check size={12} strokeWidth={2.5} />
                        <span>验收通过</span>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void patchItem({ status: 'todo' }, '已退回待办')}
                      >
                        <RotateCcw size={11} />
                        <span>退回待办</span>
                      </Button>
                    </>
                  ) : (
                    item &&
                    item.status !== 'canceled' && (
                      <Button
                        variant="cue"
                        size="sm"
                        title="请指定的人验收成果或决定下一步"
                        onClick={() => {
                          setCueProgress(item.snapshot.progress ?? '');
                          setCueTargetId(item.cue_to_id ?? item.creator_id);
                          baseCue.current = item.snapshot.progress;
                          setCuePanelOpen((v) => !v);
                        }}
                      >
                        <CueIcon size={14} />
                        <span>发起 Cue</span>
                      </Button>
                    )
                  )}
                </div>

                {editingProgress ? (
                  <div className="space-y-2">
                    <MarkdownEditor
                      members={members}
                      disabled={saving}
                      rows={2}
                      autoFocus
                      value={progressDraft}
                      compact
                      aria-label="最新进展"
                      onSave={() => {
                        if (!saving) void patchItem({ progress: progressDraft.trim() || null });
                      }}
                      onChange={setProgressDraft}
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
                      baseProgress.current = item.snapshot.progress;
                      setEditingProgress(true);
                    }}
                    className={cn(
                      'relative rounded-md px-3 py-2 text-[13px] leading-relaxed cursor-text transition-colors overflow-hidden border',
                      item.status === 'cue'
                        ? 'bg-[var(--cue-bg)] border-[var(--cue-border)]'
                        : 'bg-[var(--surface-shell)] border-transparent',
                      item.snapshot.progress
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)]',
                    )}
                  >
                    {item.status === 'cue' && (
                      <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-full bg-[var(--cue-dot)]" />
                    )}
                    <MarkdownView content={item.snapshot.progress ?? ''} emptyText="添加进展…" />
                  </div>
                )}
              </section>

              {/* 快捷发起 Cue 折叠面板 */}
              {cuePanelOpen && (
                <form
                  ref={cueForm}
                  onSubmit={handleCueSubmit}
                  className="rounded-xl p-4 space-y-3 animate-fade-up bg-[var(--cue-bg)] border border-[var(--cue-border)]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium flex items-center gap-1.5 text-[var(--cue-color)]">
                      <CueIcon size={14} />
                      发送 Cue · 请求验收或决策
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
                  <MarkdownEditor
                    members={members}
                    disabled={saving}
                    rows={2}
                    required
                    value={cueProgress}
                    compact
                    onSave={() => {
                      if (!saving && cueProgress.trim()) cueForm.current?.requestSubmit();
                    }}
                    onChange={setCueProgress}
                    aria-label="请求说明"
                    placeholder="写明待验收成果、PR 摘要或需要决定的问题…"
                    className="resize-none"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[var(--text-secondary)]">发送给</span>
                    <CustomSelect
                      value={cueTargetId}
                      options={cueTargetOptions}
                      onChange={setCueTargetId}
                      className="flex-1"
                      ariaLabel="验收或决策人"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={saving || !cueProgress.trim()}
                      className="shrink-0"
                    >
                      发送请求
                    </Button>
                  </div>
                </form>
              )}

              {/* 4. 目标与说明（body - Markdown） */}
              <section>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">目标与说明</h3>
                  {!editingBody && (
                    <button
                      type="button"
                      onClick={() => {
                        setBodyDraft(item.snapshot.body);
                        baseBody.current = item.snapshot.body;
                        setEditingBody(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <Pencil size={11} />
                      <span>编辑</span>
                    </button>
                  )}
                </div>

                {editingBody ? (
                  <div className="space-y-2">
                    <MarkdownEditor
                      members={members}
                      disabled={saving}
                      rows={7}
                      autoFocus
                      value={bodyDraft}
                      aria-label="任务说明"
                      onChange={setBodyDraft}
                      onKeyDown={(e) => {
                        if (
                          (e.metaKey || e.ctrlKey) &&
                          e.key === 'Enter' &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          if (saving) return;
                          void patchItem({ body: bodyDraft });
                        }
                      }}
                      placeholder="支持简洁 Markdown：标题、列表、代码块、链接…"
                      className="font-seq resize-y"
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-[var(--text-muted)]">Ctrl / ⌘ + Enter 保存</span>
                      <div className="flex items-center gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setEditingBody(false)}>
                          取消
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            void patchItem({ body: bodyDraft });
                          }}
                        >
                          保存说明
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    onDoubleClick={(e) => {
                      if (e.target instanceof Element && e.target.closest('button,a')) return;
                      setBodyDraft(item.snapshot.body);
                      baseBody.current = item.snapshot.body;
                      setEditingBody(true);
                    }}
                    className="detail-description"
                  >
                    <MarkdownView
                      content={item.snapshot.body}
                      emptyText="添加任务说明…"
                      disabled={saving}
                      onChange={(body) => void patchItem({ body })}
                    />
                  </div>
                )}
              </section>

              <div className="detail-tools" role="group" aria-label="关联内容">
                {(
                  [
                    ['children', '子任务', ListTree, null],
                    ['notes', '要点', ListChecks, item.snapshot.notes.length],
                    ['links', '链接', Link2, item.snapshot.links.length],
                    ['attachments', '附件', AttachmentIcon, attachments.length],
                    ['git', 'Git', GitBranch, externalLinks.length],
                  ] as const
                ).map(([id, name, Icon, count]) => (
                  <Button
                    key={id}
                    size="sm"
                    variant="ghost"
                    aria-expanded={section === id}
                    onClick={() => setSection((prev) => (prev === id ? '' : id))}
                  >
                    <Icon size={14} />
                    {name}
                    {count ? <span>{count}</span> : null}
                  </Button>
                ))}
              </div>
              {section === 'children' && (
                <Subtasks
                  spaceKey={spaceKey}
                  seq={seq}
                  refreshToken={refreshToken}
                  onSelect={onSelectSeq}
                  onCreate={onCreateSubtask}
                />
              )}
              <div hidden={section !== 'notes'}>
                {' '}
                {/* 5. 要点与约束（notes[]） */}
                <section>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-[13px] font-medium text-[var(--text-secondary)]">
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
                        className="group flex items-start justify-between gap-2 rounded-lg px-3 py-2 text-[13px] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="mt-[7px] size-1 rounded-full shrink-0 bg-[var(--text-muted)]" />
                          <MarkdownView content={note} />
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
                      }}
                      className="flex items-center gap-2 pt-0.5"
                    >
                      <MarkdownEditor
                        compact
                        members={members}
                        disabled={saving}
                        rows={2}
                        aria-label="新要点"
                        onSave={() => {
                          if (!saving && noteInput.trim())
                            void patchItem({ add_notes: [noteInput.trim()] });
                        }}
                        value={noteInput}
                        onChange={setNoteInput}
                        placeholder="添加约束或验收标准…"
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
              </div>
              <div hidden={section !== 'links'}>
                {' '}
                {/* 6. 产出链接（links[]） */}
                <section>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-[13px] font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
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
                      className="inline-flex items-center gap-1 text-xs cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <AddIcon size={12} />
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
              </div>
              <div hidden={section !== 'attachments'}>
                {' '}
                {/* 7. 附件画廊 */}
                <section>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-[13px] font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <AttachmentIcon size={12} />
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
                        className="inline-flex items-center gap-1 text-xs cursor-pointer disabled:opacity-50 text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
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
                        拖拽文件到此处，或聚焦抽屉按 <span className="font-seq">Ctrl / ⌘ + V</span>{' '}
                        粘贴截图
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {attachments.map((att) => {
                          const isImg = isImageMime(att.mime_type);
                          const isVid = isVideoMime(att.mime_type);
                          return (
                            <div
                              key={att.id}
                              className="cuedo-card group relative rounded-lg overflow-hidden cursor-pointer"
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
                                  <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--bg-subtle)] text-[var(--text-secondary)] gap-1">
                                    <span className="size-8 rounded-full bg-[var(--surface-card)] flex items-center justify-center">
                                      <Play size={14} className="fill-current ml-0.5" />
                                    </span>
                                    <span className="text-xs text-[var(--text-secondary)]">
                                      播放视频
                                    </span>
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
                                <div className="text-xs font-medium truncate text-[var(--text-primary)]">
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
                                className="absolute top-1.5 right-1.5 [@media(hover:hover)]:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 rounded-md p-1 bg-[var(--surface-card)] text-[var(--danger-color)] transition-opacity cursor-pointer"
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
              </div>
              <div hidden={section !== 'git'}>
                {' '}
                {/* 8. Git Issue 双向同步 */}
                <section className="rounded-xl p-4 bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-[13px] font-medium flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <GitBranch size={12} />
                      <span>Git Issue 双向同步</span>
                    </h3>
                    {gitIntegrations.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setGitPanelOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs cursor-pointer text-[var(--doing-color)] hover:underline"
                      >
                        <AddIcon size={11} />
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
                          <TabsTrigger value="create" className="text-xs">
                            推送新建 Issue
                          </TabsTrigger>
                          <TabsTrigger value="bind" className="text-xs">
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
                                {ext.repo} · {ext.external_id}
                              </span>
                              <ExternalLink size={11} />
                            </a>
                            <div className="text-[11px] mt-0.5 text-[var(--text-muted)]">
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
              </div>
              <ItemComments
                spaceKey={spaceKey}
                seq={seq}
                currentActorId={currentActorId}
                members={members}
                revision={commentsRevision}
              />
              <ItemActivity
                spaceKey={spaceKey}
                seq={seq}
                version={item.version}
                refreshToken={refreshToken + activityRevision}
                actors={actorMap}
                busy={undoBusy || saving}
                onRestore={handleUndo}
              />
            </div>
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
