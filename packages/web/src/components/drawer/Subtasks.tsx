import { useEffect, useState } from 'react';
import { type ItemWithRelations } from '@cuedo/shared';
import { api } from '@/lib/api';
import { AddIcon } from '../ui/WorkspaceIcons';
import { Button } from '../ui/button';
import { StatusIcon } from '../ui/StatusBadge';

interface Props {
  spaceKey: string;
  seq: number;
  refreshToken: number;
  onSelect?: (seq: number) => void;
  onCreate?: () => void;
}

export function Subtasks({ spaceKey, seq, refreshToken, onSelect, onCreate }: Props) {
  const [error, setError] = useState('');
  const [children, setChildren] = useState<ItemWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [revision, refresh] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      const list: ItemWithRelations[] = [];
      do {
        const result = await api.listItems(spaceKey, {
          parent_seq: seq,
          include_canceled: true,
          limit: 200,
          offset: list.length,
        });
        if (!active) return;
        list.push(...result.items);
        if (!result.items.length || list.length >= result.total) break;
      } while (active);
      setChildren(list);
    }
    setLoading(true);
    setError('');
    load()
      .catch(() => {
        if (active) setError('子任务加载失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [spaceKey, seq, refreshToken, revision]);

  return (
    <section className="space-y-2">
      <h3>
        子任务{' '}
        {children.length > 0 && (
          <span className="text-xs text-[var(--text-muted)]">
            {' '}
            · 已完成 {children.filter((t) => t.status === 'done').length} / {children.length}
          </span>
        )}
      </h3>
      {children.map((child) => (
        <button
          key={child.id}
          type="button"
          className="flex w-full min-w-0 items-center gap-2 rounded-md text-left p-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
          onClick={() => onSelect?.(child.seq)}
        >
          <StatusIcon status={child.status} />
          <span className="font-seq text-xs text-[var(--text-muted)]">{child.seq}</span>
          <span className="truncate">{child.title}</span>
        </button>
      ))}
      {loading && <p role="status">正在加载子任务…</p>}
      {error && (
        <p role="alert" className="text-[var(--danger-color)]">
          {error}{' '}
          <Button variant="ghost" size="xs" onClick={() => refresh((n) => n + 1)}>
            重新加载
          </Button>
        </p>
      )}
      <Button size="sm" variant="ghost" onClick={onCreate}>
        <AddIcon size={14} />
        添加子任务
      </Button>
    </section>
  );
}
