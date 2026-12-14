import type { SpaceMember } from '@cuedo/shared';
import { AddIcon, SearchIcon } from '@/components/ui/WorkspaceIcons';
import { Button } from '../ui/button.tsx';
import { LayersArtwork } from '../ui/LayersArtwork';

interface SpaceEmptyStateProps {
  isFiltered: boolean;
  members?: SpaceMember[];
  onResetFilters?: () => void;
  onCreateTask?: () => void;
}
export function SpaceEmptyState({ isFiltered, onResetFilters, onCreateTask }: SpaceEmptyStateProps) {
  if (isFiltered) {
    return (
      <div className="max-w-[460px] mx-auto pt-24 pb-32 px-4 text-center animate-fade-up">
        <div className="mx-auto size-10 rounded-xl flex items-center justify-center mb-4 bg-[var(--surface-card)] border border-[var(--border-default)] shadow-[var(--shadow-xs)] text-[var(--text-muted)]">
          <SearchIcon size={16} />
        </div>
        <h3 className="text-lg font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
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

  return (
    <div className="mx-auto max-w-lg py-14 text-center animate-fade-up">
      <div className="mx-auto w-[240px] mb-3">
        <LayersArtwork />
      </div>
      <h3 className="text-xl font-semibold tracking-tight">创建第一个任务</h3>
      <p className="my-3 text-[13px] text-[var(--text-muted)]">
        先写一个标题，随时补充说明、负责人和截止日期。
      </p>
      {onCreateTask && (
        <Button onClick={onCreateTask}>
          <AddIcon size={15} />
          新建任务
        </Button>
      )}
    </div>
  );
}
