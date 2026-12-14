import { useEffect, useRef, useState } from 'react';
import {
  BOARD_COLUMNS,
  ITEM_PRIORITIES,
  ITEM_PRIORITY_META,
  MAX_TITLE_LENGTH,
  MAX_TAG_LENGTH,
  MAX_TAGS_COUNT,
  normalizeTags,
  type BoardColumn,
  type ItemPriority,
  type ItemWithRelations,
  type SpaceMember,
  type SpaceSummary,
} from '@cuedo/shared';
import {
  ArrowUpRight,
  ChevronRight,
  Maximize2,
  Minimize2,
  Paperclip,
  Tag,
  UserRound,
  X,
} from 'lucide-react';
import { api, ApiClientError } from '@/lib/api';
import { dueAtEndOfDay, STATUS_META } from '@/lib/format';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Switch } from '../ui/switch';
import { Input } from '../ui/input';
import { CustomSelect } from '../ui/CustomSelect';
import { PriorityIcon } from '../ui/PriorityBadge';
import { StatusIcon } from '../ui/StatusBadge';
import { MarkdownEditor } from '../ui/MarkdownEditor';

interface Props {
  spaces: Pick<SpaceSummary, 'name' | 'slug' | 'id'>[];
  initialSpace: string;
  defaultAssignee?: string;
  initialMembers?: SpaceMember[];
  initialStatus: BoardColumn;
  parent?: number;
  onClose: () => void;
  onCreated: (slug: string, item: ItemWithRelations, more: boolean) => void;
  client?: Pick<typeof api, 'getSpace' | 'createItem' | 'uploadAttachment' | 'deleteAttachment'>;
}

