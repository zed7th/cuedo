import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ITEM_PRIORITIES,
  type ItemPriority,
  type SpaceMember,
  type SpaceSummary,
} from '@cuedo/shared';
import {
  Bot,
  Check,
  ChevronDown,
  Columns3,
  Hash,
  Layers,
  ListFilter,
  ListTodo,
  Lock,
  Menu,
  MoreHorizontal,
  Search,
  User,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { Button } from '../ui/button.tsx';
import { CustomCheckbox } from '../ui/CustomCheckbox.tsx';
import { CustomSelect, type SelectOption } from '../ui/CustomSelect.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover.tsx';
import { PriorityIcon } from '../ui/PriorityBadge.tsx';
import { Separator } from '../ui/separator.tsx';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip.tsx';

export type SpaceViewMode = 'list' | 'board';

/** 列表视图 4 种分组模式 */
export type ListGroupBy = 'status' | 'priority' | 'assignee' | 'none';

export const LIST_GROUP_OPTIONS: ReadonlyArray<{
  value: ListGroupBy;
  buttonLabel: string;
  label: string;
  hint: string;
}> = [
  {
    value: 'status',
    buttonLabel: '分组: 状态',
    label: '按状态',
    hint: '待接球 / 进行中 / 待办 / 已完成',
  },
  {
    value: 'priority',
    buttonLabel: '分组: 分级',
    label: '按分级',
    hint: 'P0 紧急 → P3 低（周会排期）',
  },
  {
    value: 'assignee',
    buttonLabel: '分组: 负责人',
    label: '按负责人',
    hint: '按成员 / Agent 与未指派分组',
  },
  {
    value: 'none',
    buttonLabel: '平铺',
    label: '平铺',
    hint: '不分组，配合列头自由排序',
  },
];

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
  listGroupBy: ListGroupBy;
  filters: SpaceFilters;
  totalCount: number;
  onChangeViewMode: (mode: SpaceViewMode) => void;
  onChangeListGroupBy: (mode: ListGroupBy) => void;
  onChangeFilters: (next: SpaceFilters) => void;
  onOpenSpaceSettings: () => void;
  onOpenMobileSidebar: () => void;
}

/**
 * Space 极简 52px 单行顶栏（Linear Light-First + shadcn/ui Popover / Tabs）
 * - 左侧：干净空间标题与等宽计数
 * - 右侧：可展开搜索胶囊、Popover 筛选浮层、Segmented Tabs 视图切换（列表/看板）、空间设置入口
 * - 平时 0 筛选横条占位；仅在有激活筛选条件时按需展示轻盈 Filter Pill
 */
