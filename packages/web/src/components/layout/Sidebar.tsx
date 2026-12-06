import type { ActorSummary, CueSummary, SpaceSummary } from '@cuedo/shared';
import {
  Hash,
  Lock,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
  Users,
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

/** 左侧类 IM 频道栏（桌面端固定 240px，移动端抽屉滑出） */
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
  const sseTitle =
    sseState === 'connected'
      ? '实时同步已连接'
      : sseState === 'reconnecting'
        ? '实时流断线重连中…'
        : '实时同步连接中…';

  const sseColor =
    sseState === 'connected'
      ? 'var(--done-color)'
      : sseState === 'reconnecting'
        ? 'var(--cue-dot)'
        : 'var(--text-muted)';

  const sidebarInner = (
    <aside
      className="flex flex-col h-full w-[244px] select-none shrink-0"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderRight: '1px solid var(--border-subtle)',
      }}
    >
      {/* 顶部品牌头 */}
      <div className="flex items-center justify-between px-4 h-13 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectCue();
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 cursor-pointer group"
        >
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-[1.03]"
            style={{
              backgroundColor: 'var(--accent-bg)',
              color: 'var(--cue-dot)',
              boxShadow: 'var(--shadow-xs)',
            }}
          >
            <Zap size={14} className="fill-current" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            CueDo
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <span
            title={sseTitle}
            className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px]"
            style={{ color: 'var(--text-muted)' }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: sseColor }}
            />
          </span>
          <button
            type="button"
            onClick={onCloseMobile}
            className="md:hidden rounded-md p-1 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
            aria-label="关闭侧栏"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* 全局唯一收口：⚡ Cue 我的 */}
      <div className="px-2.5 pt-1 pb-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectCue();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor:
              activePage === 'cue'
                ? cueSummary.cue_count > 0
                  ? 'var(--cue-bg)'
                  : 'var(--bg-active)'
                : 'transparent',
            color:
              activePage === 'cue'
                ? cueSummary.cue_count > 0
                  ? 'var(--cue-color)'
                  : 'var(--text-primary)'
                : 'var(--text-primary)',
            border:
              activePage === 'cue' && cueSummary.cue_count > 0
                ? '1px solid var(--cue-border)'
                : '1px solid transparent',
          }}
          onMouseEnter={(e) => {
            if (activePage !== 'cue') {
              e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
            }
          }}
          onMouseLeave={(e) => {
            if (activePage !== 'cue') {
              e.currentTarget.style.backgroundColor = 'transparent';
            }
          }}
        >
          <span className="flex items-center gap-2 min-w-0">
            <Zap
              size={14}
              className="shrink-0"
              style={{
                color: cueSummary.cue_count > 0 ? 'var(--cue-dot)' : 'var(--text-secondary)',
                fill: cueSummary.cue_count > 0 ? 'var(--cue-dot)' : 'none',
              }}
            />
            <span className="truncate">Cue 我的</span>
          </span>

          <span className="flex items-center gap-1.5 shrink-0">
            {cueSummary.doing_count > 0 && cueSummary.cue_count === 0 && (
              <span
                title={`${cueSummary.doing_count} 项正在推进`}
                className="font-seq text-[11px] px-1.5 py-0.5 rounded-full"
                style={{
                  backgroundColor: 'var(--doing-bg)',
                  color: 'var(--doing-color)',
                }}
              >
                {cueSummary.doing_count}
              </span>
            )}
            {cueSummary.cue_count > 0 && (
              <span
                title={`${cueSummary.cue_count} 项正在 Cue 我`}
                className="font-seq text-[11px] font-semibold px-1.5 py-0.5 rounded-full leading-none min-w-[20px] text-center"
                style={{
                  backgroundColor: 'var(--cue-dot)',
                  color: '#18181b',
                }}
              >
                {cueSummary.cue_count}
              </span>
            )}
          </span>
        </button>
      </div>

      {/* Space 列表标题 */}
      <div className="flex items-center justify-between px-4 pt-2 pb-1.5 shrink-0">
        <span
          className="text-[11px] font-medium tracking-wider uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          Spaces
        </span>
        <button
          type="button"
          onClick={onCreateSpace}
          title="新建 Space"
          className="rounded-md p-1 transition-colors cursor-pointer"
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
          <Plus size={14} />
        </button>
      </div>

      {/* N 个平等 Space 列表 */}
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
              className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors cursor-pointer group"
              style={{
                backgroundColor: isActive ? 'var(--bg-active)' : 'transparent',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 500 : 400,
              }}
              onMouseEnter={(e) => {
                if (!isActive) e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
              }}
              onMouseLeave={(e) => {
                if (!isActive) e.currentTarget.style.backgroundColor = 'transparent';
              }}
            >
              <span className="flex items-center gap-2 min-w-0">
                {isPrivate ? (
                  <Lock
                    size={13}
                    className="shrink-0"
                    style={{ color: isActive ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                  />
                ) : (
                  <Hash
                    size={13}
                    className="shrink-0"
                    style={{ color: isActive ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                  />
                )}
                <span className="truncate">{space.name}</span>
              </span>

              <span className="flex items-center gap-1.5 shrink-0">
                {!isPrivate && (
                  <span
                    title={`${space.member_count} 位成员`}
                    className="inline-flex items-center gap-0.5 text-[10px] font-seq"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Users size={10} />
                    {space.member_count}
                  </span>
                )}
                {space.cue_count > 0 ? (
                  <span
                    title={`${space.cue_count} 条待处理 Cue`}
                    className="font-seq text-[10px] font-semibold px-1.5 py-0.5 rounded-full leading-none min-w-[18px] text-center"
                    style={{
                      backgroundColor: 'var(--cue-bg-strong)',
                      color: 'var(--cue-color)',
                      border: '1px solid var(--cue-border)',
                    }}
                  >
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
          className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer mt-1"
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
          <Plus size={13} className="shrink-0" />
          <span>新建 Space</span>
        </button>
      </nav>

      {/* 底部用户信息、主题切换、全局设置与退出 */}
      <div
        className="px-3 py-2.5 shrink-0"
        style={{ borderTop: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0"
              style={{
                backgroundColor: 'var(--bg-active)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-default)',
              }}
            >
              {getActorInitials(actor.name)}
            </span>
            <div className="min-w-0 leading-tight">
              <div className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {actor.name}
              </div>
              <div className="text-[11px] font-seq truncate" style={{ color: 'var(--text-muted)' }}>
                @{actor.handle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'light' ? '切换深色主题 (Obsidian)' : '切换亮色主题 (暖瓷白)'}
              className="rounded-md p-1.5 transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenGlobalSettings();
                onCloseMobile();
              }}
              title="全局设置（Agent / Token / LLM / 存储）"
              className="rounded-md p-1.5 transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                e.currentTarget.style.color = 'var(--text-primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
            >
              <Settings size={14} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              title="退出登录"
              className="rounded-md p-1.5 transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = 'var(--bg-hover)';
                e.currentTarget.style.color = 'var(--danger-color)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = 'transparent';
                e.currentTarget.style.color = 'var(--text-secondary)';
              }}
            >
              <LogOut size={14} />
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
          style={{ backgroundColor: 'var(--bg-overlay)', backdropFilter: 'blur(2px)' }}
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