export function CreateTaskDialog({
  spaces,
  initialSpace,
  initialMembers,
  initialStatus,
  defaultAssignee,
  parent,
  onClose,
  onCreated,
  client = api,
}: Props) {
  const [slug, setSlug] = useState(spaces.find((s) => s.id === initialSpace)?.slug ?? initialSpace);
  const [members, setMembers] = useState(initialMembers ?? []);
  const [expanded, setExpanded] = useState(false);
  const [iteration, setIteration] = useState(0);
  const [more, setMore] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState(initialStatus);
  const [priority, setPriority] = useState<ItemPriority>('normal');
  const [assignee, setAssignee] = useState(defaultAssignee ?? '');
  const [target, setTarget] = useState('');
  const [progress, setProgress] = useState('');
  const [tags, setTags] = useState('');
  const [due, setDue] = useState('');
  const [parentSeq, setParentSeq] = useState(String(parent ?? ''));
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty =
    title ||
    body ||
    files.length ||
    tags ||
    progress ||
    due ||
    assignee !== (defaultAssignee ?? '') ||
    target ||
    priority !== 'normal' ||
    status !== initialStatus ||
    parentSeq !== String(parent ?? '');
  useEffect(() => {
    if (slug === initialSpace && initialMembers?.length) {
      setMembers(initialMembers);
      return;
    }
    let active = true;
    client
      .getSpace(slug)
      .then((space) => {
        if (active) setMembers(space.members);
      })
      .catch(() => {
        if (active) setError('成员列表加载失败，请检查空间权限。');
      });
    return () => {
      active = false;
    };
  }, [slug, initialSpace, initialMembers, client]);
  const people = members.map(({ actor }) => ({
    value: actor.id,
    label: actor.name,
    sublabel: '@' + actor.handle,
    icon: <UserRound size={14} />,
  }));
  function close() {
    if (!saving && (!dirty || window.confirm('放弃尚未创建的任务？'))) onClose();
  }
  function addFiles(list: FileList) {
    if (!saving) setFiles((current) => [...current, ...Array.from(list)]);
  }
  async function create() {
    if (saving || !title.trim()) return;
    const labels = tags
      .split(/[,，、\n]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    if (labels.length > MAX_TAGS_COUNT || labels.some((tag) => tag.length > MAX_TAG_LENGTH)) {
      setError(`最多 ${MAX_TAGS_COUNT} 个标签，每个不超过 ${MAX_TAG_LENGTH} 字。`);
      return;
    }
    if (
      parentSeq &&
      (!/^\d+$/.test(parentSeq) || Number(parentSeq) < 1 || !Number.isSafeInteger(Number(parentSeq)))
    ) {
      setError('请输入有效的父任务编号');
      return;
    }
    setError('');
    setSaving(true);
    const ids: string[] = [];
    let submitted = false;
    try {
      for (const file of files) ids.push((await client.uploadAttachment(slug, file)).id);
      submitted = true;
      const { item } = await client.createItem(slug, {
        title: title.trim(),
        body,
        status,
        priority,
        tags: normalizeTags(labels),
        assignee_id: assignee || null,
        cue_to_id: status === 'cue' ? target || null : undefined,
        progress: status === 'cue' ? progress.trim() || null : undefined,
        parent_seq: parentSeq ? Number(parentSeq) : undefined,
        due_at: dueAtEndOfDay(due),
        attachment_ids: ids,
      });
      onCreated(slug, item, more);
      if (!more) {
        onClose();
        return;
      }
      setTitle('');
      setBody('');
      setFiles([]);
      setProgress('');
      setIteration((n) => n + 1);
      requestAnimationFrame(() => titleRef.current?.focus());
    } catch (err) {
      // 网络中断时创建结果可能未知，避免误删已关联的附件。
      if (!submitted || (err instanceof ApiClientError && err.status >= 400 && err.status < 500)) {
        await Promise.allSettled(ids.map((id) => client.deleteAttachment(id)));
      }
      setError(err instanceof ApiClientError ? err.message : '创建失败，请检查网络后重试');
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={'create-dialog ' + (expanded ? 'max-w-[1000px]' : 'max-w-[744px]')}
        data-expanded={expanded}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        onEscapeKeyDown={(e) => {
          if (document.querySelector('.mention-menu')) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if (
            !e.defaultPrevented &&
            !e.nativeEvent.isComposing &&
            (e.ctrlKey || e.metaKey) &&
            e.key === 'Enter'
          ) {
            e.preventDefault();
            void create();
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files.length) {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }
        }}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault();
            addFiles(e.clipboardData.files);
          }
        }}
      >
        <header className="create-head">
          <CustomSelect
            ariaLabel="所属空间"
            variant="ghost"
            value={slug}
            disabled={!!parent || saving || spaces.length < 2}
            options={spaces.map((s) => ({ value: s.slug, label: s.name }))}
            onChange={(next) => {
              if (next === slug) return;
              setSlug(next);
              setMembers([]);
              setAssignee(defaultAssignee ?? '');
              setTarget('');
              setParentSeq('');
              setError('');
            }}
          />
          <ChevronRight size={14} />
          <DialogTitle>{parent ? '新建子任务' : '新建任务'}</DialogTitle>
          <DialogDescription className="sr-only">
            只需填写标题。支持粘贴截图，使用 Ctrl 或 Command 加回车创建。
          </DialogDescription>
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-auto"
            aria-label={expanded ? '收起' : '展开'}
            title={expanded ? '收起' : '展开'}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="关闭"
            title="关闭"
            disabled={saving}
            onClick={close}
          >
            <X size={17} />
          </Button>
        </header>
        <div className="create-scroll">
          <div className="create-copy" key={iteration}>
            <Input
              ref={titleRef}
              aria-label="任务标题"
              className="create-title"
              placeholder="任务标题"
              maxLength={MAX_TITLE_LENGTH}
              value={title}
              disabled={saving}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void create();
                }
              }}
            />
            <MarkdownEditor
              members={members}
              value={body}
              onChange={setBody}
              aria-label="任务说明"
              placeholder="添加说明，支持 Markdown，输入 @ 提及成员…"
              rows={4}
              disabled={saving}
            />
            {status === 'cue' && (
              <div className="create-cue">
                <div className="flex items-center gap-2 mb-2">
                  <StatusIcon status="cue" />
                  待验收或决策
                  <CustomSelect
                    ariaLabel="Cue 接收人"
                    className="ml-auto max-w-[55%]"
                    value={target}
                    options={[{ value: '', label: '由我验收' }, ...people]}
                    onChange={setTarget}
                    disabled={saving}
                  />
                </div>
                <MarkdownEditor
                  compact
                  members={members}
                  rows={2}
                  value={progress}
                  onChange={setProgress}
                  aria-label="待确认事项"
                  placeholder="需要验收什么，或做出哪项决定？"
                  disabled={saving}
                />
              </div>
            )}
            {files.length > 0 && (
              <div className="flex gap-2 flex-wrap pt-3">
                {files.map((file, i) => (
                  <Button
                    key={i}
                    variant="secondary"
                    size="xs"
                    disabled={saving}
                    title={'移除 ' + file.name}
                    className="max-w-full"
                    onClick={() => setFiles(files.filter((_, n) => i !== n))}
                  >
                    <Paperclip size={13} />
                    <span className="truncate">{file.name}</span>
                    <X size={13} />
                  </Button>
                ))}
              </div>
            )}
          </div>
          <div className="create-fields">
            <div>
              <span>状态</span>
              <CustomSelect
                ariaLabel="状态"
                value={status}
                onChange={setStatus}
                disabled={saving}
                options={BOARD_COLUMNS.map((value) => ({
                  value,
                  label: STATUS_META[value].cnLabel,
                  icon: <StatusIcon status={value} />,
                }))}
              />
            </div>
            <div>
              <span>优先级</span>
              <CustomSelect
                ariaLabel="优先级"
                value={priority}
                disabled={saving}
                onChange={setPriority}
                options={ITEM_PRIORITIES.map((value) => ({
                  value,
                  label: ITEM_PRIORITY_META[value].shortLabel,
                  icon: <PriorityIcon priority={value} />,
                }))}
              />
            </div>
            <div>
              <span>负责人</span>
              <CustomSelect
                ariaLabel="负责人"
                value={assignee}
                disabled={saving}
                onChange={setAssignee}
                options={[{ value: '', label: '负责人', icon: <UserRound size={14} /> }, ...people]}
              />
            </div>
            <div>
              <span>截止日期</span>
              <div className="create-deadline" data-empty={!due}>
                <Input
                  aria-label="截止日期"
                  title="截止日期"
                  type="date"
                  value={due}
                  disabled={saving}
                  onChange={(e) => setDue(e.target.value)}
                />
              </div>
            </div>
            <div>
              <span>标签</span>
              <div className="relative">
                <Tag size={13} />
                <Input
                  aria-label="标签"
                  placeholder={expanded ? '用逗号分隔' : '标签'}
                  value={tags}
                  title="多个标签用逗号分隔"
                  disabled={saving}
                  onChange={(e) => setTags(e.target.value)}
                />
              </div>
            </div>
            <div>
              <span>父任务</span>
              <div className="relative">
                <ArrowUpRight size={14} />
                <Input
                  inputMode="numeric"
                  aria-label="父任务编号"
                  title="父任务编号"
                  placeholder="父任务编号"
                  value={parentSeq}
                  disabled={!!parent || saving}
                  onChange={(e) => setParentSeq(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-xs mx-5 mb-3 text-[var(--danger-color)]">
            {error}
          </p>
        )}
        <footer className="create-actions">
          <input
            type="file"
            multiple
            hidden
            ref={fileRef}
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="ghost"
            aria-label="添加附件"
            title="可拖入文件或粘贴截图"
            onClick={() => fileRef.current?.click()}
            disabled={saving}
          >
            <Paperclip size={15} />
            <span className="hidden sm:inline">添加附件</span>
          </Button>
          <label
            className="ml-auto flex items-center gap-2 cursor-pointer"
            title="保留属性，继续创建下一项"
          >
            <Switch checked={more} onCheckedChange={setMore} disabled={saving} />
            连续创建
          </label>
          <Button size="sm" variant="ghost" disabled={saving} onClick={close}>
            取消
          </Button>
          <Button
            size="sm"
            disabled={!title.trim() || saving}
            onClick={() => void create()}
            title="Ctrl / ⌘ + Enter"
          >
            {saving ? '正在创建…' : '创建任务'}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
