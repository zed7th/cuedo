import type { SpaceMember } from '@cuedo/shared';
import { ArrowUpRight, Search, Sparkles } from 'lucide-react';

interface SpaceEmptyStateProps {
  /** 是否因筛选条件过滤后为空 */
  isFiltered: boolean;
  members?: SpaceMember[];
  onResetFilters?: () => void;
  onSelectExample?: (text: string) => void;
}

/**
 * Space 精致空态（Zero-State）
 * - 列表与看板共用，彻底杜绝空看板展示 4 个重复虚线框
 * - 提供 3 个柔和可点击示例输入胶囊，一点即填入底部万能输入框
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
        <div
          className="mx-auto w-10 h-10 rounded-xl flex items-center justify-center mb-4"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
          }}
        >
          <Search size={16} strokeWidth={1.75} />
        </div>
        <h3
          className="text-[14.5px] font-medium tracking-[-0.015em]"
          style={{ color: 'var(--text-primary)' }}
        >
          没有符合条件的任务
        </h3>
        <p className="text-[12.5px] mt-1.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          尝试调整关键词或筛选组合，或一键清空当前筛选。
        </p>
        {onResetFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="cuedo-btn-secondary mt-4 inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px]"
          >
            清除筛选条件
          </button>
        )}
      </div>
    );
  }

  // 若空间里存在外部 Agent，首条示例自然示范 @指派
  const agentMember = members.find((m) => m.actor.kind === 'agent');
  const examples = [
    agentMember
      ? `让 @${agentMember.actor.handle} 排查登录超时问题 #bug`
      : '整理本周核心迭代清单并拆分子任务',
    '紧急：修复移动端页面滚动卡顿 #性能',
    '补充接口文档与示例，周五前完成',
  ];

  return (
    <div className="max-w-[560px] mx-auto pt-[13vh] pb-36 px-4 text-center animate-fade-up">
      {/* 极简克制线性徽标 */}
      <div
        className="mx-auto w-11 h-11 rounded-2xl flex items-center justify-center mb-5"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <Sparkles size={18} strokeWidth={1.6} />
      </div>

      <h3
        className="text-[15.5px] font-medium tracking-[-0.018em]"
        style={{ color: 'var(--text-primary)' }}
      >
        此刻清净无事
      </h3>

      <p
        className="text-[13px] mt-1.5 leading-relaxed"
        style={{ color: 'var(--text-muted)' }}
      >
        在下方随口说一句，或直接 <span className="font-seq text-[12px]">Cmd+V</span> 贴图建单
      </p>

      {/* 3 个柔和可点击示例输入胶囊 */}
      {onSelectExample && (
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          {examples.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => onSelectExample(sample)}
              className="group inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] transition-all cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-default)',
                color: 'var(--text-secondary)',
                boxShadow: 'var(--shadow-xs)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-strong)';
                e.currentTarget.style.color = 'var(--text-primary)';
                e.currentTarget.style.backgroundColor = 'var(--bg-subtle)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'var(--border-default)';
                e.currentTarget.style.color = 'var(--text-secondary)';
                e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
              }}
            >
              <span>{sample}</span>
              <ArrowUpRight
                size={12}
                className="opacity-45 group-hover:opacity-100 transition-opacity shrink-0"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
