import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ITEM_PRIORITIES, type ItemPriority, type SpaceMember, type SpaceSummary } from '@cuedo/shared';
import { Check, ChevronDown, User, X } from 'lucide-react';
import {
  AddIcon,
  AgentIcon,
  BoardViewIcon,
  FilterIcon,
  GroupIcon,
  ListViewIcon,
  TableViewIcon,
  PrivateIcon,
  ProjectIcon,
  SearchIcon,
  SettingsIcon,
} from '@/components/ui/WorkspaceIcons';
import { PRIORITY_META } from '@/lib/format.ts';
import { cn } from '@/lib/utils.ts';
import { NavigationButton } from '../layout/Sidebar';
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

export type SpaceViewMode = 'list' | 'board' | 'table';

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
    buttonLabel: '按状态分组',
    label: '按状态',
    hint: 'Cue 待验收或决策 / 进行中 / 待办 / 已完成',
  },
  {
    value: 'priority',
    buttonLabel: '按优先级分组',
    label: '按优先级',
    hint: 'P0 紧急 → P3 低（周会排期）',
  },
  {
    value: 'assignee',
    buttonLabel: '按负责人分组',
    label: '按负责人',
    hint: '按成员 / Agent 与未指派分组',
  },
  {
    value: 'none',
    buttonLabel: '不分组',
    label: '不分组',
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
  tableControls?: ReactNode;
  listGroupBy: ListGroupBy;
  filters: SpaceFilters;
  totalCount: number;
  onChangeViewMode: (mode: SpaceViewMode) => void;
  onChangeListGroupBy: (mode: ListGroupBy) => void;
  onChangeFilters: (next: SpaceFilters) => void;
  onOpenSpaceSettings: () => void;
  onOpenMenu: () => void;
  onCreateTask: () => void;
}

