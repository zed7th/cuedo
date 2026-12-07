import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  formatSeq,
  type Attachment,
  type ClarifyCandidate,
  type CommandResponse,
  type ItemWithRelations,
  type RouterAction,
  type SpaceMember,
} from '@cuedo/shared';
import {
  ArrowUp,
  Bot,
  CheckCircle2,
  FileIcon,
  HelpCircle,
  Loader2,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { api, ApiClientError } from '../../lib/api.ts';
import { formatBytes, isImageMime } from '../../lib/format.ts';
import { StatusIcon } from '../ui/StatusBadge.tsx';

export interface CommandPrefill {
  text: string;
  nonce: number;
}

interface CommandBarProps {
  spaceSlug: string;
  members: SpaceMember[];
  items: ItemWithRelations[];
  focusedItem: ItemWithRelations | null;
  drawerOpen: boolean;
  prefill?: CommandPrefill | null;
  onCommandExecuted: (response: CommandResponse) => void;
  onOpenItem: (seq: number) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

interface PendingUpload {
  tempId: string;
  fileName: string;
  previewUrl: string | null;
  isImage: boolean;
  uploading: boolean;
  attachment?: Attachment;
  error?: string;
}

type MentionState =
  | { type: 'actor'; query: string; startIndex: number }
  | { type: 'item'; query: string; startIndex: number }
  | null;

/**
 * Raycast / Spotlight 级底部悬浮无状态万能输入框
 * - max-w-[680px] 居中悬浮，抽屉展开时丝滑让出右侧区域，零遮挡
 * - 精细玻璃通透质感、聚焦收紧描边、精致 ⌘K 键帽微标与圆形深色发送按钮
 * - 支持 Cmd/Ctrl+K 或 / 秒聚焦、Cmd+V 贴图、@/# 补全、瞬态回执、模糊澄清与单次查询浮卡
 */
export function CommandBar({
  spaceSlug,
  members,
  items,
  focusedItem,
  drawerOpen,
  prefill,
  onCommandExecuted,
  onOpenItem,
  onNotify,
}: CommandBarProps) {
  const [text, setText] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [uploads, setUploads] = useState<PendingUpload[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [undoing, setUndoing] = useState(false);

  // 瞬态结果（新发指令或点击外部自动替换/收起，绝不堆叠历史）
  const [transient, setTransient] = useState<CommandResponse | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);

  // @ / # 自动补全浮层状态
  const [mention, setMention] = useState<MentionState>(null);
  const [mentionIdx, setMentionIdx] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  // 外部示例胶囊或列头 + 按钮触发预填并聚焦
  const lastPrefillNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!prefill || prefill.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = prefill.nonce;
    setText(prefill.text);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(prefill.text.length, prefill.text.length);
      }
    });
  }, [prefill]);

  // 切换 Space 时清空瞬态状态与草稿附件
  useEffect(() => {
    setTransient(null);
    setCommandError(null);
    setMention(null);
    setUploads([]);
  }, [spaceSlug]);

  // 全局快捷键：Cmd/Ctrl+K 或 / 秒聚焦万能输入框
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        textareaRef.current?.focus();
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement?.tagName ?? '').toLowerCase();
        const isEditable =
          tag === 'input' ||
          tag === 'textarea' ||
          tag === 'select' ||
          (document.activeElement as HTMLElement | null)?.isContentEditable;
        if (!isEditable) {
          e.preventDefault();
          textareaRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 点击外部时自动收起单次查询浮卡
  useEffect(() => {
    if (!transient?.query_result) return;
    const onMouseDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setTransient(null);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [transient]);

  // 自动调整 textarea 高度
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [text]);

  // 计算补全候选项
  const mentionCandidates = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    if (mention.type === 'actor') {
      return members
        .filter(
          (m) =>
            m.actor.handle.toLowerCase().includes(q) ||
            m.actor.name.toLowerCase().includes(q),
        )
        .slice(0, 6);
    }
    return items
      .filter((it) => it.status !== 'canceled')
      .filter(
        (it) =>
          String(it.seq).includes(q) ||
          it.title.toLowerCase().includes(q) ||
          it.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .slice(0, 6);
  }, [mention, members, items]);

  /** 检测光标前是否处于 @ 或 # 触发词 */
  const detectMention = (value: string, cursorPos: number) => {
    const prefix = value.slice(0, cursorPos);
    const actorMatch = prefix.match(/(?:^|\s)@([a-zA-Z0-9_-]*)$/);
    if (actorMatch) {
      const startIndex = cursorPos - (actorMatch[1]?.length ?? 0) - 1;
      setMention({ type: 'actor', query: actorMatch[1] ?? '', startIndex });
      setMentionIdx(0);
      return;
    }
    const itemMatch = prefix.match(/(?:^|\s)#([^\s]*)$/);
    if (itemMatch) {
      const startIndex = cursorPos - (itemMatch[1]?.length ?? 0) - 1;
      setMention({ type: 'item', query: itemMatch[1] ?? '', startIndex });
      setMentionIdx(0);
      return;
    }
    setMention(null);
  };

  /** 插入选中的补全项 */
  const applyMention = (insertion: string) => {
    if (!mention || !textareaRef.current) return;
    const cursor = textareaRef.current.selectionStart ?? text.length;
    const before = text.slice(0, mention.startIndex);
    const after = text.slice(cursor);
    const nextText = `${before}${insertion} ${after}`;
    setText(nextText);
    setMention(null);
    const nextCursor = before.length + insertion.length + 1;
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  /** 上传文件（支持粘贴截图与文件选择器） */
  const uploadFiles = async (fileList: File[]) => {
    for (const file of fileList) {
      const tempId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const isImage = isImageMime(file.type);
      const previewUrl = isImage ? URL.createObjectURL(file) : null;

      setUploads((prev) => [
        ...prev,
        {
          tempId,
          fileName: file.name || 'clipboard.png',
          previewUrl,
          isImage,
          uploading: true,
        },
      ]);

      try {
        const attachment = await api.uploadAttachment(spaceSlug, file);
        setUploads((prev) =>
          prev.map((u) => (u.tempId === tempId ? { ...u, uploading: false, attachment } : u)),
        );
      } catch (err) {
        const msg = err instanceof ApiClientError ? err.message : '附件上传失败';
        setUploads((prev) =>
          prev.map((u) => (u.tempId === tempId ? { ...u, uploading: false, error: msg } : u)),
        );
        onNotify('error', msg);
      }
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles: File[] = [];
    for (const item of Array.from(e.clipboardData.items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) pastedFiles.push(f);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void uploadFiles(pastedFiles);
    }
  };

  const handleRemoveUpload = (item: PendingUpload) => {
    if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    setUploads((prev) => prev.filter((u) => u.tempId !== item.tempId));
    if (item.attachment) {
      void api.deleteAttachment(item.attachment.id).catch(() => {});
    }
  };

  const isUploadingAny = uploads.some((u) => u.uploading);
  const readyAttachments = uploads.filter((u) => u.attachment).map((u) => u.attachment!);
  const canSend =
    !submitting && !isUploadingAny && (text.trim().length > 0 || readyAttachments.length > 0);

  /** 提交自然语言/多模态命令 */
  const handleSubmit = async () => {
    if (!canSend) return;
    setSubmitting(true);
    setCommandError(null);
    setMention(null);

    const payloadText = text.trim();
    const attachmentIds = readyAttachments.map((a) => a.id);

    try {
      const response = await api.sendCommand(spaceSlug, {
        text: payloadText || undefined,
        attachment_ids: attachmentIds.length > 0 ? attachmentIds : undefined,
        focused_item_seq: focusedItem?.seq ?? null,
      });

      for (const u of uploads) {
        if (u.previewUrl) URL.revokeObjectURL(u.previewUrl);
      }
      setText('');
      setUploads([]);
      setTransient(response);
      onCommandExecuted(response);
    } catch (err) {
      setCommandError(err instanceof ApiClientError ? err.message : '指令执行失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  /** 模糊指代候选点选：直接提交 resolved_action 落库，不二次调用 LLM */
  const handlePickCandidate = async (candidate: ClarifyCandidate) => {
    const clarification = transient?.clarification;
    if (!clarification) return;
    setSubmitting(true);
    setCommandError(null);

    const pending = clarification.pending_action;
    let resolved: RouterAction;
    if (pending.type === 'update') {
      resolved = { ...pending, target_seq: candidate.seq };
    } else if (pending.type === 'set_status') {
      resolved = { ...pending, target_seq: candidate.seq };
    } else {
      resolved = pending;
    }

    try {
      const response = await api.sendCommand(spaceSlug, {
        resolved_action: resolved,
        focused_item_seq: candidate.seq,
      });
      setTransient(response);
      onCommandExecuted(response);
    } catch (err) {
      setCommandError(err instanceof ApiClientError ? err.message : '确认操作失败');
    } finally {
      setSubmitting(false);
    }
  };

  /** 澄清卡片点选“新建任务” */
  const handleCreateNewFromClarify = async () => {
    const clarification = transient?.clarification;
    if (!clarification) return;
    setSubmitting(true);
    setCommandError(null);

    const fallbackCreate: RouterAction = clarification.fallback_create_action ?? {
      type: 'create',
      title:
        clarification.pending_action.type === 'create'
          ? clarification.pending_action.title
          : clarification.pending_action.type === 'update' && clarification.pending_action.title
            ? clarification.pending_action.title
            : clarification.reason.slice(0, 80),
    };

    try {
      const response = await api.sendCommand(spaceSlug, {
        resolved_action: fallbackCreate,
      });
      setTransient(response);
      onCommandExecuted(response);
    } catch (err) {
      setCommandError(err instanceof ApiClientError ? err.message : '新建任务失败');
    } finally {
      setSubmitting(false);
    }
  };

  /** 一键撤销瞬态回执对应的最近事件 */
  const handleUndoLast = async () => {
    const eventId = transient?.undoable_event_ids[transient.undoable_event_ids.length - 1];
    if (!eventId) return;
    setUndoing(true);
    try {
      const res = await api.undo(spaceSlug, { event_id: eventId });
      onNotify('success', `已撤销对 ${formatSeq(res.item.seq)} 的最近变更`);
      setTransient(null);
      onCommandExecuted({
        reply: `已撤销 ${formatSeq(res.item.seq)}`,
        confidence: 'high',
        executed_actions: [{ type: 'undo', item: res.item, event_id: res.new_event_id }],
        undoable_event_ids: [],
      });
    } catch (err) {
      onNotify('error', err instanceof ApiClientError ? err.message : '撤销失败');
    } finally {
      setUndoing(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIdx((prev) => (prev + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((prev) => (prev - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = mentionCandidates[mentionIdx];
        if (!picked) return;
        if (mention.type === 'actor') {
          applyMention(`@${(picked as SpaceMember).actor.handle}`);
        } else {
          applyMention(formatSeq((picked as ItemWithRelations).seq));
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMention(null);
        return;
      }
    }

    if (e.key === 'Escape' && (transient || commandError)) {
      setTransient(null);
      setCommandError(null);
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const clarification = transient?.clarification ?? null;
  const queryItems = transient?.query_result;
  const hasUndoable = (transient?.undoable_event_ids.length ?? 0) > 0;
  const touchedItems = (transient?.executed_actions ?? [])
    .map((a) => a.item)
    .filter((it): it is ItemWithRelations => Boolean(it));

  return (
    <div
      className={`pointer-events-none fixed bottom-0 left-0 md:left-[228px] right-0 z-30 px-4 pb-5 pt-2 transition-[right] duration-200 ${
        drawerOpen ? 'lg:right-[520px]' : ''
      }`}
    >
      <div ref={wrapperRef} className="pointer-events-auto max-w-[680px] mx-auto relative">
        {/* 错误瞬态提示 */}
        {commandError && (
          <div
            className="mb-2.5 flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[12px] animate-fade-up backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-glass)',
              border: '1px solid var(--danger-border)',
              color: 'var(--danger-color)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <span>{commandError}</span>
            <button
              type="button"
              onClick={() => setCommandError(null)}
              className="cuedo-icon-btn w-5 h-5"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* A. 无状态模糊候选点选卡片（clarification） */}
        {clarification && (
          <div
            className="mb-2.5 rounded-2xl p-4 animate-fade-up backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-glass)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="flex items-start gap-2 min-w-0">
                <HelpCircle
                  size={14}
                  className="shrink-0 mt-0.5"
                  style={{ color: 'var(--cue-dot)' }}
                />
                <div className="min-w-0">
                  <div
                    className="text-[12.5px] font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    请点选要操作的目标任务
                  </div>
                  <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {clarification.reason}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTransient(null)}
                className="cuedo-icon-btn w-6 h-6 shrink-0"
                aria-label="关闭候选卡片"
              >
                <X size={13} />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {clarification.candidates.map((cand) => (
                <button
                  key={cand.seq}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handlePickCandidate(cand)}
                  className="inline-flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] transition-colors cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'var(--border-strong)';
                    e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'var(--border-default)';
                    e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
                  }}
                >
                  <StatusIcon status={cand.status} size={11} pulse={false} />
                  <span className="font-seq text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {formatSeq(cand.seq)}
                  </span>
                  <span className="truncate max-w-[230px]">{cand.title}</span>
                </button>
              ))}

              {clarification.allow_create_new && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleCreateNewFromClarify()}
                  className="cuedo-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-[12px]"
                >
                  <Plus size={12} />
                  <span>新建任务</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* B. 单次查询结果浮卡（query_result） */}
        {!clarification && queryItems && (
          <div
            className="mb-2.5 rounded-2xl overflow-hidden animate-fade-up backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-glass)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <div
              className="flex items-center justify-between px-4 py-2.5 text-[12px]"
              style={{ borderBottom: '1px solid var(--border-subtle)' }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Search size={12.5} style={{ color: 'var(--text-muted)' }} />
                <span className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                  {transient?.reply}
                </span>
                <span className="font-seq text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {queryItems.length} 条
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTransient(null)}
                className="cuedo-icon-btn w-6 h-6"
                aria-label="收起查询结果"
              >
                <X size={13} />
              </button>
            </div>

            {queryItems.length === 0 ? (
              <div
                className="px-4 py-5 text-center text-[12px]"
                style={{ color: 'var(--text-muted)' }}
              >
                没有符合条件的任务。
              </div>
            ) : (
              <div
                className="max-h-56 overflow-y-auto divide-y"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {queryItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      onOpenItem(it.seq);
                      setTransient(null);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-2 text-left text-[12.5px] transition-colors cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <StatusIcon status={it.status} size={12} pulse={false} />
                      <span
                        className="font-seq text-[11px] shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {formatSeq(it.seq)}
                      </span>
                      <span
                        className="truncate font-medium"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {it.title}
                      </span>
                    </span>
                    {it.assignee && (
                      <span
                        className="font-seq text-[11px] shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        @{it.assignee.handle}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* C. 执行成功瞬态回执条（带一键撤销，绝不积累聊天历史） */}
        {!clarification && !queryItems && transient && (
          <div
            className="mb-2.5 flex items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-[12px] animate-fade-up backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-glass)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <CheckCircle2 size={13.5} className="shrink-0" style={{ color: 'var(--done-color)' }} />
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                {transient.reply}
              </span>
              {touchedItems.slice(0, 3).map((it) => (
                <button
                  key={`${it.id}-${it.version}`}
                  type="button"
                  onClick={() => onOpenItem(it.seq)}
                  className="font-seq rounded-md px-1.5 py-[2px] text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--doing-color)',
                  }}
                >
                  {formatSeq(it.seq)}
                </button>
              ))}
              {transient.used_fallback && (
                <span
                  className="inline-flex items-center gap-1 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Sparkles size={10} />
                  规则直通
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {hasUndoable && (
                <button
                  type="button"
                  disabled={undoing}
                  onClick={() => void handleUndoLast()}
                  className="cuedo-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-[11px]"
                >
                  <Undo2 size={11} />
                  <span>{undoing ? '撤销中…' : '撤销'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setTransient(null)}
                className="cuedo-icon-btn w-6 h-6"
                aria-label="关闭回执"
              >
                <X size={12.5} />
              </button>
            </div>
          </div>
        )}

        {/* @ 成员 / # 任务自动补全浮层 */}
        {mention && mentionCandidates.length > 0 && (
          <div
            className="mb-2 rounded-xl p-1 overflow-hidden animate-popover-in max-w-sm backdrop-blur-md"
            style={{
              backgroundColor: 'var(--bg-glass)',
              border: '1px solid var(--border-default)',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <div
              className="px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-[0.04em]"
              style={{ color: 'var(--text-muted)' }}
            >
              {mention.type === 'actor' ? '指派成员或 Agent' : '引用当前空间任务'}
            </div>
            {mentionCandidates.map((cand, idx) => {
              const active = idx === mentionIdx;
              if (mention.type === 'actor') {
                const m = cand as SpaceMember;
                return (
                  <button
                    key={m.actor_id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMention(`@${m.actor.handle}`);
                    }}
                    className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[12px] text-left cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {m.actor.kind === 'agent' && (
                        <Bot size={12} style={{ color: 'var(--doing-color)' }} />
                      )}
                      <span className="font-medium truncate">{m.actor.name}</span>
                    </span>
                    <span className="font-seq text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      @{m.actor.handle}
                    </span>
                  </button>
                );
              }
              const it = cand as ItemWithRelations;
              return (
                <button
                  key={it.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyMention(formatSeq(it.seq));
                  }}
                  className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] text-left cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-hover)' : 'transparent',
                    color: 'var(--text-primary)',
                  }}
                >
                  <StatusIcon status={it.status} size={11} pulse={false} />
                  <span className="font-seq text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {formatSeq(it.seq)}
                  </span>
                  <span className="truncate">{it.title}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* 主悬浮输入框卡片（Raycast / Spotlight 双层微通透质感） */}
        <div
          className="rounded-2xl transition-all duration-150 backdrop-blur-md"
          style={{
            backgroundColor: 'var(--bg-glass)',
            border: isFocused
              ? '1px solid var(--border-strong)'
              : '1px solid var(--border-default)',
            boxShadow: isFocused
              ? 'var(--shadow-md), 0 0 0 3px var(--ring-focus)'
              : 'var(--shadow-float)',
          }}
        >
          {/* 聚焦任务轻提示条 */}
          {focusedItem && (
            <div
              className="flex items-center justify-between px-4 py-1.5 text-[11px]"
              style={{
                borderBottom: '1px solid var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span className="truncate">
                聚焦{' '}
                <span className="font-seq font-medium" style={{ color: 'var(--text-primary)' }}>
                  {formatSeq(focusedItem.seq)}
                </span>{' '}
                {focusedItem.title}
              </span>
              <span className="shrink-0 hidden sm:inline">可直接说“补充要求 / 指给 @cc / 撤销”</span>
            </div>
          )}

          {/* 待发送多模态附件缩略图药丸区 */}
          {uploads.length > 0 && (
            <div className="flex items-center flex-wrap gap-2 px-3.5 pt-2.5">
              {uploads.map((u) => (
                <div
                  key={u.tempId}
                  className="inline-flex items-center gap-2 rounded-lg pl-1.5 pr-2 py-1 text-xs max-w-[220px]"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: `1px solid ${u.error ? 'var(--danger-border)' : 'var(--border-default)'}`,
                  }}
                >
                  {u.isImage && u.previewUrl ? (
                    <img
                      src={u.previewUrl}
                      alt={u.fileName}
                      className="w-7 h-7 rounded object-cover shrink-0"
                    />
                  ) : (
                    <span
                      className="w-7 h-7 rounded flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
                    >
                      <FileIcon size={13} />
                    </span>
                  )}
                  <div className="min-w-0 flex-1 leading-tight">
                    <div
                      className="truncate text-[11px] font-medium"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {u.fileName}
                    </div>
                    <div
                      className="text-[10px]"
                      style={{ color: u.error ? 'var(--danger-color)' : 'var(--text-muted)' }}
                    >
                      {u.uploading
                        ? '上传中…'
                        : u.error
                          ? '上传失败'
                          : u.attachment
                            ? formatBytes(u.attachment.size_bytes)
                            : '就绪'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveUpload(u)}
                    className="cuedo-icon-btn w-5 h-5 shrink-0"
                    aria-label="移除附件"
                  >
                    <X size={11.5} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* 输入与底部操作行 */}
          <div className="flex items-center gap-2 px-2.5 py-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const list = Array.from(e.target.files ?? []);
                if (list.length > 0) void uploadFiles(list);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              title="上传附件或直接 Cmd+V 粘贴截图"
              aria-label="上传附件"
              onClick={() => fileInputRef.current?.click()}
              className="cuedo-icon-btn w-8 h-8 shrink-0"
            >
              <Paperclip size={15} strokeWidth={1.8} />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              onChange={(e) => {
                setText(e.target.value);
                detectMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
              }}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder="一句话建单、改状态、@成员、#短号，或直接 Cmd+V 贴图…"
              className="flex-1 bg-transparent resize-none border-0 outline-none text-[13.5px] leading-[1.5] py-1.5 max-h-[128px]"
              style={{ color: 'var(--text-primary)' }}
            />

            <div className="flex items-center gap-2 shrink-0 pr-0.5">
              {!text && !isFocused && (
                <kbd className="cuedo-kbd hidden sm:inline-flex">⌘K</kbd>
              )}

              <button
                type="button"
                disabled={!canSend}
                onClick={() => void handleSubmit()}
                title="发送指令 (Enter)"
                aria-label="发送指令"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full transition-all cursor-pointer shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'var(--accent-bg)',
                  color: 'var(--accent-fg)',
                }}
              >
                {submitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ArrowUp size={15} strokeWidth={2.2} />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
