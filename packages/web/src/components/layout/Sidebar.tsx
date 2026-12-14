import type { ActorSummary, CueSummary, SpaceSummary } from '@cuedo/shared';
import { LogOut, X } from 'lucide-react';
import {
  AddIcon,
  MyTasksIcon,
  NavigationIcon,
  PrivateIcon,
  ProjectIcon,
  SettingsIcon,
} from '@/components/ui/WorkspaceIcons';
import type { SseConnectionState } from '@/lib/sse';
import { getActorInitials, identityTone } from '@/lib/format';
import { Brand } from '../ui/Brand';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';

interface SidebarProps {
  actor: ActorSummary;
  spaces: SpaceSummary[];
  cueSummary: CueSummary;
  activePage: 'cue' | 'space';
  activeSpaceSlug?: string;
  sseState: SseConnectionState;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectCue: () => void;
  onSelectSpace: (slug: string) => void;
  onCreateSpace: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export function NavigationButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="nav-toggle px-1.5 shrink-0"
      aria-label="切换空间导航"
      title="切换空间导航"
      onClick={onClick}
    >
      <NavigationIcon size={16} />
      <span className="md:hidden">空间</span>
    </Button>
  );
}

export function Sidebar({
  actor,
  spaces,
  cueSummary,
  activePage,
  activeSpaceSlug,
  sseState,
  mobileOpen,
  onCloseMobile,
  onSelectCue,
  onSelectSpace,
  onCreateSpace,
  onOpenSettings,
  onLogout,
}: SidebarProps) {
  function navigate(action: () => void) {
    onCloseMobile();
    action();
  }

  const body = (mobile: boolean) => (
    <aside aria-label="工作区导航" className="project-sidebar">
      <div className="flex h-[var(--toolbar-height)] items-center justify-between px-2.5 shrink-0">
        <button
          type="button"
          className="flex cursor-pointer"
          aria-label="CueDo，返回我的任务"
          onClick={() => navigate(onSelectCue)}
        >
          <Brand compact />
        </button>
        {mobile && (
          <Button variant="ghost" size="icon" aria-label="关闭侧栏" onClick={onCloseMobile}>
            <X size={17} />
          </Button>
        )}
      </div>

      <button
        type="button"
        className="nav-entry"
        aria-current={activePage === 'cue' ? 'page' : undefined}
        onClick={() => navigate(onSelectCue)}
      >
        <MyTasksIcon size={17} />
        我的任务
        {cueSummary.cue_count > 0 ? (
          <span className="nav-cue" title="待我验收或决策">
            {cueSummary.cue_count} Cue
          </span>
        ) : (
          cueSummary.doing_count > 0 && (
            <span className="nav-count">{cueSummary.doing_count} 进行中</span>
          )
        )}
      </button>

      <div className="mt-5 mb-1 flex items-center justify-between pl-2.5 pr-1">
        <h2 className="text-xs font-medium text-[var(--text-muted)]">项目空间</h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="新建空间"
          title="新建空间"
          className="text-[var(--text-muted)]"
          onClick={() => navigate(onCreateSpace)}
        >
          <AddIcon size={15} />
        </Button>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto pb-2 space-y-0.5" aria-label="项目空间">
        {spaces.map((space) => {
          const personal = space.member_count <= 1;
          return (
            <button
              key={space.id}
              type="button"
              className="nav-entry"
              aria-current={
                activePage === 'space' && activeSpaceSlug === space.slug ? 'page' : undefined
              }
              title={
                space.name +
                ' · ' +
                (personal ? '个人空间' : space.member_count + ' 名成员') +
                ' · ' +
                space.active_count +
                ' 项未完成'
              }
              onClick={() => navigate(() => onSelectSpace(space.slug))}
            >
              {personal ? (
                <PrivateIcon size={15} aria-label="个人空间" />
              ) : (
                <ProjectIcon size={16} aria-label="共享空间" />
              )}
              <span className="truncate">{space.name}</span>
              {space.cue_count > 0 ? (
                <span className="nav-cue" title="待验收或决策">
                  {space.cue_count} Cue
                </span>
              ) : (
                space.active_count > 0 && (
                  <span className="nav-count" title={space.active_count + ' 项未完成'}>
                    {space.active_count}
                    <span className="sr-only"> 项未完成</span>
                  </span>
                )
              )}
            </button>
          );
        })}
      </nav>

      {sseState === 'reconnecting' && (
        <p role="status" className="p-2 text-xs text-[var(--cue-color)]">
          正在恢复实时同步…
        </p>
      )}
      <div className="pt-2 shrink-0">
        <button className="nav-entry" type="button" onClick={() => navigate(onOpenSettings)}>
          <SettingsIcon size={16} />
          全局设置
        </button>
        <div className="nav-account flex items-center gap-2 px-2 py-2">
          <span
            data-tone={identityTone(actor.handle)}
            className="account-avatar relative grid place-items-center rounded-full size-7 shrink-0 text-xs font-medium"
          >
            {getActorInitials(actor.name)}
            {sseState === 'connected' && <span className="sync-dot" title="实时同步已连接" />}
          </span>
          <span
            className="min-w-0 text-[13px] font-medium"
            title={actor.name + ' (@' + actor.handle + ')'}
          >
            <span className="block truncate">{actor.name}</span>
            <span className="block truncate text-[11px] font-normal text-[var(--text-muted)]">
              @{actor.handle}
            </span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto px-2 hover:text-[var(--danger-color)]"
            aria-label="退出登录"
            title="退出登录"
            onClick={() => navigate(onLogout)}
          >
            <LogOut size={14} />
            <span className="md:sr-only">退出</span>
          </Button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="desktop-sidebar hidden md:flex shrink-0 w-[clamp(202px,16vw,236px)]">
        {body(false)}
      </div>
      <Sheet
        open={mobileOpen}
        onOpenChange={(open) => {
          if (!open) onCloseMobile();
        }}
      >
        <SheetContent side="left" className="p-0 bg-[var(--surface-shell)]">
          <SheetTitle className="sr-only">导航栏</SheetTitle>
          <SheetDescription className="sr-only">切换空间、查看我的任务或管理账号</SheetDescription>
          {body(true)}
        </SheetContent>
      </Sheet>
    </>
  );
}
