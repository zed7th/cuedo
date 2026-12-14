import { localDay } from '@/lib/format';
import { MarkdownInline } from '../ui/MarkdownView';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3 } from 'lucide-react';
import { PRIORITY_WEIGHT, type ItemWithRelations } from '@cuedo/shared';
import { formatDateTime, formatRelativeTime, STATUS_GROUP_ORDER } from '@/lib/format';
import { Button } from '../ui/button';
import { TaskTag } from '../ui/badge';
import { ActorBadge, AssigneeQuickPicker } from '../ui/ActorBadge';
import { StatusQuickPicker } from '../ui/StatusBadge';
import { PriorityQuickPicker } from '../ui/PriorityBadge';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { TodoListViewProps } from './TodoListView';
import { SpaceEmptyState } from './SpaceEmptyState';

const fields = {
  title: ['任务', 270],
  seq: ['编号', 0],
  status: ['状态', 86],
  priority: ['优先级', 92],
  assignee: ['负责人', 152],
  creator: ['创建人', 136],
  due_at: ['截止日期', 108],
  tags: ['标签', 124],
  updated_at: ['更新时间', 104],
  cue_to: ['Cue 接收人', 130],
  progress: ['最新进展', 230],
  created_at: ['创建时间', 123],
  parent_seq: ['父任务', 86],
} as const;
type Field = keyof typeof fields;
const keys = Object.keys(fields) as Field[];
const defaults: Field[] = [
  'title',
  'seq',
  'status',
  'priority',
  'assignee',
  'creator',
  'due_at',
  'tags',
  'updated_at',
];
export function useTableColumns(storageKey = 'cuedo.table_columns') {
  const [columns, setColumns] = useState<Field[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (Array.isArray(saved) && saved.includes('title')) return keys.filter((k) => saved.includes(k));
    } catch {
      /* 存储不可用时使用默认列 */
    }
    return defaults;
  });
  function update(next: Field[]) {
    setColumns(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* 仅在当前页面生效 */
    }
  }
  return { columns, update };
}