export function SpaceHeader({
  space,
  members,
  availableTags,
  viewMode,
  listGroupBy,
  filters,
  totalCount,
  onChangeViewMode,
  onChangeListGroupBy,
  onChangeFilters,
  onOpenSpaceSettings,
  onOpenMobileSidebar,
}: SpaceHeaderProps) {
  const [searchOpen, setSearchOpen] = useState(Boolean(filters.keyword));
  const [filterOpen, setFilterOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isPrivate = space.member_count <= 1;

  useEffect(() => {
    if (filters.keyword) setSearchOpen(true);
  }, [filters.keyword]);

  useEffect(() => {
    if (searchOpen) {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [searchOpen]);

  const activeFilterCount =
    (filters.assignee ? 1 : 0) +
    (filters.priority ? 1 : 0) +
    (filters.tag ? 1 : 0) +
    (filters.includeCanceled ? 1 : 0);

  const hasAnyFilter = Boolean(filters.keyword) || activeFilterCount > 0;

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
            <Bot size={12} className="text-[var(--doing-color)]" />
          ) : (
            <User size={12} className="text-[var(--text-muted)]" />
          ),
      })),
    ],
    [members],
  );

  const priorityOptions: SelectOption<ItemPriority | ''>[] = useMemo(
    () => [
      { value: '', label: '全部分级' },
      ...ITEM_PRIORITIES.map((p) => ({
        value: p,
        label: PRIORITY_META[p].shortLabel,
        sublabel: PRIORITY_META[p].hint,
        icon: <PriorityIcon priority={p} size={13} />,
      })),
    ],
    [],
  );

  const activeGroupOption = useMemo(
    () =>
      LIST_GROUP_OPTIONS.find((opt) => opt.value === listGroupBy) ?? {
        value: 'status' as const,
        buttonLabel: '分组: 状态',
        label: '按状态',
        hint: '待接球 / 进行中 / 待办 / 已完成',
      },
    [listGroupBy],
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
    <header className="shrink-0 z-20 bg-[var(--surface-workspace)] border-b border-[var(--border-subtle)]">
      {/* 唯一一行极简 52px Header */}
      <div className="flex items-center justify-between gap-3 px-4 md:px-6 h-[52px]">
        {/* 左侧：干净标题与等宽计数 */}
        <div className="flex items-center gap-2 min-w-0">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onOpenMobileSidebar}
            className="md:hidden shrink-0"
            aria-label="打开导航栏"
          >
            <Menu size={16} />
          </Button>

          <span className="shrink-0 text-[var(--text-muted)]">
            {isPrivate ? (
              <Lock size={13.5} strokeWidth={1.8} />
            ) : (
              <Hash size={14} strokeWidth={1.8} />
            )}
          </span>

          <h1 className="text-[14px] font-medium tracking-[-0.015em] truncate text-[var(--text-primary)]">
            {space.name}
          </h1>

          {totalCount > 0 && (
            <span className="font-seq text-[12px] shrink-0 select-none text-[var(--text-muted)]">
              {totalCount}
            </span>
          )}
        </div>

        {/* 右侧：可展开搜索胶囊 + Popover 筛选 + Segmented Tabs 视图切换 + 空间设置 */}
        <div className="flex items-center gap-1.5 shrink-0">
          {searchOpen ? (
            <div className="relative flex items-center h-7 w-[170px] sm:w-[208px] rounded-[7px] bg-[var(--surface-card)] border border-[var(--border-default)] shadow-[var(--shadow-xs)] focus-within:border-[var(--ring-border)] focus-within:ring-[3px] focus-within:ring-[var(--ring-focus)] transition-all">
              <Search
                size={12.5}
                className="absolute left-2.5 pointer-events-none text-[var(--text-muted)]"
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
                className="w-full h-full bg-transparent border-0 outline-none pl-7 pr-6 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChangeFilters({ ...filters, keyword: '' });
                  setSearchOpen(false);
                }}
                aria-label="关闭搜索"
                className="absolute right-1.5 p-0.5 rounded cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={11.5} />
              </button>
            </div>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setSearchOpen(true)}
                  aria-label="搜索当前空间"
                >
                  <Search size={14} strokeWidth={1.85} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">搜索当前空间</TooltipContent>
            </Tooltip>
          )}

          {/* 列表视图专属：自解释分组切换下拉（位于「筛选」左侧） */}
          {viewMode === 'list' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant={listGroupBy !== 'status' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="gap-1.5 px-2 text-[var(--text-secondary)] data-[state=open]:bg-[var(--bg-hover)] data-[state=open]:text-[var(--text-primary)]"
                  aria-label={`切换列表分组方式，当前：${activeGroupOption.buttonLabel}`}
                >
                  <Layers size={13} strokeWidth={1.85} />
                  <span className="hidden sm:inline">{activeGroupOption.buttonLabel}</span>
                  <ChevronDown size={11.5} className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-[228px]">
                <DropdownMenuLabel>列表分组方式</DropdownMenuLabel>
                {LIST_GROUP_OPTIONS.map((opt) => {
                  const active = opt.value === listGroupBy;
                  return (
                    <DropdownMenuItem
                      key={opt.value}
                      onSelect={() => onChangeListGroupBy(opt.value)}
                      className={cn(
                        'py-1.5 items-center',
                        active && 'bg-[var(--bg-hover)] text-[var(--text-primary)]',
                      )}
                    >
                      <span className="flex flex-col min-w-0">
                        <span className="text-[12px] font-medium text-[var(--text-primary)] leading-tight">
                          {opt.label}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] leading-snug mt-0.5">
                          {opt.hint}
                        </span>
                      </span>
                      {active && <Check size={13} className="shrink-0 text-[var(--text-primary)]" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* shadcn Popover 筛选浮层 */}
          <Popover open={filterOpen} onOpenChange={setFilterOpen}>
            <PopoverTrigger asChild>
              <Button
                variant={activeFilterCount > 0 ? 'secondary' : 'ghost'}
                size="sm"
                className={cn(
                  'gap-1.5 px-2',
                  filterOpen && 'bg-[var(--bg-hover)] text-[var(--text-primary)]',
                )}
                aria-label="筛选任务"
              >
                <ListFilter size={13.5} strokeWidth={1.85} />
                <span className="hidden sm:inline">筛选</span>
                {activeFilterCount > 0 && (
                  <span className="font-seq text-[10px] font-medium size-4 rounded-full inline-flex items-center justify-center leading-none bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>

            <PopoverContent align="end" className="w-[268px] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-medium text-[var(--text-primary)]">
                  筛选条件
                </span>
                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={() => onChangeFilters(EMPTY_FILTERS)}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                  >
                    重置全部
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="text-[11px] mb-1 text-[var(--text-muted)]">负责人</div>
                  <CustomSelect
                    value={filters.assignee}
                    options={assigneeOptions}
                    onChange={(val) => onChangeFilters({ ...filters, assignee: val })}
                    ariaLabel="按负责人筛选"
                  />
                </div>

                <div>
                  <div className="text-[11px] mb-1 text-[var(--text-muted)]">问题分级</div>
                  <CustomSelect
                    value={filters.priority}
                    options={priorityOptions}
                    onChange={(val) => onChangeFilters({ ...filters, priority: val })}
                    minMenuWidth={240}
                    ariaLabel="按问题分级筛选"
                  />
                </div>

                <div>
                  <div className="text-[11px] mb-1 text-[var(--text-muted)]">标签</div>
                  <CustomSelect
                    value={filters.tag}
                    options={tagOptions}
                    onChange={(val) => onChangeFilters({ ...filters, tag: val })}
                    ariaLabel="按标签筛选"
                  />
                </div>
              </div>

              <Separator />

              <CustomCheckbox
                checked={filters.includeCanceled}
                onChange={(checked) =>
                  onChangeFilters({ ...filters, includeCanceled: checked })
                }
                label="显示已取消的任务"
              />
            </PopoverContent>
          </Popover>

          <Separator orientation="vertical" className="hidden sm:block h-3.5 mx-1" />

          {/* shadcn Segmented Tabs 视图切换（列表 / 看板） */}
          <Tabs
            value={viewMode}
            onValueChange={(v) => {
              if (v === 'list' || v === 'board') onChangeViewMode(v);
            }}
          >
            <TabsList variant="segmented">
              <TabsTrigger value="list">
                <ListTodo size={12.5} strokeWidth={1.9} />
                <span className="hidden sm:inline">列表</span>
              </TabsTrigger>
              <TabsTrigger value="board">
                <Columns3 size={12.5} strokeWidth={1.9} />
                <span className="hidden sm:inline">看板</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {/* 空间设置图标 */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onOpenSpaceSettings}
                aria-label="空间设置"
              >
                <MoreHorizontal size={15} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">空间设置（成员 / 邀请 / Git / Webhook）</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* 仅当有激活筛选条件时按需浮现精致小 Filter Pill，平时 0 占位 */}
      {hasAnyFilter && (
        <div className="flex items-center flex-wrap gap-1.5 px-4 md:px-6 py-1.5 text-[11.5px] bg-[var(--surface-workspace)] border-t border-[var(--border-subtle)]">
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
              label={`分级：${PRIORITY_META[filters.priority].shortLabel}`}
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

          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              onChangeFilters(EMPTY_FILTERS);
              setSearchOpen(false);
            }}
            className="ml-1 h-5 px-1.5 text-[11px] text-[var(--text-muted)]"
          >
            清除全部
          </Button>
        </div>
      )}
    </header>
  );
}

/** 精致轻盈的激活筛选小药丸 */
function FilterPill({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full pl-2.5 pr-1.5 py-[2px] text-[11.5px] bg-[var(--surface-card)] border border-[var(--border-default)] text-[var(--text-secondary)] shadow-[var(--shadow-xs)]">
      <span>{label}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`移除 ${label}`}
        className="rounded-full p-0.5 cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
      >
        <X size={10.5} />
      </button>
    </span>
  );
}
