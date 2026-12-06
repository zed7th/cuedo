import type { ActorSummary } from '@cuedo/shared';
import { Bot } from 'lucide-react';
import { formatActorDisplayName, getActorInitials } from '../../lib/format.ts';

interface ActorBadgeProps {
  actor: ActorSummary | null | undefined;
  actorMap?: Map<string, ActorSummary>;
  size?: 'xs' | 'sm';
  showHandle?: boolean;
  placeholder?: string;
}

/**
 * 人机同构参与者徽章
 * - 人类：清爽圆头像 + 名称
 * - Agent：带归属主人的双徽章样式（如 "Zed · CC"）与极简 Bot 图标
 */
export function ActorBadge({
  actor,
  actorMap,
  size = 'sm',
  showHandle = false,
  placeholder,
}: ActorBadgeProps) {
  if (!actor) {
    if (!placeholder) return null;
    return (
      <span className="text-xs select-none" style={{ color: 'var(--text-muted)' }}>
        {placeholder}
      </span>
    );
  }

  const display = formatActorDisplayName(actor, actorMap);
  const isAgent = actor.kind === 'agent';
  const avatarDim = size === 'xs' ? 'w-4 h-4 text-[9px]' : 'w-5 h-5 text-[10px]';

  if (isAgent) {
    return (
      <span
        title={`${display.ownerPrefix ? `${display.ownerPrefix} 的 Agent：` : 'Agent：'}${actor.name} (@${actor.handle})`}
        className={`inline-flex items-center gap-1 rounded-md font-medium select-none max-w-[180px] ${
          size === 'xs' ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
        }`}
        style={{
          backgroundColor: 'var(--bg-subtle)',
          border: '1px solid var(--border-default)',
          color: 'var(--text-primary)',
        }}
      >
        <Bot size={size === 'xs' ? 11 : 12} className="shrink-0" style={{ color: 'var(--doing-color)' }} />
        <span className="truncate">
          {display.ownerPrefix && (
            <>
              <span style={{ color: 'var(--text-muted)' }}>{display.ownerPrefix}</span>
              <span className="mx-1" style={{ color: 'var(--border-strong)' }}>
                ·
              </span>
            </>
          )}
          <span>{display.primary}</span>
        </span>
        {showHandle && (
          <span className="font-seq text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
            @{actor.handle}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      title={`${actor.name} (@${actor.handle})`}
      className={`inline-flex items-center gap-1.5 select-none max-w-[160px] ${
        size === 'xs' ? 'text-[11px]' : 'text-xs'
      }`}
      style={{ color: 'var(--text-secondary)' }}
    >
      <span
        className={`inline-flex items-center justify-center rounded-full font-semibold shrink-0 ${avatarDim}`}
        style={{
          backgroundColor: 'var(--bg-active)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-default)',
        }}
      >
        {getActorInitials(actor.name)}
      </span>
      <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
        {display.primary}
      </span>
      {showHandle && (
        <span className="font-seq text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
          @{actor.handle}
        </span>
      )}
    </span>
  );
}
