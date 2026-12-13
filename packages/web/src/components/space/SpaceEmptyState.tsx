import type { SpaceMember } from '@cuedo/shared';
import { ArrowUpRight, Search, Sparkles } from 'lucide-react';
import { Button } from '../ui/button.tsx';
import { Kbd } from '../ui/kbd.tsx';

interface SpaceEmptyStateProps {
  /** 是否因筛选条件过滤后为空 */
  isFiltered: boolean;
  members?: SpaceMember[];
  onResetFilters?: () => void;
  onSelectExample?: (text: string) => void;
}

/**
 * Space 精致空态（Linear Light-First Zero-State）
 * - 列表与看板共用，彻底杜绝空看板展示 4 个重复虚线框
 * - 提供 3 个柔和微浮起示例输入胶囊，一点即填入底部万能输入框
 */
export function SpaceEmptyState({
  isFiltered,
  members = [],
  onResetFilters,
  onSelectExample,
}: SpaceEmptyStateProps) {
  if (isFiltered) {
    return (
      <div className="max-w-[460px] mx-auto pt-24 pb-32 px-4 text-center animate-fade-up">
        <div className="mx-auto size-10 rounded-xl flex items-center justify-center mb-4 bg-[var(--surface-card)] border border-[var(--border-default)] shadow-[var(--shadow-xs)] text-[var(--text-muted)]">
          <Search size={16} strokeWidth={1.75} />
        </div>
        <h3 className="text-[14.5px] font-medium tracking-[-0.015em] text-[var(--text-primary)]">
          没有符合条件的任务
        </h3>
        <p className="text-[12.5px] mt-1.5 leading-relaxed text-[var(--text-muted)]">
          尝试调整关键词或筛选组合，或一键清空当前筛选。
        </p>
        {onResetFilters && (
          <Button variant="secondary" size="sm" onClick={onResetFilters} className="mt-4">
            清除筛选条件
          </Button>
        )}
      </div>
    );
  }

  // 若空间里存在外部 Agent，首条示例自然示范 @指派，并包含 1 条 P1 分级示例
  const agentMember = members.find((m) => m.actor.kind === 'agent');
  const examples = [
    agentMember
      ? `让 @${agentMember.actor.handle} 排查登录超时问题 #bug`
      : '整理本周核心迭代清单并拆分子任务',
    'P1 高优：修复移动端列表滚动卡顿 #性能',
    '补充接口文档与示例，周五前完成',
  ];

  return (
    <div className="max-w-[560px] mx-auto pt-[14vh] pb-36 px-4 text-center animate-fade-up">
      {/* 极简克制 L2 微浮徽标 */}
      <div className="mx-auto size-11 rounded-2xl flex items-center justify-center mb-5 bg-[var(--surface-card)] shadow-[var(--shadow-card)] text-[var(--text-muted)]">
        <Sparkles size={18} strokeWidth={1.65} />
      </div>

      <h3 className="text-[15.5px] font-medium tracking-[-0.018em] text-[var(--text-primary)]">
        此刻清净无事
      </h3>

      <p className="text-[13px] mt-2 leading-relaxed text-[var(--text-muted)] inline-flex items-center justify-center flex-wrap gap-1">
        <span>在下方随口说一句，或直接</span>
        <Kbd className="text-[10.5px]">⌘V</Kbd>
        <span>贴图建单</span>
      </p>

      {/* 3 个柔和 L2 浮起示例输入胶囊 */}
      {onSelectExample && (
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          {examples.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => onSelectExample(sample)}
              className="linear-card group inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring-focus)]"
            >
              <span>{sample}</span>
              <ArrowUpRight
                size={12}
                className="opacity-45 group-hover:opacity-100 group-hover:text-[var(--indigo-accent)] transition-all shrink-0"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
