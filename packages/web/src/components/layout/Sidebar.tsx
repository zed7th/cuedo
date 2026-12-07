import type { ActorSummary, CueSummary, SpaceSummary } from '@cuedo/shared';
import {
  Hash,
  Lock,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { getActorInitials } from '../../lib/format.ts';
import type { SseConnectionState } from '../../lib/sse.ts';
import type { ThemeMode } from '../../lib/theme.ts';

interface SidebarProps {
  actor: ActorSummary;
  spaces: SpaceSummary[];
  cueSummary: CueSummary;
  activePage: 'cue' | 'space';
  activeSpaceSlug?: string;
  theme: ThemeMode;
  sseState: SseConnectionState;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectCue: () => void;
  onSelectSpace: (slug: string) => void;
  onCreateSpace: () => void;
  onOpenGlobalSettings: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

/** 左侧极简导航栏（对标 Linear / Arc / Notion，桌面端固定 228px） */
export function Sidebar({
  actor,
  spaces,
  cueSummary,
  activePage,
  activeSpaceSlug,
  theme,
  sseState,
  mobileOpen,
  onCloseMobile,
  onSelectCue,
  onSelectSpace,
  onCreateSpace,
  onOpenGlobalSettings,
  onToggleTheme,
  onLogout,
}: SidebarProps) {
  const isCueActive = activePage === 'cue';

  const sidebarInner = (
    <aside
      className="flex flex-col h-full w-[228px] select-none shrink-0"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderRight: '1px solid var(--border-subtle)',
      }}
    >
      {/* 顶部极简品牌头（52px） */}
      <div className="flex items-center justify-between px-3.5 h-[52px] shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectCue();
            onCloseMobile();
          }}
          className="flex items-center gap-2 cursor-pointer group rounded-md px-1 py-1 -ml-1 transition-colors"
        >
          <span
            className="w-[22px] h-[22px] rounded-[6px] flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-[1.04]"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--cue-dot)',
            }}
          >
            <Zap size={12} className="fill-current" />
          </span>
          <span
            className="text-[14px] font-medium tracking-[-0.02em]"
            style={{ color: 'var(--text-primary)' }}
          >
            CueDo
          </span>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="md:hidden cuedo-icon-btn w-7 h-7"
          aria-label="关闭侧栏"
        >
          <X size={15} />
        </button>
      </div>

      {/* 全局唯一收口：Cue 我的 */}
      <div className="px-2.5 pt-0.5 pb-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectCue();
            onCloseMobile();
          }}
          className="w-full h-8 flex items-center justify-between gap-2 rounded-[7px] px-2.5 text-[13px] transition-all cursor-pointer"
          style={{
            backgroundColor: isCueActive ? 'var(--bg-surface)' : 'transparent',
            color: isCueActive ? 'var(--text-primary)' : 'var(--text-secondary)',
            fontWeight: isCueActive ? 500 : 400,
            border: isCueActive ? '1px solid var(--border-subtle)' : '1px solid transparent',
            boxShadow: isCueActive ? 'var(--shadow-xs)' : 'none',
          }}
          onMouseEnter={(e) => {
            if (!isCueActive) {
              e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }
          }}
          onMouseLeave={(e) => {
            if (!isCueActive) {
              e.currentTarget.style.backgroundColor = 'transparent';
              e.currentTarget.style.color = 'var(--text-secondary)';
            }
          }}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Zap
              size={13.5}
              strokeWidth={1.9}
              className="shrink-0"
              style={{
                color:
                  cueSummary.cue_count > 0
                    ? 'var(--cue-dot)'
                    : isCueActive
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                fill: cueSummary.cue_count > 0 ? 'var(--cue-dot)' : 'none',
              }}
            />
            <span className="truncate">Cue 我的</span>
          </span>

          <span className="flex items-center gap-1 shrink-0">
            {cueSummary.cue_count > 0 ? (
              <span
                title={`${cueSummary.cue_count} 项待你接球`}
                className="font-seq text-[10.5px] font-medium px-1.5 py-[2px] rounded-full leading-none min-w-[18px] text-center"
                style={{
                  backgroundColor: 'var(--cue-bg-strong)',
                  color: 'var(--cue-color)',
                }}
              >
                {cueSummary.cue_count}
              </span>
            ) : cueSummary.doing_count > 0 ? (
              <span
                title={`${cueSummary.doing_count} 项推进中`}
                className="font-seq text-[11px]"
                style={{ color: 'var(--text-muted)' }}
              >
                {cueSummary.doing_count}
              </span>
            ) : null}
          </span>
        </button>
      </div>

      {/* SPACES 分组头 */}
      <div className="flex items-center justify-between px-4 pt-1 pb-1.5 shrink-0">
        <span
          className="text-[11px] font-medium uppercase tracking-[0.06em]"
          style={{ color: 'var(--text-muted)' }}
        >
          Spaces
        </span>
        <button
          type="button"
          onClick={onCreateSpace}
          title="新建 Space"
          className="cuedo-icon-btn w-5 h-5"
          aria-label="新建 Space"
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Space 列表 */}
      <nav className="flex-1 overflow-y-auto px-2.5 space-y-0.5 pb-3">
        {spaces.map((space) => {
          const isActive = activePage === 'space' && activeSpaceSlug === space.slug;
          const isPrivate = space.member_count <= 1;

          return (
            <button
              key={space.id}
              type="button"
              onClick={() => {
                onSelectSpace(space.slug);
                onCloseMobile();
              }}
              className="w-full h-8 flex items-center justify-between gap-2 rounded-[7px] px-2.5 text-[13px] transition-all cursor-pointer group"
              style={{
                backgroundColor: isActive ? 'var(--bg-surface)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 500 : 400,
                border: isActive ? '1px solid var(--border-subtle)' : '1px solid transparent',
                boxShadow: isActive ? 'var(--shadow-xs)' : 'none',
              }}
              onMouseEnter={(e) => {
                if (!isActive) {
                  e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                  e.currentTarget.style.color = 'var(--text-primary)';
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive) {
                  e.currentTarget.style.backgroundColor = 'transparent';
                  e.currentTarget.style.color = 'var(--text-secondary)';
                }
              }}
            >
              <span className="flex items-center gap-2 min-w-0">
                {isPrivate ? (
                  <Lock
                    size={12.5}
                    strokeWidth={1.8}
                    className="shrink-0"
                    style={{ color: isActive ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                  />
                ) : (
                  <Hash
                    size={13}
                    strokeWidth={1.8}
                    className="shrink-0"
                    style={{ color: isActive ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                  />
                )}
                <span className="truncate">{space.name}</span>
              </span>

              <span className="flex items-center gap-1.5 shrink-0">
                {space.cue_count > 0 ? (
                  <span
                    title={`${space.cue_count} 条待处理 Cue`}
                    className="inline-flex items-center gap-1 font-seq text-[10.5px] font-medium px-1.5 py-[2px] rounded-full leading-none"
                    style={{
                      backgroundColor: 'var(--cue-bg-strong)',
                      color: 'var(--cue-color)',
                    }}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: 'var(--cue-dot)' }}
                    />
                    {space.cue_count}
                  </span>
                ) : space.active_count > 0 ? (
                  <span
                    className="font-seq text-[11px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {space.active_count}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onCreateSpace}
          className="w-full h-8 flex items-center gap-2 rounded-[7px] px-2.5 text-[12.5px] transition-colors cursor-pointer mt-1"
          style={{ color: 'var(--text-muted)' }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
            e.currentTarget.style.color = 'var(--text-secondary)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent';
            e.currentTarget.style.color = 'var(--text-muted)';
          }}
        >
          <Plus size={12.5} className="shrink-0" />
          <span>新建 Space</span>
        </button>
      </nav>

      {/* 仅在实时同步断线重连时低调提示，正常连接时 0 视觉噪音 */}
      {sseState === 'reconnecting' && (
        <div
          className="mx-3 mb-2 flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px]"
          style={{
            backgroundColor: 'var(--cue-bg)',
            color: 'var(--cue-color)',
          }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full cue-dot-pulse shrink-0"
            style={{ backgroundColor: 'var(--cue-dot)' }}
          />
          <span className="truncate">实时同步重连中…</span>
        </div>
      )}

      {/* 底部个人区：紧凑优雅的一行 */}
      <div
        className="px-3 py-2.5 shrink-0"
        style={{ borderTop: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div
            title={`${actor.name} (@${actor.handle})`}
            className="flex items-center gap-2 min-w-0 flex-1"
          >
            <span
              className="w-6 h-6 rounded-full flex items-center justify-center text-[10.5px] font-medium shrink-0"
              style={{
                backgroundColor: 'var(--bg-active)',
                color: 'var(--text-primary)',
              }}
            >
              {getActorInitials(actor.name)}
            </span>
            <span
              className="text-[12.5px] font-medium truncate"
              style={{ color: 'var(--text-primary)' }}
            >
              {actor.name}
            </span>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'light' ? '切换深色模式' : '切换亮色模式'}
              aria-label={theme === 'light' ? '切换深色模式' : '切换亮色模式'}
              className="cuedo-icon-btn w-7 h-7"
            >
              {theme === 'light' ? <Moon size={13.5} /> : <Sun size={13.5} />}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenGlobalSettings();
                onCloseMobile();
              }}
              title="全局设置（Agent / Token / LLM / 存储）"
              aria-label="全局设置"
              className="cuedo-icon-btn w-7 h-7"
            >
              <Settings size={13.5} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="退出登录"
              aria-label="退出登录"
              className="cuedo-icon-btn w-7 h-7"
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--danger-color)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = '';
              }}
            >
              <LogOut size={13.5} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* 桌面端常驻侧栏 */}
      <div className="hidden md:flex h-full shrink-0">{sidebarInner}</div>

      {/* 移动端抽屉遮罩 */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 md:hidden flex"
          style={{ backgroundColor: 'var(--bg-overlay)', backdropFilter: 'blur(3px)' }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <div className="h-full shadow-2xl">{sidebarInner}</div>
        </div>
      )}
    </>
  );
}
