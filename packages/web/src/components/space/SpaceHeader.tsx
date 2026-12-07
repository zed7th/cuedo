import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ITEM_PRIORITIES,
  type ItemPriority,
  type SpaceMember,
  type SpaceSummary,
} from '@cuedo/shared';
import {
  Bot,
  Columns3,
  Hash,
  ListFilter,
  ListTodo,
  Lock,
  Menu,
  MoreHorizontal,
  Search,
  User,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '../../lib/format.ts';
import { CustomCheckbox } from '../ui/CustomCheckbox.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';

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

/**
 * Space 极简 52px 单行顶栏（对标 Linear / Things 3）
 * - 左侧：干净空间标题与极轻计数
 * - 右侧：可展开搜索胶囊、自定义 Popover 筛选按钮、分段视图切换（列表/看板）、极简 ··· 设置入口
 * - 平时 0 筛选横条占位；仅在有激活筛选条件时于下方浮现精致小 Filter Pill
 */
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
  const [searchOpen, setSearchOpen] = useState(Boolean(filters.keyword));
  const [filterOpen, setFilterOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterPopoverRef = useRef<HTMLDivElement>(null);

  const isPrivate = space.member_count <= 1;

  // 同步外部清空筛选时收起搜索框
  useEffect(() => {
    if (filters.keyword) setSearchOpen(true);
  }, [filters.keyword]);

  // 打开搜索时自动聚焦
  useEffect(() => {
    if (searchOpen) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  // 点击外部或按 Esc 关闭筛选 Popover（放行 Portal 下拉菜单内点击）
  useEffect(() => {
    if (!filterOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('[data-cuedo-portal-menu]')) return;
      if (filterPopoverRef.current && !filterPopoverRef.current.contains(target as Node)) {
        setFilterOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [filterOpen]);

  const activeFilterCount =
    (filters.assignee ? 1 : 0) +
    (filters.priority ? 1 : 0) +
    (filters.tag ? 1 : 0) +
    (filters.includeCanceled ? 1 : 0);

  const hasAnyFilter = Boolean(filters.keyword) || activeFilterCount > 0;

  // 构建自定义下拉选项
  const assigneeOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: '全部负责人' },
      { value: 'unassigned', label: '未指派' },
      ...members.map((m) => ({
        value: m.actor.handle,
        label: m.actor.name,
        sublabel: `@${m.actor.handle}`,
        icon:
          m.actor.kind === 'agent' ? (
            <Bot size={12} style={{ color: 'var(--doing-color)' }} />
          ) : (
            <User size={12} style={{ color: 'var(--text-muted)' }} />
          ),
      })),
    ],
    [members],
  );

  const priorityOptions: SelectOption<ItemPriority | ''>[] = useMemo(
    () => [
      { value: '', label: '全部优先级' },
      ...ITEM_PRIORITIES.map((p) => ({
        value: p,
        label: PRIORITY_META[p].label,
        icon: (
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor:
                p === 'urgent'
                  ? 'var(--urgent-color)'
                  : p === 'low'
                    ? 'var(--text-muted)'
                    : 'var(--text-secondary)',
            }}
          />
        ),
      })),
    ],
    [],
  );

  const tagOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: '全部标签' },
      ...availableTags.map((t) => ({
        value: t,
        label: `#${t}`,
      })),
    ],
    [availableTags],
  );

  const assigneeLabel = useMemo(() => {
    if (!filters.assignee) return '';
    if (filters.assignee === 'unassigned') return '未指派';
    const found = members.find((m) => m.actor.handle === filters.assignee);
    return found ? found.actor.name : `@${filters.assignee}`;
  }, [filters.assignee, members]);

  return (
    <header
      className="shrink-0 z-20"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      {/* 唯一一行极简 52px Header */}
      <div className="flex items-center justify-between gap-3 px-4 md:px-6 h-[52px]">
        {/* 左侧：干净标题与极轻计数 */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            className="md:hidden cuedo-icon-btn w-7 h-7 shrink-0"
            aria-label="打开导航栏"
          >
            <Menu size={16} />
          </button>

          <span className="shrink-0" style={{ color: 'var(--text-muted)' }}>
            {isPrivate ? <Lock size={13.5} strokeWidth={1.8} /> : <Hash size={14} strokeWidth={1.8} />}
          </span>

          <h1
            className="text-[14px] font-medium tracking-[-0.015em] truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            {space.name}
          </h1>

          {totalCount > 0 && (
            <span
              className="font-seq text-[12px] shrink-0 select-none"
              style={{ color: 'var(--text-muted)' }}
            >
              {totalCount}
            </span>
          )}
        </div>

        {/* 右侧：精致搜索胶囊 + 自定义筛选 Popover + 分段视图切换 + 克制设置图标 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* 可展开极简搜索胶囊 */}
          {searchOpen ? (
            <div
              className="relative flex items-center h-7 w-[170px] sm:w-[206px] rounded-[7px] transition-all"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-default)',
              }}
            >
              <Search
                size={12.5}
                className="absolute left-2.5 pointer-events-none"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                ref={searchInputRef}
                type="text"
                value={filters.keyword}
                onChange={(e) => onChangeFilters({ ...filters, keyword: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    onChangeFilters({ ...filters, keyword: '' });
                    setSearchOpen(false);
                  }
                }}
                onBlur={() => {
                  if (!filters.keyword.trim()) setSearchOpen(false);
                }}
                placeholder="搜索任务…"
                className="w-full h-full bg-transparent border-0 outline-none pl-7 pr-6 text-[12px]"
                style={{ color: 'var(--text-primary)' }}
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChangeFilters({ ...filters, keyword: '' });
                  setSearchOpen(false);
                }}
                aria-label="关闭搜索"
                className="absolute right-1.5 p-0.5 rounded cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={11.5} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title="搜索当前空间"
              aria-label="搜索当前空间"
              className="cuedo-icon-btn w-7 h-7"
            >
              <Search size={14} strokeWidth={1.85} />
            </button>
          )}

          {/* 自定义 Popover 筛选按钮 */}
          <div ref={filterPopoverRef} className="relative">
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              title="筛选任务"
              className="h-7 inline-flex items-center gap-1.5 rounded-[7px] px-2 text-[12px] font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor:
                  filterOpen || activeFilterCount > 0 ? 'var(--bg-hover)' : 'transparent',
                color:
                  filterOpen || activeFilterCount > 0
                    ? 'var(--text-primary)'
                    : 'var(--text-secondary)',
                border:
                  activeFilterCount > 0
                    ? '1px solid var(--border-default)'
                    : '1px solid transparent',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                if (!filterOpen && activeFilterCount === 0) {
                  e.currentTarget.style.backgroundColor = 'transparent';
                  e.currentTarget.style.color = 'var(--text-secondary)';
                }
              }}
            >
              <ListFilter size={13.5} strokeWidth={1.85} />
              <span className="hidden sm:inline">筛选</span>
              {activeFilterCount > 0 && (
                <span
                  className="font-seq text-[10px] font-medium w-4 h-4 rounded-full inline-flex items-center justify-center leading-none"
                  style={{
                    backgroundColor: 'var(--accent-bg)',
                    color: 'var(--accent-fg)',
                  }}
                >
                  {activeFilterCount}
                </span>
              )}
            </button>

            {filterOpen && (
              <div
                className="absolute right-0 top-full mt-2 z-50 w-[268px] rounded-xl p-3.5 space-y-3 animate-popover-in"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-default)',
                  boxShadow: 'var(--shadow-md)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-[11.5px] font-medium"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    筛选条件
                  </span>
                  {hasAnyFilter && (
                    <button
                      type="button"
                      onClick={() => onChangeFilters(EMPTY_FILTERS)}
                      className="text-[11px] cursor-pointer transition-colors"
                      style={{ color: 'var(--text-muted)' }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = 'var(--text-primary)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = 'var(--text-muted)';
                      }}
                    >
                      重置全部
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      负责人
                    </div>
                    <CustomSelect
                      value={filters.assignee}
                      options={assigneeOptions}
                      onChange={(val) => onChangeFilters({ ...filters, assignee: val })}
                      ariaLabel="按负责人筛选"
                    />
                  </div>

                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      优先级
                    </div>
                    <CustomSelect
                      value={filters.priority}
                      options={priorityOptions}
                      onChange={(val) => onChangeFilters({ ...filters, priority: val })}
                      ariaLabel="按优先级筛选"
                    />
                  </div>

                  <div>
                    <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                      标签
                    </div>
                    <CustomSelect
                      value={filters.tag}
                      options={tagOptions}
                      onChange={(val) => onChangeFilters({ ...filters, tag: val })}
                      ariaLabel="按标签筛选"
                    />
                  </div>
                </div>

                <div
                  className="pt-2.5"
                  style={{ borderTop: '1px solid var(--border-subtle)' }}
                >
                  <CustomCheckbox
                    checked={filters.includeCanceled}
                    onChange={(checked) =>
                      onChangeFilters({ ...filters, includeCanceled: checked })
                    }
                    label="显示已取消的任务"
                  />
                </div>
              </div>
            )}
          </div>

          <span
            className="hidden sm:block h-3.5 w-px mx-1"
            style={{ backgroundColor: 'var(--border-subtle)' }}
          />

          {/* 精致分段视图切换（列表 / 看板） */}
          <div
            className="inline-flex items-center h-7 rounded-[7px] p-[2px] text-[12px]"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => onChangeViewMode('list')}
              className="h-full inline-flex items-center gap-1.5 rounded-[5px] px-2.5 font-medium transition-all cursor-pointer"
              style={{
                backgroundColor: viewMode === 'list' ? 'var(--bg-surface)' : 'transparent',
                color: viewMode === 'list' ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: viewMode === 'list' ? 'var(--shadow-xs)' : 'none',
              }}
            >
              <ListTodo size={12.5} strokeWidth={1.9} />
              <span className="hidden sm:inline">列表</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeViewMode('board')}
              className="h-full inline-flex items-center gap-1.5 rounded-[5px] px-2.5 font-medium transition-all cursor-pointer"
              style={{
                backgroundColor: viewMode === 'board' ? 'var(--bg-surface)' : 'transparent',
                color: viewMode === 'board' ? 'var(--text-primary)' : 'var(--text-muted)',
                boxShadow: viewMode === 'board' ? 'var(--shadow-xs)' : 'none',
              }}
            >
              <Columns3 size={12.5} strokeWidth={1.9} />
              <span className="hidden sm:inline">看板</span>
            </button>
          </div>

          {/* 克制的 ··· 空间设置图标 */}
          <button
            type="button"
            onClick={onOpenSpaceSettings}
            title="空间设置（成员 / 邀请 / Git 同步 / Webhook）"
            aria-label="空间设置"
            className="cuedo-icon-btn w-7 h-7"
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      </div>

      {/* 仅当有激活筛选条件时按需浮现精致小 Filter Pill，平时 0 占位 */}
      {hasAnyFilter && (
        <div
          className="flex items-center flex-wrap gap-1.5 px-4 md:px-6 py-1.5 text-[11.5px]"
          style={{
            backgroundColor: 'var(--bg-canvas)',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          {filters.keyword && (
            <FilterPill
              label={`搜索：${filters.keyword}`}
              onRemove={() => {
                onChangeFilters({ ...filters, keyword: '' });
                setSearchOpen(false);
              }}
            />
          )}
          {filters.assignee && (
            <FilterPill
              label={`负责人：${assigneeLabel}`}
              onRemove={() => onChangeFilters({ ...filters, assignee: '' })}
            />
          )}
          {filters.priority && (
            <FilterPill
              label={`优先级：${PRIORITY_META[filters.priority].label}`}
              onRemove={() => onChangeFilters({ ...filters, priority: '' })}
            />
          )}
          {filters.tag && (
            <FilterPill
              label={`标签：#${filters.tag}`}
              onRemove={() => onChangeFilters({ ...filters, tag: '' })}
            />
          )}
          {filters.includeCanceled && (
            <FilterPill
              label="包含已取消"
              onRemove={() => onChangeFilters({ ...filters, includeCanceled: false })}
            />
          )}

          <button
            type="button"
            onClick={() => {
              onChangeFilters(EMPTY_FILTERS);
              setSearchOpen(false);
            }}
            className="ml-1 text-[11px] px-1.5 py-0.5 rounded transition-colors cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = 'var(--text-primary)';
              e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = 'var(--text-muted)';
              e.currentTarget.style.backgroundColor = 'transparent';
            }}
          >
            清除全部
          </button>
        </div>
      )}
    </header>
  );
}

/** 精致轻盈的激活筛选小药丸 */
function FilterPill({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full pl-2.5 pr-1.5 py-[2px] text-[11.5px]"
      style={{
        backgroundColor: 'var(--bg-subtle)',
        border: '1px solid var(--border-default)',
        color: 'var(--text-secondary)',
      }}
    >
      <span>{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`移除 ${label}`}
        className="rounded-full p-0.5 cursor-pointer transition-colors"
        style={{ color: 'var(--text-muted)' }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--text-primary)';
          e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = 'var(--text-muted)';
          e.currentTarget.style.backgroundColor = 'transparent';
        }}
      >
        <X size={10.5} />
      </button>
    </span>
  );
}