export function TableColumnMenu({ columns, update }: ReturnType<typeof useTableColumns>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" aria-label="设置表格显示列" className="gap-1 px-2">
          <Columns3 size={14} className="tool-icon" />
          显示列
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>显示列</DropdownMenuLabel>
        {keys.map((k) => (
          <DropdownMenuCheckboxItem
            key={k}
            checked={columns.includes(k)}
            disabled={k === 'title'}
            onSelect={(e) => e.preventDefault()}
            onCheckedChange={(checked) =>
              update(keys.filter((f) => (f === k ? checked : columns.includes(f))))
            }
          >
            {fields[k][0]}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => update(defaults)}>恢复默认列</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function fieldValue(item: ItemWithRelations, field: Field, actorMap?: TableProps['actorMap']) {
  switch (field) {
    case 'status':
      return STATUS_GROUP_ORDER.indexOf(item.status);
    case 'priority':
      return PRIORITY_WEIGHT[item.priority];
    case 'creator':
      return (item.creator ?? actorMap?.get(item.creator_id))?.name;
    case 'assignee':
    case 'cue_to':
      return item[field]?.name;
    case 'tags':
      return item.tags.join('、');
    case 'progress':
      return item.snapshot.progress;
    case 'created_at':
    case 'updated_at':
    case 'due_at':
      return item[field] ? Date.parse(item[field]) : null;
    default:
      return item[field];
  }
}

const collator = new Intl.Collator('zh-CN', { numeric: true });
export function sortRows(
  items: ItemWithRelations[],
  field: Field,
  ascending: boolean,
  actorMap?: TableProps['actorMap'],
) {
  return [...items].sort((a, b) => {
    const x = fieldValue(a, field, actorMap),
      y = fieldValue(b, field, actorMap);
    if (x == null || x === '') return y == null || y === '' ? 0 : 1;
    if (y == null || y === '') return -1;
    const diff =
      typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
    return (ascending ? diff : -diff) || b.seq - a.seq;
  });
}

export type TableProps = Omit<TodoListViewProps, 'groupBy' | 'loading' | 'listSort' | 'onQuickCreateInGroup'> & {
  columns: Field[];
  includeCanceled?: boolean;
};
export function TaskTableView({
  items,
  columns,
  includeCanceled = true,
  selectedSeq,
  members,
  actorMap,
  onChangeStatus,
  onChangePriority,
  onChangeAssignee,
  onSelectItem,
  isFiltered,
  onResetFilters,
  onCreateTask,
}: TableProps) {
  const [sort, setSort] = useState<{ field: Field; ascending: boolean }>({
    field: 'updated_at',
    ascending: false,
  });
  const [visible, setVisible] = useState(100);
  const field = columns.includes(sort.field) ? sort.field : 'title';
  const rows = useMemo(
    () => sortRows(items, field, sort.ascending, actorMap),
    [items, field, sort.ascending, actorMap],
  );
  // 编号和标题共用首列，保留各自的显示偏好与排序入口。
  const showSeq = columns.includes('seq');
  const tableColumns = columns.filter((k) => k !== 'seq');
  if (!items.length)
    return <SpaceEmptyState {...{ isFiltered, members, onResetFilters, onCreateTask }} />;
  const show = (item: ItemWithRelations) => onSelectItem(item, rows);
  function sortButton(k: Field) {
    const active = field === k;
    const Arrow = active ? (sort.ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
    return (
      <button
        type="button"
        aria-label={'按' + fields[k][0] + '排序'}
        aria-pressed={active}
        onClick={() =>
          setSort({
            field: k,
            ascending: active ? !sort.ascending : !['seq', 'updated_at', 'created_at'].includes(k),
          })
        }
      >
        {fields[k][0]}
        <Arrow size={12} />
      </button>
    );
  }
  function cell(item: ItemWithRelations, k: Field) {
    switch (k) {
      case 'title':
        return (
          <div className="flex items-center">
            {showSeq && (
              <span
                className="grid-seq font-seq truncate text-xs text-[var(--text-muted)]"
                title={String(item.seq)}
              >
                {item.seq}
              </span>
            )}
            <button
              type="button"
              className="grid-title"
              title={item.title}
              onClick={() => show(item)}
            >
              <MarkdownInline content={item.title} />
            </button>
          </div>
        );
      case 'status':
        return (
          <StatusQuickPicker
            variant="inline"
            includeCanceled={includeCanceled}
            status={item.status}
            onSelect={(s) => void onChangeStatus(item, s)}
          />
        );
      case 'priority':
        return (
          <PriorityQuickPicker
            priority={item.priority}
            onSelect={(p) => void onChangePriority(item, p)}
          />
        );
      case 'assignee':
        return (
          <AssigneeQuickPicker
            assignee={item.assignee}
            members={members}
            actorMap={actorMap}
            onSelect={(id) => void onChangeAssignee(item, id)}
          />
        );
      case 'creator':
        return (
          <div className="flex items-center">
            <ActorBadge
              actor={item.creator ?? actorMap.get(item.creator_id)}
              actorMap={actorMap}
              size="xs"
              inline
              placeholder="—"
            />
          </div>
        );
      case 'updated_at':
        return (
          <time title={formatDateTime(item.updated_at)}>{formatRelativeTime(item.updated_at)}</time>
        );
      case 'progress':
        return item.snapshot.progress ? <MarkdownInline content={item.snapshot.progress} /> : '—';
      case 'due_at':
      case 'created_at':
        return item[k] ? <time title={formatDateTime(item[k])}>{localDay(item[k])}</time> : '—';
      case 'tags':
        return item.tags.length ? (
          <span className="flex items-center gap-1 text-xs text-[var(--text-muted)]" title={item.tags.join('、')}>
            <TaskTag name={item.tags[0]!} className="max-w-[78%]" />
            {item.tags.length > 1 && <span>+{item.tags.length - 1}</span>}
          </span>
        ) : (
          '—'
        );
      default: {
        const text = fieldValue(item, k) || '—';
        return <span title={String(text)}>{text}</span>;
      }
    }
  }
  return (
    <div className="task-grid">
      <table
        aria-label="空间任务表格"
        style={{
          minWidth: `var(--grid-min, calc(${tableColumns.reduce((sum, k) => (k === 'title' ? sum : sum + fields[k][1]), 0)}px + var(--grid-title-width)))`,
        }}
      >
        <colgroup>
          {tableColumns.map((k) => (
            <col key={k} style={{ width: k === 'title' ? undefined : fields[k][1] }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {tableColumns.map((k) => {
              const withSeq = k === 'title' && showSeq;
              const active = field === k || (withSeq && field === 'seq');
              return (
                <th
                  scope="col"
                  key={k}
                  aria-sort={active ? (sort.ascending ? 'ascending' : 'descending') : 'none'}
                >
                  {withSeq ? (
                    <div className="flex h-full">
                      <div className="grid-seq">{sortButton('seq')}</div>
                      {sortButton(k)}
                    </div>
                  ) : (
                    sortButton(k)
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, visible).map((item) => (
            <tr
              key={item.id}
              data-status={item.status}
              aria-selected={selectedSeq === item.seq}
              onClick={(e) => {
                if (
                  e.target instanceof Element &&
                  e.currentTarget.contains(e.target) &&
                  !e.target.closest('button,a')
                )
                  show(item);
              }}
            >
              {tableColumns.map((k) => (
                <td key={k}>{cell(item, k)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {visible < rows.length && (
        <Button
          className="sticky left-3 mt-3"
          variant="outline"
          size="sm"
          onClick={() => setVisible((n) => n + 100)}
        >
          显示更多任务（剩余 {rows.length - visible} 项）
        </Button>
      )}
    </div>
  );
}
