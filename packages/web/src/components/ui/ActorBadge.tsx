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
 * - 人类：柔和微型圆头像 + 清晰名称
 * - Agent：极简双层微徽章（如 "Zed · CC"），精致克制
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
      <span className="text-[11.5px] select-none" style={{ color: 'var(--text-muted)' }}>
        {placeholder}
      </span>
    );
  }

  const display = formatActorDisplayName(actor, actorMap);
  const isAgent = actor.kind === 'agent';
  const avatarDim = size === 'xs' ? 'w-[17px] h-[17px] text-[9px]' : 'w-5 h-5 text-[10px]';

  if (isAgent) {
    return (
      <span
        title={`${display.ownerPrefix ? `${display.ownerPrefix} 的 Agent：` : 'Agent：'}${actor.name} (@${actor.handle})`}
        className={`inline-flex items-center gap-1 rounded-md select-none ${
          showHandle ? 'max-w-full' : 'max-w-[200px]'
        } ${size === 'xs' ? 'px-1.5 py-[2px] text-[11px]' : 'px-2 py-0.5 text-[12px]'}`}
        style={{
          backgroundColor: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
      >
        <Bot
          size={size === 'xs' ? 10.5 : 12}
          strokeWidth={1.9}
          className="shrink-0"
          style={{ color: 'var(--doing-color)' }}
        />
        <span className="truncate font-normal">
          {display.ownerPrefix && (
            <>
              <span style={{ color: 'var(--text-muted)' }}>{display.ownerPrefix}</span>
              <span className="mx-1" style={{ color: 'var(--text-muted)', opacity: 0.6 }}>
                ·
              </span>
            </>
          )}
          <span className="font-medium">{display.primary}</span>
        </span>
        {showHandle && (
          <span className="font-seq text-[10.5px] shrink-0" style={{ color: 'var(--text-muted)' }}>
            @{actor.handle}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      title={`${actor.name} (@${actor.handle})`}
      className={`inline-flex items-center gap-1.5 select-none ${
        showHandle ? 'max-w-full' : 'max-w-[180px]'
      } ${size === 'xs' ? 'text-[11.5px]' : 'text-[12.5px]'}`}
      style={{ color: 'var(--text-secondary)' }}
    >
      <span
        className={`inline-flex items-center justify-center rounded-full font-medium shrink-0 ${avatarDim}`}
        style={{
          backgroundColor: 'var(--bg-subtle)',
          color: 'var(--text-secondary)',
          border: '1px solid var(--border-default)',
        }}
      >
        {getActorInitials(actor.name)}
      </span>
      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
        {display.primary}
      </span>
      {showHandle && (
        <span className="font-seq text-[11px] shrink-0" style={{ color: 'var(--text-muted)' }}>
          @{actor.handle}
        </span>
      )}
    </span>
  );
}
