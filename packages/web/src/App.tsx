import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type ActorSummary,
  type BoardColumn,
  type CommandResponse,
  type CueSummary,
  type ItemPriority,
  type ItemStatus,
  type ItemWithRelations,
  type SpaceMember,
  type SpaceSummary,
  type SseEvent,
  type UpdateItemRequest,
} from '@cuedo/shared';
import { Loader2, RefreshCw, Zap } from 'lucide-react';
import { InvitePage } from './components/auth/InvitePage.tsx';
import { LoginPage } from './components/auth/LoginPage.tsx';
import { SetupPage } from './components/auth/SetupPage.tsx';
import { CommandBar, type CommandPrefill } from './components/command/CommandBar.tsx';
import { GlobalCueView } from './components/cue/GlobalCueView.tsx';
import { ItemSnapshotDrawer } from './components/drawer/ItemSnapshotDrawer.tsx';
import { CreateSpaceModal } from './components/layout/CreateSpaceModal.tsx';
import { Sidebar } from './components/layout/Sidebar.tsx';
import { GlobalSettingsModal } from './components/settings/GlobalSettingsModal.tsx';
import { SpaceSettingsModal } from './components/settings/SpaceSettingsModal.tsx';
import { KanbanBoardView } from './components/space/KanbanBoardView.tsx';
import {
  EMPTY_FILTERS,
  SpaceHeader,
  type ListGroupBy,
  type SpaceFilters,
  type SpaceViewMode,
} from './components/space/SpaceHeader.tsx';
import { TodoListView } from './components/space/TodoListView.tsx';
import { Button } from './components/ui/button.tsx';
import { ToastStack, type ToastMessage } from './components/ui/Toast.tsx';
import { TooltipProvider } from './components/ui/tooltip.tsx';
import { api, ApiClientError } from './lib/api.ts';
import { useAppRouter } from './lib/router.ts';
import { connectSseStream, type SseConnectionState } from './lib/sse.ts';
import { useTheme } from './lib/theme.ts';

type BootState = 'loading' | 'needs_setup' | 'unauthenticated' | 'ready' | 'error';

const VIEW_MODE_KEY = 'cuedo.space_view_mode';
const LIST_GROUP_BY_KEY = 'cuedo.space_list_group_by';

function getInitialViewMode(): SpaceViewMode {
  try {
    const saved = localStorage.getItem(VIEW_MODE_KEY);
    if (saved === 'board' || saved === 'list') return saved;
  } catch {
    // 忽略存储异常
  }
  return 'list';
}

function getInitialListGroupBy(): ListGroupBy {
  try {
    const saved = localStorage.getItem(LIST_GROUP_BY_KEY);
    if (saved === 'status' || saved === 'priority' || saved === 'assignee' || saved === 'none') {
      return saved;
    }
  } catch {
    // 忽略存储异常
  }
  return 'status';
}

