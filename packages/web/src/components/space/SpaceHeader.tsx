import {
  ITEM_PRIORITIES,
  type ItemPriority,
  type SpaceMember,
  type SpaceSummary,
} from '@cuedo/shared';
import {
  Columns3,
  Hash,
  ListTodo,
  Lock,
  Menu,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '../../lib/format.ts';

export type SpaceViewMode = 'list' | 'board';

export interface SpaceFilters {
  keyword: string;
  tag: string;
  assignee: string;
  priority: ItemPriority | '';
  includeCanceled: boolean;
}

export const EMPTY_FILTERS: SpaceFilters = {
  keyword: '',
  tag: '',
  assignee: '',
  priority: '',
  includeCanceled: false,
};

interface SpaceHeaderProps {
  space: SpaceSummary;
  members: SpaceMember[];
  availableTags: string[];
  viewMode: SpaceViewMode;
  filters: SpaceFilters;
  totalCount: number;
  onChangeViewMode: (mode: SpaceViewMode) => void;
  onChangeFilters: (next: SpaceFilters) => void;
  onOpenSpaceSettings: () => void;
  onOpenMobileSidebar: () => void;
}

/** Space 主区域顶栏：空间标题、Todo/看板视图一键切换、紧凑筛选条与空间设置入口 */
export function SpaceHeader({
  space,
  members,
  availableTags,
  viewMode,
  filters,
  totalCount,
  onChangeViewMode,
  onChangeFilters,
  onOpenSpaceSettings,
  onOpenMobileSidebar,
}: SpaceHeaderProps) {
  const isPrivate = space.member_count <= 1;
  const hasActiveFilters = Boolean(
    filters.keyword ||
      filters.tag ||
      filters.assignee ||
      filters.priority ||
      filters.includeCanceled,
  );

  return (
    <header
      className="shrink-0"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      {/* 第一行：Space 标题、视图切换器、空间设置 */}
      <div className="flex items-center justify-between gap-3 px-4 md:px-6 h-13">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden rounded-md p-1.5 cursor-pointer shrink-0"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="打开导航栏"
          >
            <Menu size={17} />
          </button>

          <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
            {isPrivate ? <Lock size={15} /> : <Hash size={15} />}
          </span>

          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1
              className="text-[15px] font-semibold tracking-tight truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {space.name}
            </h1>
            {space.description && (
              <span
                title={space.description}
                className="hidden lg:inline text-xs truncate max-w-[320px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {space.description}
              </span>
            )}
          </div>

          <span
            className="hidden sm:inline-block font-seq text-[11px] px-1.5 py-0.5 rounded shrink-0"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            {totalCount}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* 视图切换：Todo 列表 / 4 列看板 */}
          <div
            className="inline-flex items-center rounded-lg p-0.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => onChangeViewMode('list')}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: viewMode === 'list' ? 'var(--bg-surface)' : 'transparent',
                color: viewMode === 'list' ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: viewMode === 'list' ? 'var(--shadow-xs)' : 'none',
              }}
            >
              <ListTodo size={13} />
              <span className="hidden sm:inline">Todo 列表</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('board')}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: viewMode === 'board' ? 'var(--bg-surface)' : 'transparent',
                color: viewMode === 'board' ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: viewMode === 'board' ? 'var(--shadow-xs)' : 'none',
              }}
            >
              <Columns3 size={13} />
              <span className="hidden sm:inline">4 列看板</span>
            </button>
          </div>

          {/* 空间设置按钮 */}
          <button
            type="button"
            onClick={onOpenSpaceSettings}
            title="空间设置（成员 / 邀请 / Git 同步 / Webhook）"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-secondary)',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--bg-surface)';
              e.currentTarget.style.color = 'var(--text-secondary)';
            }}
          >
            <SlidersHorizontal size={13} />
            <span className="hidden sm:inline">空间设置</span>
          </button>
        </div>
      </div>

      {/* 第二行：紧凑筛选工具条 */}
      <div
        className="flex items-center flex-wrap gap-2 px-4 md:px-6 py-2"
        style={{ borderTop: '1px solid var(--border-subtle)' }}
      >
        {/* 关键词搜索 */}
        <div className="relative flex-1 min-w-[160px] max-w-[260px]">
          <Search
            size={13}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={filters.keyword}
            onChange={(e) => onChangeFilters({ ...filters, keyword: e.target.value })}
            placeholder="搜索标题或进展…"
            className="cuedo-input w-full pl-8 pr-7 py-1 text-xs"
          />
          {filters.keyword && (
            <button
              type="button"
              onClick={() => onChangeFilters({ ...filters, keyword: '' })}
              className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              aria-label="清除搜索"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {/* 负责人筛选 */}
        <select
          value={filters.assignee}
          onChange={(e) => onChangeFilters({ ...filters, assignee: e.target.value })}
          aria-label="按负责人筛选"
          className="cuedo-input px-2.5 py-1 text-xs cursor-pointer"
        >
          <option value="">全部负责人</option>
          <option value="unassigned">未指派</option>
          {members.map((m) => (
            <option key={m.actor_id} value={m.actor.handle}>
              {m.actor.name} (@{m.actor.handle})
            </option>
          ))}
        </select>

        {/* 优先级筛选 */}
        <select
          value={filters.priority}
          onChange={(e) =>
            onChangeFilters({
              ...filters,
              priority: e.target.value as ItemPriority | '',
            })
          }
          aria-label="按优先级筛选"
          className="cuedo-input px-2.5 py-1 text-xs cursor-pointer"
        >
          <option value="">全部优先级</option>
          {ITEM_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_META[p].label}
            </option>
          ))}
        </select>

        {/* 标签筛选 */}
        <select
          value={filters.tag}
          onChange={(e) => onChangeFilters({ ...filters, tag: e.target.value })}
          aria-label="按标签筛选"
          className="cuedo-input px-2.5 py-1 text-xs cursor-pointer"
        >
          <option value="">全部标签</option>
          {availableTags.map((t) => (
            <option key={t} value={t}>
              #{t}
            </option>
          ))}
        </select>

        {/* 显示已取消开关 */}
        <label
          className="inline-flex items-center gap-1.5 text-xs select-none cursor-pointer px-2 py-1 rounded-md"
          style={{ color: 'var(--text-secondary)' }}
        >
          <input
            type="checkbox"
            checked={filters.includeCanceled}
            onChange={(e) =>
              onChangeFilters({ ...filters, includeCanceled: e.target.checked })
            }
            className="rounded accent-current cursor-pointer"
          />
          <span>显示已取消</span>
        </label>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => onChangeFilters(EMPTY_FILTERS)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = 'var(--text-muted)';
            }}
          >
            <RotateCcw size={11} />
            <span>重置</span>
          </button>
        )}
      </div>
    </header>
  );
}
