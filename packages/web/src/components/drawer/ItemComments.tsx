import { useEffect, useState } from 'react';
import { MAX_COMMENT_LENGTH, type SpaceMember, type ItemComment } from '@cuedo/shared';
import { Trash2 } from 'lucide-react';
import { api, ApiClientError } from '@/lib/api';
import { formatRelativeTime } from '@/lib/format';
import { Button } from '../ui/button';
import { MarkdownView } from '../ui/MarkdownView';
import { MarkdownEditor } from '../ui/MarkdownEditor';

interface Props {
  spaceKey: string;
  seq: number;
  currentActorId: string;
  members: SpaceMember[];
  revision: number;
}

export function ItemComments({ spaceKey, seq, currentActorId, members, revision }: Props) {
  const [comments, setComments] = useState<ItemComment[]>([]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    api
      .listComments(spaceKey, seq)
      .then((result) => {
        if (active) {
          setComments(result.comments);
          setLoadError(false);
        }
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [spaceKey, seq, revision, reload]);

  async function submit(remove?: ItemComment) {
    if (busy || (!remove && !body.trim())) return;
    if (remove && !window.confirm('删除这条评论？已发出的通知不会撤回。')) return;
    setBusy(true);
    setError('');
    try {
      if (remove) {
        await api.deleteComment(spaceKey, seq, remove.id);
        setComments((list) => list.filter((c) => c.id !== remove.id));
      } else {
        const { comment } = await api.comment(spaceKey, seq, { body: body.trim() });
        setComments((list) => (list.some((c) => c.id === comment.id) ? list : [...list, comment]));
        setBody('');
      }
      setReload((n) => n + 1);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : '评论操作失败，请重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="item-comments">
      <h3>
        评论 <span className="text-[var(--text-muted)] font-normal">{comments.length || ''}</span>
      </h3>
      {loadError && (
        <p role="alert">
          评论加载失败{' '}
          <Button variant="ghost" size="xs" onClick={() => setReload((n) => n + 1)}>
            重试
          </Button>
        </p>
      )}
      {comments.map((c) => (
        <article key={c.id}>
          <div className="flex items-center flex-wrap gap-2 text-xs text-[var(--text-muted)]">
            <strong className="text-[var(--text-primary)]">{c.actor.name}</strong>
            <span>@{c.actor.handle}</span>
            <time dateTime={c.created_at} title={new Date(c.created_at).toLocaleString()}>
              {formatRelativeTime(c.created_at)}
            </time>
            {c.actor.id === currentActorId && (
              <Button
                size="icon-xs"
                variant="ghost"
                className="ml-auto"
                aria-label="删除评论"
                title="删除评论"
                disabled={busy}
                onClick={() => void submit(c)}
              >
                <Trash2 size={13} />
              </Button>
            )}
          </div>
          <MarkdownView content={c.body} />
        </article>
      ))}
      <MarkdownEditor
        compact
        members={members}
        value={body}
        onChange={setBody}
        aria-label="评论内容"
        maxLength={MAX_COMMENT_LENGTH}
        disabled={busy}
        placeholder="写评论，输入 @ 提及成员…"
        onSave={() => void submit()}
      />
      <div className="flex items-center gap-2 mt-2">
        <span className="text-xs text-[var(--text-muted)]">
          {body.length > MAX_COMMENT_LENGTH - 250
            ? body.length + ' / ' + MAX_COMMENT_LENGTH
            : null}
        </span>
        <Button
          className="ml-auto"
          title="Ctrl / ⌘ + Enter 发送"
          size="sm"
          disabled={busy || !body.trim()}
          onClick={() => void submit()}
        >
          发送
        </Button>
      </div>
      {error && (
        <p className="text-xs text-[var(--danger-color)]" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