/** 宽屏共用一行工具栏，窄屏分行显示。 */
export function SpaceHeader({
  space,
  members,
  availableTags,
  viewMode,
  tableControls,
  listGroupBy,
  filters,
  totalCount,
  onChangeViewMode,
  onChangeListGroupBy,
  onChangeFilters,
  onOpenMenu,
  onCreateTask,
  onOpenSpaceSettings,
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
            <AgentIcon size={12} className="text-[var(--doing-color)]" />
          ) : (
            <User size={12} className="text-[var(--text-muted)]" />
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
        label: PRIORITY_META[p].shortLabel,
        sublabel: PRIORITY_META[p].hint,
        icon: <PriorityIcon priority={p} size={13} />,
      })),
    ],
    [],
  );

  const activeGroupOption =
    LIST_GROUP_OPTIONS.find((opt) => opt.value === listGroupBy) ?? LIST_GROUP_OPTIONS[0]!;

  const tagOptions: SelectOption<string>[] = useMemo(
    () => [
      { value: '', label: '全部标签' },
      ...availableTags.map((t) => ({
        value: t,
        label: t,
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
    <header className="space-header shrink-0 z-20">
      <div className="project-toolbar">
        <div className="project-heading">
          <NavigationButton onClick={onOpenMenu} />
          <span
            className="hidden md:inline text-[var(--text-muted)]"
            title={isPrivate ? '个人空间' : '共享空间'}
          >
            {isPrivate ? <PrivateIcon size={15} /> : <ProjectIcon size={16} />}
          </span>
          <h1 className="truncate text-[15px] font-semibold" title={space.name}>
            {space.name}
          </h1>
          <span className="project-count">{totalCount} 项</span>
        </div>
        <div className="project-views">
          {/* shadcn Segmented Tabs 视图切换（列表 / 看板 / 表格） */}
          <Tabs
            value={viewMode}
            onValueChange={(v) => {
              if (v === 'list' || v === 'board' || v === 'table') onChangeViewMode(v);
            }}
          >
            <TabsList variant="segmented" aria-label="任务视图" className="h-[30px] gap-0.5">
              <TabsTrigger className="rounded-md px-2.5 text-xs" value="list">
                <ListViewIcon size={14} />
                <span>列表</span>
              </TabsTrigger>
              <TabsTrigger className="rounded-md px-2.5 text-xs" value="board">
                <BoardViewIcon size={14} />
                <span>看板</span>
              </TabsTrigger>
              <TabsTrigger className="rounded-md px-2.5 text-xs" value="table">
                <TableViewIcon size={14} />
                <span>表格</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="project-filters">
          {viewMode === 'table' && tableControls}
          {/* 列表视图专属：自解释分组切换下拉（位于「筛选」左侧） */}
          {viewMode === 'list' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant={listGroupBy !== 'status' ? 'secondary' : 'ghost'}
                  size="sm"
                  className="gap-1 px-2 rounded-md text-[var(--text-secondary)] data-[state=open]:bg-[var(--bg-hover)] data-[state=open]:text-[var(--text-primary)]"
                  aria-label={`切换列表分组方式，当前：${activeGroupOption.buttonLabel}`}
                >
                  <GroupIcon className="tool-icon" size={14} />
                  <span>{activeGroupOption.buttonLabel}</span>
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
                        <span className="text-xs text-[var(--text-muted)] leading-snug mt-0.5">
                          {opt.hint}
                        </span>
                      </span>
                      {active && <Check size={15} className="shrink-0 text-[var(--text-primary)]" />}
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
                variant="outline"
                size="sm"
                className={cn(
                  'gap-1 px-2 rounded-md',
                  filterOpen && 'bg-[var(--bg-hover)] text-[var(--text-primary)]',
                )}
                aria-label="筛选任务"
              >
                <FilterIcon className="tool-icon" size={14} />
                <span>筛选</span>
                {activeFilterCount > 0 && (
                  <span className="font-seq text-[10px] font-medium size-4 rounded-full inline-flex items-center justify-center leading-none bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </PopoverTrigger>

            <PopoverContent align="end" className="w-[300px] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--text-primary)]">筛选条件</span>
                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={() => onChangeFilters(EMPTY_FILTERS)}
                    className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                  >
                    重置全部
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="text-xs mb-1 text-[var(--text-muted)]">负责人</div>
                  <CustomSelect
                    value={filters.assignee}
                    options={assigneeOptions}
                    onChange={(val) => onChangeFilters({ ...filters, assignee: val })}
                    ariaLabel="按负责人筛选"
                  />
                </div>

                <div>
                  <div className="text-xs mb-1 text-[var(--text-muted)]">优先级</div>
                  <CustomSelect
                    value={filters.priority}
                    options={priorityOptions}
                    onChange={(val) => onChangeFilters({ ...filters, priority: val })}
                    minMenuWidth={240}
                    ariaLabel="按优先级筛选"
                  />
                </div>

                <div>
                  <div className="text-xs mb-1 text-[var(--text-muted)]">标签</div>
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
                onChange={(checked) => onChangeFilters({ ...filters, includeCanceled: checked })}
                label="显示已取消的任务"
              />
            </PopoverContent>
          </Popover>
        </div>
        <div className="project-actions">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchOpen(true);
                  searchInputRef.current?.focus();
                }}
                aria-expanded={searchOpen}
                aria-label="搜索当前空间"
              >
                <SearchIcon size={15} />
                搜索
              </Button>
            </TooltipTrigger>
            <TooltipContent>按关键词搜索当前空间</TooltipContent>
          </Tooltip>
          <Button
            variant="ghost"
            size="sm"
            onClick={onOpenSpaceSettings}
            aria-label="空间设置"
            title="空间设置、成员与集成"
          >
            <SettingsIcon size={15} />
            <span>
              <span className="setting-long">空间</span>设置
            </span>
          </Button>
          <Button
            size="sm"
            onClick={onCreateTask}
            aria-haspopup="dialog"
            aria-keyshortcuts="c"
            title="新建任务（C）"
          >
            <AddIcon size={15} />
            新建任务
          </Button>
        </div>
      </div>
      {searchOpen && (
        <div className="project-search">
          <div className="relative flex items-center h-8 w-full rounded-lg bg-[var(--surface-card)] border border-[var(--border-default)] shadow-[var(--shadow-xs)] focus-within:border-[var(--ring-border)] focus-within:ring-[3px] focus-within:ring-[var(--ring-focus)] transition-all">
            <SearchIcon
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
              aria-label="搜索任务"
              placeholder="按任务名称、编号或关键词搜索…"
              className="min-w-0 w-full h-full bg-transparent border-0 outline-none pl-7 pr-6 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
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
              <X size={15} />
            </button>
          </div>
        </div>
      )}
      {/* 仅当有激活筛选条件时按需浮现精致小 Filter Pill，平时 0 占位 */}
      {hasAnyFilter && (
        <div className="flex items-center flex-wrap gap-1.5 pb-2 text-xs">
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
              label={`优先级：${PRIORITY_META[filters.priority].shortLabel}`}
              onRemove={() => onChangeFilters({ ...filters, priority: '' })}
            />
          )}
          {filters.tag && (
            <FilterPill
              label={`标签：${filters.tag}`}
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
    <span className="inline-flex items-center gap-1 rounded-full pl-2.5 pr-1.5 py-[2px] max-w-full text-xs bg-[var(--surface-card)] border border-[var(--border-default)] text-[var(--text-secondary)] shadow-[var(--shadow-xs)]">
      <span className="truncate">{label}</span>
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
