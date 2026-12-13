import type { ActorSummary, SpaceMember } from '@cuedo/shared';
import { Bot, Check, UserRound } from 'lucide-react';
import { formatActorDisplayName, getActorInitials } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu.tsx';

interface ActorBadgeProps {
  actor: ActorSummary | null | undefined;
  actorMap?: Map<string, ActorSummary>;
  size?: 'xs' | 'sm';
  showHandle?: boolean;
  placeholder?: string;
}

/**
 * 人机同构参与者徽章
 * - 人类：柔和冷雾圆头像 + 温润冷石墨名称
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
      <span className="text-[11.5px] select-none text-[var(--text-muted)]">
        {placeholder}
      </span>
    );
  }

  const display = formatActorDisplayName(actor, actorMap);
  const isAgent = actor.kind === 'agent';
  const avatarDim = size === 'xs' ? 'size-[17px] text-[9px]' : 'size-5 text-[10px]';

  if (isAgent) {
    return (
      <span
        title={`${display.ownerPrefix ? `${display.ownerPrefix} 的 Agent：` : 'Agent：'}${actor.name} (@${actor.handle})`}
        className={cn(
          'inline-flex items-center gap-1 rounded-md select-none bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] min-w-0',
          showHandle ? 'max-w-full' : 'max-w-[200px]',
          size === 'xs' ? 'px-1.5 py-[2px] text-[11px]' : 'px-2 py-0.5 text-[12px]',
        )}
      >
        <Bot
          size={size === 'xs' ? 10.5 : 12}
          strokeWidth={1.9}
          className="shrink-0 text-[var(--doing-color)]"
        />
        <span className="truncate font-normal">
          {display.ownerPrefix && (
            <>
              <span className="text-[var(--text-muted)]">{display.ownerPrefix}</span>
              <span className="mx-1 text-[var(--text-muted)]/60">·</span>
            </>
          )}
          <span className="font-medium">{display.primary}</span>
        </span>
        {showHandle && (
          <span className="font-seq text-[10.5px] shrink-0 text-[var(--text-muted)]">
            @{actor.handle}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      title={`${actor.name} (@${actor.handle})`}
      className={cn(
        'inline-flex items-center gap-1.5 select-none text-[var(--text-secondary)] min-w-0',
        showHandle ? 'max-w-full' : 'max-w-[180px]',
        size === 'xs' ? 'text-[11.5px]' : 'text-[12.5px]',
      )}
    >
      <span
        className={cn(
          'inline-flex items-center justify-center rounded-full font-medium shrink-0',
          'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)]',
          avatarDim,
        )}
      >
        {getActorInitials(actor.name)}
      </span>
      <span className="truncate text-[var(--text-secondary)]">{display.primary}</span>
      {showHandle && (
        <span className="font-seq text-[11px] shrink-0 text-[var(--text-muted)]">
          @{actor.handle}
        </span>
      )}
    </span>
  );
}

interface AssigneeQuickPickerProps {
  assignee: ActorSummary | null | undefined;
  members: SpaceMember[];
  actorMap?: Map<string, ActorSummary>;
  onSelect: (nextActorId: string | null) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * 表格行内 1 秒直改负责人快选器（shadcn DropdownMenu + Portal）
 * - 支持切换空间内任意成员或 Agent（保留 Zed · CC 双徽章），以及一键置为「未指派」
 * - 严格阻止事件冒泡，绝不误触行点击打开右侧抽屉
 */
export function AssigneeQuickPicker({
  assignee,
  members,
  actorMap,
  onSelect,
  disabled = false,
  className,
}: AssigneeQuickPickerProps) {
  const currentId = assignee?.id ?? null;

  // 若当前负责人已不在空间成员列表中，仍保留在候选顶部防止状态丢失
  const optionActors: ActorSummary[] = (() => {
    const list = members.map((m) => m.actor);
    if (assignee && !list.some((a) => a.id === assignee.id)) {
      return [assignee, ...list];
    }
    return list;
  })();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={assignee ? `修改负责人，当前：${assignee.name}` : '指派负责人'}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            'group/assignee inline-flex items-center w-full max-w-full h-[28px] px-1.5 -ml-1.5 rounded-md text-left transition-colors cursor-pointer min-w-0',
            'hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]',
            'focus-visible:outline-none focus-visible:ring-[2px] focus-visible:ring-[var(--ring-focus)]',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            className,
          )}
        >
          {assignee ? (
            <ActorBadge actor={assignee} actorMap={actorMap} size="xs" />
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)] group-hover/assignee:text-[var(--text-secondary)] transition-colors select-none">
              <span className="inline-flex items-center justify-center size-[17px] rounded-full border border-dashed border-[var(--border-strong)]/70 shrink-0">
                <UserRound size={9.5} strokeWidth={1.8} />
              </span>
              <span className="truncate">未指派</span>
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        className="w-[236px] max-h-[300px] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenuLabel>指派负责人</DropdownMenuLabel>
        <DropdownMenuItem
          onSelect={() => {
            if (currentId !== null) onSelect(null);
          }}
          className={cn(
            currentId === null && 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium',
          )}
        >
          <span className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
            <span className="inline-flex items-center justify-center size-[18px] rounded-full border border-dashed border-[var(--border-strong)]">
              <UserRound size={10} />
            </span>
            <span>未指派</span>
          </span>
          {currentId === null && <Check size={12.5} className="shrink-0 text-[var(--text-primary)]" />}
        </DropdownMenuItem>

        {optionActors.length > 0 && <DropdownMenuSeparator />}

        {optionActors.map((actor) => {
          const active = currentId === actor.id;
          const display = formatActorDisplayName(actor, actorMap);
          const isAgent = actor.kind === 'agent';
          return (
            <DropdownMenuItem
              key={actor.id}
              onSelect={() => {
                if (actor.id !== currentId) onSelect(actor.id);
              }}
              className={cn(
                active && 'bg-[var(--bg-hover)] text-[var(--text-primary)]',
              )}
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                {isAgent ? (
                  <span className="inline-flex items-center justify-center size-[18px] rounded-md bg-[var(--doing-bg)] text-[var(--doing-color)] shrink-0">
                    <Bot size={11} strokeWidth={1.9} />
                  </span>
                ) : (
                  <span className="inline-flex items-center justify-center size-[18px] rounded-full text-[9.5px] font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-default)] shrink-0">
                    {getActorInitials(actor.name)}
                  </span>
                )}
                <span className="flex flex-col min-w-0 leading-tight">
                  <span className="truncate text-[12px] text-[var(--text-primary)]">
                    {display.ownerPrefix ? (
                      <>
                        <span className="text-[var(--text-muted)]">{display.ownerPrefix}</span>
                        <span className="mx-1 text-[var(--text-muted)]/60">·</span>
                        <span className="font-medium">{display.primary}</span>
                      </>
                    ) : (
                      <span className={cn(active && 'font-medium')}>{display.primary}</span>
                    )}
                  </span>
                  <span className="font-seq text-[10.5px] text-[var(--text-muted)] truncate">
                    @{actor.handle}
                  </span>
                </span>
              </span>
              {active && <Check size={12.5} className="shrink-0 text-[var(--text-primary)]" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