export function App() {
  const { theme, toggleTheme } = useTheme();
  const { route, navigate } = useAppRouter();

  // 启动与认证状态
  const [bootState, setBootState] = useState<BootState>('loading');
  const [bootError, setBootError] = useState<string | null>(null);
  const [currentActor, setCurrentActor] = useState<ActorSummary | null>(null);
  const [spaces, setSpaces] = useState<SpaceSummary[]>([]);
  const [cueSummary, setCueSummary] = useState<CueSummary>({ cue_count: 0, doing_count: 0 });
  const [allActors, setAllActors] = useState<ActorSummary[]>([]);

  // 全局 ⚡ Cue 我的数据
  const [globalCueItems, setGlobalCueItems] = useState<ItemWithRelations[]>([]);
  const [globalDoingItems, setGlobalDoingItems] = useState<ItemWithRelations[]>([]);
  const [globalCueLoading, setGlobalCueLoading] = useState(false);

  // 当前 Space 数据
  const [spaceMembers, setSpaceMembers] = useState<SpaceMember[]>([]);
  const [spaceItems, setSpaceItems] = useState<ItemWithRelations[]>([]);
  const [spaceTotal, setSpaceTotal] = useState(0);
  const [spaceLoading, setSpaceLoading] = useState(false);
  const [filters, setFilters] = useState<SpaceFilters>(EMPTY_FILTERS);
  const [viewMode, setViewMode] = useState<SpaceViewMode>(getInitialViewMode);
  const [listGroupBy, setListGroupBy] = useState<ListGroupBy>(getInitialListGroupBy);

  // 右侧活快照抽屉状态（同时支持在 /cue 与 /spaces/:slug 中滑出）
  const [drawerTarget, setDrawerTarget] = useState<{ spaceKey: string; seq: number } | null>(null);
  const [drawerMembers, setDrawerMembers] = useState<SpaceMember[]>([]);
  const [drawerRefreshToken, setDrawerRefreshToken] = useState(0);

  // 弹窗与移动端侧栏状态
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [createSpaceOpen, setCreateSpaceOpen] = useState(false);
  const [spaceSettingsOpen, setSpaceSettingsOpen] = useState(false);
  const [globalSettingsOpen, setGlobalSettingsOpen] = useState(false);
  const [sseState, setSseState] = useState<SseConnectionState>('disconnected');
  const [commandPrefill, setCommandPrefill] = useState<CommandPrefill | null>(null);

  // Toast 通知队列
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const actorMap = useMemo(() => {
    const map = new Map<string, ActorSummary>();
    for (const a of allActors) map.set(a.id, a);
    for (const m of spaceMembers) map.set(m.actor.id, m.actor);
    if (currentActor) map.set(currentActor.id, currentActor);
    return map;
  }, [allActors, spaceMembers, currentActor]);

  const activeSpace = useMemo(() => {
    if (route.page !== 'space') return null;
    return spaces.find((s) => s.slug === route.slug || s.id === route.slug) ?? null;
  }, [route, spaces]);

  /** 拉取当前用户、空间摘要与全局红点 */
  const refreshMe = useCallback(async () => {
    const me = await api.me();
    setCurrentActor(me.actor);
    setSpaces(me.spaces);
    setCueSummary(me.cue_summary);
    return me;
  }, []);

  const refreshActors = useCallback(async () => {
    try {
      const list = await api.listActors();
      setAllActors(list);
    } catch {
      // 次要信息失败不阻塞主流程
    }
  }, []);

  /** 初始化引导检查：health -> auth/me */
  const bootstrap = useCallback(async () => {
    setBootState('loading');
    setBootError(null);
    try {
      const health = await api.health();
      if (health.needs_setup) {
        setBootState('needs_setup');
        return;
      }
      try {
        await refreshMe();
        setBootState('ready');
        void refreshActors();
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 401 || err.code === 'UNAUTHORIZED')) {
          setBootState('unauthenticated');
          return;
        }
        throw err;
      }
    } catch (err) {
      setBootState('error');
      setBootError(err instanceof ApiClientError ? err.message : '无法连接 CueDo 服务端，请稍后重试');
    }
  }, [refreshMe, refreshActors]);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  /** 加载全局 ⚡ Cue 我的数据 */
  const loadGlobalCue = useCallback(async () => {
    setGlobalCueLoading(true);
    try {
      const res = await api.globalCue();
      setGlobalCueItems(res.cue_items);
      setGlobalDoingItems(res.doing_items);
    } catch (err) {
      notify('error', err instanceof ApiClientError ? err.message : '加载 Cue 聚合列表失败');
    } finally {
      setGlobalCueLoading(false);
    }
  }, [notify]);

  /** 加载当前 Space 成员与任务列表 */
  const loadCurrentSpaceData = useCallback(
    async (slug: string, activeFilters: SpaceFilters, silent = false) => {
      if (!silent) setSpaceLoading(true);
      try {
        const [detail, itemsRes] = await Promise.all([
          api.getSpace(slug),
          api.listItems(slug, {
            keyword: activeFilters.keyword.trim() || undefined,
            tag: activeFilters.tag || undefined,
            assignee: activeFilters.assignee || undefined,
            priority: activeFilters.priority || undefined,
            include_canceled: activeFilters.includeCanceled || undefined,
            limit: 200,
          }),
        ]);
        setSpaceMembers(detail.members);
        setSpaceItems(itemsRes.items);
        setSpaceTotal(itemsRes.total);
      } catch (err) {
        if (err instanceof ApiClientError && (err.status === 403 || err.status === 404)) {
          notify('error', '目标空间不存在或无权访问，已返回 Cue 我的');
          navigate('/cue', { replace: true });
        } else {
          notify('error', err instanceof ApiClientError ? err.message : '加载空间任务失败');
        }
      } finally {
        if (!silent) setSpaceLoading(false);
      }
    },
    [notify, navigate],
  );

  // 切换路由时重置筛选并加载对应视图数据（仅依赖原始值，杜绝引用抖动重复拉取）
  const routePage = route.page;
  const currentSpaceSlug = route.page === 'space' ? route.slug : null;
  useEffect(() => {
    setFilters(EMPTY_FILTERS);
    setDrawerTarget(null);
  }, [currentSpaceSlug]);

  useEffect(() => {
    if (bootState !== 'ready') return;
    if (routePage === 'cue') {
      void loadGlobalCue();
    } else if (routePage === 'space' && currentSpaceSlug) {
      void loadCurrentSpaceData(currentSpaceSlug, filters);
    } else if (routePage === 'login' || routePage === 'setup') {
      navigate('/cue', { replace: true });
    }
  }, [bootState, routePage, currentSpaceSlug, filters, loadGlobalCue, loadCurrentSpaceData, navigate]);

  // 打开抽屉时加载对应空间成员（用于 /cue 页直接跨空间打开活快照）
  const drawerSpaceKey = drawerTarget?.spaceKey ?? null;
  useEffect(() => {
    if (!drawerSpaceKey) return;
    if (currentSpaceSlug && drawerSpaceKey === currentSpaceSlug) {
      setDrawerMembers(spaceMembers);
      return;
    }
    let active = true;
    api
      .getSpace(drawerSpaceKey)
      .then((detail) => {
        if (active) setDrawerMembers(detail.members);
      })
      .catch(() => {
        if (active) setDrawerMembers([]);
      });
    return () => {
      active = false;
    };
  }, [drawerSpaceKey, currentSpaceSlug, spaceMembers]);

  // --- SSE 实时同步（防抖合并刷新） ---
  const routeRef = useRef(route);
  const filtersRef = useRef(filters);
  const drawerRef = useRef(drawerTarget);
  routeRef.current = route;
  filtersRef.current = filters;
  drawerRef.current = drawerTarget;

  useEffect(() => {
    if (bootState !== 'ready') return;

    let refreshTimer: number | null = null;
    const scheduleRefresh = (event: SseEvent) => {
      if (event.event === 'connected' || event.event === 'heartbeat') return;

      // 若抽屉正打开受影响任务，立刻触发抽屉刷新
      if (
        drawerRef.current &&
        'item' in event.data &&
        event.data.item &&
        (drawerRef.current.spaceKey === event.data.space_slug ||
          drawerRef.current.spaceKey === event.data.space_id) &&
        drawerRef.current.seq === event.data.item.seq
      ) {
        setDrawerRefreshToken((t) => t + 1);
      }

      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void refreshMe().catch(() => {});
        const curRoute = routeRef.current;
        if (curRoute.page === 'cue') {
          void loadGlobalCue();
        } else if (curRoute.page === 'space') {
          void loadCurrentSpaceData(curRoute.slug, filtersRef.current, true);
        }
      }, 220);
    };

    const disconnect = connectSseStream({
      onEvent: scheduleRefresh,
      onStateChange: setSseState,
    });

    return () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      disconnect();
    };
  }, [bootState, refreshMe, loadGlobalCue, loadCurrentSpaceData]);

  // 持久化视图偏好与列表分组方式
  const handleChangeViewMode = (mode: SpaceViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // 忽略
    }
  };

  const handleChangeListGroupBy = (mode: ListGroupBy) => {
    setListGroupBy(mode);
    try {
      localStorage.setItem(LIST_GROUP_BY_KEY, mode);
    } catch {
      // 忽略
    }
  };

  /** Space 内通用乐观更新（用于表格行内 1 秒直改分级/状态/负责人与看板拖拽，失败/409 自动回滚或同步） */
  const handleOptimisticItemPatch = async (
    item: ItemWithRelations,
    payload: Omit<UpdateItemRequest, 'expected_version'>,
    optimisticPatch: Partial<ItemWithRelations>,
    errorFallback: string,
  ) => {
    if (!currentSpaceSlug) return;
    const prevSnapshot = spaceItems;

    // 乐观更新本地视图
    setSpaceItems((prev) =>
      prev.map((it) => (it.id === item.id ? { ...it, ...optimisticPatch } : it)),
    );

    try {
      const res = await api.updateItem(currentSpaceSlug, item.seq, {
        expected_version: item.version,
        ...payload,
      });
      setSpaceItems((prev) => prev.map((it) => (it.id === item.id ? res.item : it)));
      if (drawerTarget && drawerTarget.seq === item.seq) {
        setDrawerRefreshToken((t) => t + 1);
      }
      void refreshMe().catch(() => {});
    } catch (err) {
      if (err instanceof ApiClientError && err.versionConflict) {
        const latest = err.versionConflict.latest_item;
        setSpaceItems((prev) => prev.map((it) => (it.id === item.id ? latest : it)));
        notify('info', '任务版本已变更，已同步最新状态');
      } else {
        // 失败完整回滚
        setSpaceItems(prevSnapshot);
        notify('error', err instanceof ApiClientError ? err.message : errorFallback);
      }
    }
  };

  /** Space 内乐观更新任务状态（用于行内状态微胶囊快切 / Cue 通过 / 4 列看板拖拽） */
  const handleOptimisticStatusChange = async (item: ItemWithRelations, nextStatus: ItemStatus) => {
    if (item.status === nextStatus) return;
    await handleOptimisticItemPatch(
      item,
      { status: nextStatus },
      { status: nextStatus },
      '更新状态失败，已回滚',
    );
  };

  /** Space 内乐观更新问题分级（用于表格行内 P0~P3 快选） */
  const handleOptimisticPriorityChange = async (
    item: ItemWithRelations,
    nextPriority: ItemPriority,
  ) => {
    if (item.priority === nextPriority) return;
    await handleOptimisticItemPatch(
      item,
      { priority: nextPriority },
      { priority: nextPriority },
      '更新问题分级失败，已回滚',
    );
  };

  /** Space 内乐观更新负责人（用于表格行内 1 秒指派或取消指派） */
  const handleOptimisticAssigneeChange = async (
    item: ItemWithRelations,
    nextAssigneeId: string | null,
  ) => {
    if ((item.assignee_id ?? null) === nextAssigneeId) return;
    const nextAssignee = nextAssigneeId
      ? (spaceMembers.find((m) => m.actor_id === nextAssigneeId)?.actor ??
        actorMap.get(nextAssigneeId) ??
        null)
      : null;
    await handleOptimisticItemPatch(
      item,
      { assignee_id: nextAssigneeId },
      { assignee_id: nextAssigneeId, assignee: nextAssignee },
      '更新负责人失败，已回滚',
    );
  };

  /** 全局 ⚡ Cue 我的页面快捷流转（通过 Done / 退回 Todo） */
  const handleGlobalQuickStatus = async (item: ItemWithRelations, status: 'done' | 'todo') => {
    const spaceKey = item.space_slug ?? item.space_id;
    try {
      await api.updateItem(spaceKey, item.seq, {
        expected_version: item.version,
        status,
      });
      notify('success', status === 'done' ? `已通过 #${item.seq}` : `已退回 #${item.seq} 到 Todo`);
      await Promise.all([loadGlobalCue(), refreshMe()]);
      if (drawerTarget && drawerTarget.seq === item.seq) {
        setDrawerRefreshToken((t) => t + 1);
      }
    } catch (err) {
      notify('error', err instanceof ApiClientError ? err.message : '操作失败');
      void loadGlobalCue();
    }
  };

  /** 底部万能输入框执行完毕后刷新列表、红点与抽屉 */
  const handleCommandExecuted = (_response: CommandResponse) => {
    if (currentSpaceSlug) {
      void loadCurrentSpaceData(currentSpaceSlug, filters, true);
    }
    void refreshMe().catch(() => {});
    if (drawerTarget) {
      setDrawerRefreshToken((t) => t + 1);
    }
  };

  /** 抽屉内活快照变更后即时同步回列表与红点 */
  const handleDrawerItemChanged = useCallback(
    (updated: ItemWithRelations) => {
      setSpaceItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      if (routeRef.current.page === 'cue') {
        void loadGlobalCue();
      }
      void refreshMe().catch(() => {});
    },
    [loadGlobalCue, refreshMe],
  );

  // 稳定传递给抽屉与弹窗的回调引用，避免父组件重渲染导致子组件不必要重置
  const handleCloseDrawer = useCallback(() => setDrawerTarget(null), []);
  const handleSelectDrawerSeq = useCallback(
    (nextSeq: number) => setDrawerTarget((prev) => (prev ? { ...prev, seq: nextSeq } : null)),
    [],
  );
  const handleCloseCreateSpace = useCallback(() => setCreateSpaceOpen(false), []);
  const handleCloseSpaceSettings = useCallback(() => setSpaceSettingsOpen(false), []);
  const handleCloseGlobalSettings = useCallback(() => setGlobalSettingsOpen(false), []);
  const handleActorsChanged = useCallback(() => {
    void refreshActors();
  }, [refreshActors]);

  /** 退出登录 */
  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // 忽略
    }
    setCurrentActor(null);
    setSpaces([]);
    setDrawerTarget(null);
    setBootState('unauthenticated');
    navigate('/login', { replace: true });
  };

  // 当前 Space 是否存在激活的筛选条件
  const isSpaceFiltered = Boolean(
    filters.keyword.trim() ||
      filters.tag ||
      filters.assignee ||
      filters.priority ||
      filters.includeCanceled,
  );

  /** 将示例或列快捷指令注入底部万能输入框并自动聚焦 */
  const handlePrefillCommand = useCallback((text: string) => {
    setCommandPrefill({ text, nonce: Date.now() + Math.random() });
  }, []);

  /** 看板列头 + 按钮快捷新建引导 */
  const handleQuickCreateInColumn = useCallback(
    (col: BoardColumn) => {
      const hintMap: Record<BoardColumn, string> = {
        todo: '',
        doing: '开始处理：',
        cue: 'Cue 确认：',
        done: '已完成：',
      };
      handlePrefillCommand(hintMap[col]);
    },
    [handlePrefillCommand],
  );

  // 当前 Space 已有标签汇总（用于筛选下拉）
  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const item of spaceItems) {
      for (const t of item.tags) set.add(t);
    }
    return Array.from(set).sort();
  }, [spaceItems]);

  // 当前聚焦在抽屉的任务（传给底部万能输入框作为 focused_item_seq）
  const focusedItem = useMemo(() => {
    if (!drawerTarget || !currentSpaceSlug || drawerTarget.spaceKey !== currentSpaceSlug) {
      return null;
    }
    return spaceItems.find((i) => i.seq === drawerTarget.seq) ?? null;
  }, [drawerTarget, currentSpaceSlug, spaceItems]);

  const renderContent = () => {
    // ================= 特殊入口路由（邀请页优先于登录态判断） =================
    if (route.page === 'invite') {
      return (
        <>
          <InvitePage
            token={route.token}
            theme={theme}
            onToggleTheme={toggleTheme}
            onJoined={async (spaceSlug) => {
              try {
                await refreshMe();
                void refreshActors();
                setBootState('ready');
                navigate(`/spaces/${encodeURIComponent(spaceSlug)}`, { replace: true });
                notify('success', '欢迎加入空间！');
              } catch {
                await bootstrap();
              }
            }}
            onGoHome={() => {
              navigate('/cue', { replace: true });
              void bootstrap();
            }}
          />
          <ToastStack toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    // 加载态
    if (bootState === 'loading') {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--surface-shell)]">
          <div className="size-10 rounded-xl flex items-center justify-center bg-[var(--accent-bg)] text-[var(--cue-dot)] shadow-[var(--shadow-sm)]">
            <Zap size={18} className="fill-current" />
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 size={13} className="animate-spin" />
            <span>正在连接 CueDo…</span>
          </div>
        </div>
      );
    }

    // 服务不可用错误态
    if (bootState === 'error') {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-4 text-center bg-[var(--surface-shell)]">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            无法连接到 CueDo 服务端
          </p>
          <p className="text-xs max-w-sm text-[var(--text-muted)]">{bootError}</p>
          <Button onClick={() => void bootstrap()}>
            <RefreshCw size={13} />
            <span>重新连接</span>
          </Button>
        </div>
      );
    }

    // 首次初始化引导页
    if (bootState === 'needs_setup') {
      return (
        <>
          <SetupPage
            theme={theme}
            onToggleTheme={toggleTheme}
            onCompleted={async (initialSpaceSlug) => {
              await refreshMe();
              void refreshActors();
              setBootState('ready');
              navigate(`/spaces/${encodeURIComponent(initialSpaceSlug)}`, { replace: true });
              notify('success', 'CueDo 实例初始化完成！');
            }}
          />
          <ToastStack toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    // 未登录态
    if (bootState === 'unauthenticated' || !currentActor) {
      return (
        <>
          <LoginPage
            theme={theme}
            onToggleTheme={toggleTheme}
            onSuccess={async () => {
              await refreshMe();
              void refreshActors();
              setBootState('ready');
              if (route.page === 'login' || route.page === 'setup') {
                navigate('/cue', { replace: true });
              }
            }}
          />
          <ToastStack toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    // ================= 三段式主界面（L0 冷雾灰外框 + L1 嵌入微象牙冷白工作区） =================
    const activeSidebarPage: 'cue' | 'space' = route.page === 'space' ? 'space' : 'cue';

    return (
      <div className="flex h-screen w-screen overflow-hidden bg-[var(--surface-shell)] text-[var(--text-primary)]">
        {/* 1. 左侧极简导航栏（融入 L0 外框材质） */}
        <Sidebar
          actor={currentActor}
          spaces={spaces}
          cueSummary={cueSummary}
          activePage={activeSidebarPage}
          activeSpaceSlug={activeSpace?.slug ?? currentSpaceSlug ?? undefined}
          theme={theme}
          sseState={sseState}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onSelectCue={() => navigate('/cue')}
          onSelectSpace={(slug) => navigate(`/spaces/${encodeURIComponent(slug)}`)}
          onCreateSpace={() => setCreateSpaceOpen(true)}
          onOpenGlobalSettings={() => setGlobalSettingsOpen(true)}
          onToggleTheme={toggleTheme}
          onLogout={() => void handleLogout()}
        />

        {/* 2. 中间主工作区（L1 护眼微象牙冷白 #FCFCFD 嵌入面板，桌面端呈现 Linear 经典圆角外框留白） */}
        <main
          className="flex-1 flex flex-col min-w-0 h-full md:h-[calc(100%-16px)] md:my-2 md:mr-2 md:rounded-[12px] md:border md:border-[var(--border-default)] md:shadow-[var(--shadow-workspace)] relative overflow-hidden bg-[var(--surface-workspace)]"
        >
          {route.page === 'space' && activeSpace ? (
            <>
              <SpaceHeader
                space={activeSpace}
                members={spaceMembers}
                availableTags={availableTags}
                viewMode={viewMode}
                listGroupBy={listGroupBy}
                filters={filters}
                totalCount={spaceTotal}
                onChangeViewMode={handleChangeViewMode}
                onChangeListGroupBy={handleChangeListGroupBy}
                onChangeFilters={setFilters}
                onOpenSpaceSettings={() => setSpaceSettingsOpen(true)}
                onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
              />

              <div className="flex-1 overflow-y-auto px-4 md:px-6">
                {spaceLoading && spaceItems.length === 0 ? (
                  <div className="py-24 flex items-center justify-center gap-2 text-[12.5px] text-[var(--text-muted)]">
                    <Loader2 size={14} className="animate-spin" />
                    <span>正在加载空间任务…</span>
                  </div>
                ) : viewMode === 'list' ? (
                  <TodoListView
                    items={spaceItems}
                    loading={spaceLoading}
                    isFiltered={isSpaceFiltered}
                    groupBy={listGroupBy}
                    members={spaceMembers}
                    selectedSeq={
                      drawerTarget && drawerTarget.spaceKey === activeSpace.slug
                        ? drawerTarget.seq
                        : null
                    }
                    actorMap={actorMap}
                    onSelectItem={(item) =>
                      setDrawerTarget({ spaceKey: activeSpace.slug, seq: item.seq })
                    }
                    onChangeStatus={handleOptimisticStatusChange}
                    onChangePriority={handleOptimisticPriorityChange}
                    onChangeAssignee={handleOptimisticAssigneeChange}
                    onResetFilters={() => setFilters(EMPTY_FILTERS)}
                    onSelectExample={handlePrefillCommand}
                  />
                ) : (
                  <KanbanBoardView
                    items={spaceItems}
                    isFiltered={isSpaceFiltered}
                    members={spaceMembers}
                    selectedSeq={
                      drawerTarget && drawerTarget.spaceKey === activeSpace.slug
                        ? drawerTarget.seq
                        : null
                    }
                    actorMap={actorMap}
                    onSelectItem={(item) =>
                      setDrawerTarget({ spaceKey: activeSpace.slug, seq: item.seq })
                    }
                    onMoveStatus={handleOptimisticStatusChange}
                    onResetFilters={() => setFilters(EMPTY_FILTERS)}
                    onSelectExample={handlePrefillCommand}
                    onQuickCreateInColumn={handleQuickCreateInColumn}
                  />
                )}
              </div>

              {/* 底部透明无缝悬浮万能输入框（严格居中于 L1 主工作区内部，抽屉展开时自动让出右侧空间） */}
              <CommandBar
                spaceSlug={activeSpace.slug}
                members={spaceMembers}
                items={spaceItems}
                focusedItem={focusedItem}
                drawerOpen={Boolean(drawerTarget)}
                prefill={commandPrefill}
                onCommandExecuted={handleCommandExecuted}
                onOpenItem={(seq) => setDrawerTarget({ spaceKey: activeSpace.slug, seq })}
                onNotify={notify}
              />
            </>
          ) : (
            <GlobalCueView
              cueItems={globalCueItems}
              doingItems={globalDoingItems}
              loading={globalCueLoading}
              actorMap={actorMap}
              onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
              onRefresh={() => {
                void loadGlobalCue();
                void refreshMe().catch(() => {});
              }}
              onOpenItem={(spaceKey, seq) => setDrawerTarget({ spaceKey, seq })}
              onNavigateSpace={(slug) => navigate(`/spaces/${encodeURIComponent(slug)}`)}
              onApproveDone={(item) => handleGlobalQuickStatus(item, 'done')}
              onReturnTodo={(item) => handleGlobalQuickStatus(item, 'todo')}
            />
          )}
        </main>

        {/* 3. 右侧滑出活快照抽屉（Living Snapshot Drawer） */}
        {drawerTarget && (
          <ItemSnapshotDrawer
            spaceKey={drawerTarget.spaceKey}
            seq={drawerTarget.seq}
            members={drawerMembers}
            actorMap={actorMap}
            refreshToken={drawerRefreshToken}
            onClose={handleCloseDrawer}
            onSelectSeq={handleSelectDrawerSeq}
            onItemChanged={handleDrawerItemChanged}
            onNotify={notify}
          />
        )}

        {/* 弹窗：新建 Space */}
        <CreateSpaceModal
          open={createSpaceOpen}
          onClose={handleCloseCreateSpace}
          onCreated={async (space) => {
            await refreshMe();
            navigate(`/spaces/${encodeURIComponent(space.slug)}`);
            notify('success', `已创建空间「${space.name}」`);
          }}
        />

        {/* 弹窗：空间设置 */}
        {activeSpace && (
          <SpaceSettingsModal
            open={spaceSettingsOpen}
            space={activeSpace}
            members={spaceMembers}
            currentActor={currentActor}
            actorMap={actorMap}
            onClose={handleCloseSpaceSettings}
            onUpdated={async (newSlug) => {
              await refreshMe();
              const targetSlug = newSlug ?? activeSpace.slug;
              if (newSlug) {
                navigate(`/spaces/${encodeURIComponent(newSlug)}`, { replace: true });
              }
              void loadCurrentSpaceData(targetSlug, filters, true);
            }}
            onDeleted={async () => {
              await refreshMe();
              navigate('/cue', { replace: true });
            }}
            onNotify={notify}
          />
        )}

        {/* 弹窗：全局设置（Agent / Token / LLM / 存储） */}
        <GlobalSettingsModal
          open={globalSettingsOpen}
          currentActor={currentActor}
          spaces={spaces}
          onClose={handleCloseGlobalSettings}
          onActorsChanged={handleActorsChanged}
          onNotify={notify}
        />

        {/* 右上角轻量 Toast 堆叠 */}
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  };

  return <TooltipProvider delayDuration={320}>{renderContent()}</TooltipProvider>;
}
