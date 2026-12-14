import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ChevronRight,
  CircleDot,
  Command as CommandIcon,
  Component,
  Layers,
  LayoutGrid,
  MousePointer2,
  Palette,
  PanelsTopLeft,
  RectangleEllipsis,
  RotateCcw,
  Ruler,
  Shapes,
  Type,
} from 'lucide-react';
import { NavigationIcon, SearchIcon } from '@/components/ui/WorkspaceIcons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Modal } from '@/components/ui/Modal';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { ToastStack, type ToastMessage } from '@/components/ui/Toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Brand } from '@/components/ui/Brand';
import { Notice, Specs } from './kit';
import { Examples, TaskTable, TaskElements } from './Tasks';
import { Overview, Buttons, Forms, Navigation, Overlays } from './Components';
import { Colors, Geometry, Symbols, TypeScale } from './Foundations';
import './base.css';

const groups = [
  {
    title: '',
    pages: [
      {
        id: 'workspace',
        title: '工作区预览',
        icon: Component,
        render: Workspace,
        tags: '任务 列表 看板 表格 活动历史 workspace markdown board table',
      },
      {
        id: 'overview',
        title: '组件概览',
        icon: LayoutGrid,
        render: Overview,
        tags: 'overview 组件速览',
      },
    ],
  },
  {
    title: '设计基础',
    pages: [
      {
        id: 'colors',
        title: '色彩',
        icon: Palette,
        render: Colors,
        tags: '颜色 色板 color palette tokens',
      },
      {
        id: 'type',
        title: '字体排版',
        icon: Type,
        render: TypeScale,
        tags: '文字 字号 字重 行高 typography',
      },
      {
        id: 'geometry',
        title: '间距与圆角',
        icon: Ruler,
        render: Geometry,
        tags: '阴影 材质 层级 spacing radius elevation',
      },
      {
        id: 'icons',
        title: '图标与动效',
        icon: Shapes,
        render: Symbols,
        tags: '品牌 标识 工作区图标 Logo SVG 下载 lucide icons motion 过渡',
      },
    ],
  },
  {
    title: '通用组件',
    pages: [
      {
        id: 'buttons',
        title: '按钮',
        icon: MousePointer2,
        render: Buttons,
        tags: 'button 操作 图标按钮 禁用 焦点 悬停 加载',
      },
      {
        id: 'forms',
        title: '输入与选择',
        icon: RectangleEllipsis,
        render: Forms,
        tags: 'input textarea select switch 单选 多选 表单 复选框 开关 搜索 checkbox radio',
      },
      {
        id: 'navigation',
        title: '导航与切换',
        icon: PanelsTopLeft,
        render: Navigation,
        tags: '导航栏 菜单 标签 键帽 筛选 tabs badge menu segmented',
      },
      {
        id: 'overlays',
        title: '浮层与反馈',
        icon: Layers,
        render: Overlays,
        tags: '弹窗 抽屉 浮层 提示 骨架 消息 加载 dialog sheet toast alert skeleton tooltip popover',
      },
    ],
  },
  {
    title: '业务组件',
    pages: [
      {
        id: 'tasks',
        title: '任务与协作',
        icon: CircleDot,
        render: TaskElements,
        tags: '任务 状态 优先级 分级 负责人 参与者 头像 新建任务 Markdown 列表 看板 task status priority actor avatar cue agent',
      },
    ],
  },
];
const pages = groups.flatMap((g) => g.pages);
function current() {
  return pages.find((p) => p.id === location.hash.slice(1)) ?? pages[0]!;
}
function Workspace() {
  return (
    <div className="stack workspace-box">
      <TaskTable workspace />
    </div>
  );
}

function SearchModal({ close }: { close: () => void }) {
  const [term, set] = useState('');
  const found = pages.filter((p) =>
    (p.title + ' ' + p.tags).toLowerCase().includes(term.trim().toLowerCase()),
  );
  return (
    <Modal title="搜索组件" open onClose={close}>
      <div className="stack finder">
        <div className="searchbox">
          <SearchIcon size={17} />
          <Input
            autoFocus
            value={term}
            aria-label="搜索组件"
            placeholder="按组件名称或用途搜索"
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && found[0]) {
                location.hash = found[0].id;
                close();
              }
            }}
          />
        </div>
        <div>
          {found.map((p) => (
            <a className="result" key={p.id} href={'#' + p.id} onClick={close}>
              <p.icon size={16} />
              {p.title}
              <ChevronRight size={14} className="ml-auto" />
            </a>
          ))}
          {!found.length && <div className="empty">没有匹配的组件</div>}
        </div>
      </div>
    </Modal>
  );
}

function Layout() {
  const [page, setPage] = useState(current);
  const [specs, showSpecs] = useState(false);
  const [overlay, open] = useState<'menu' | 'search' | 'reset' | null>(null);
  const [revision, reset] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const count = useRef(0);
  const dismiss = useCallback(
    (id: string) => setToasts((prev) => prev.filter((item) => item.id !== id)),
    [],
  );
  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'success') => {
    const item = { id: String(++count.current), text, tone };
    setToasts((prev) => [...prev.slice(-1), item]);
  }, []);
  const close = () => open(null);
  const workspace = page.id === 'workspace';
  const content = useRef<HTMLElement>(null);

  useEffect(() => {
    const navigate = () => {
      setPage(current());
      close();
      content.current?.scrollTo(0, 0);
    };
    const keys = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]')
      ) {
        e.preventDefault();
        open('search');
      }
    };
    window.addEventListener('hashchange', navigate);
    window.addEventListener('keydown', keys);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('keydown', keys);
    };
  }, []);
  useEffect(() => {
    document.title = page.title + ' · CueDo Light';
  }, [page]);
  const sidebar = (
    <nav aria-label="组件目录">
      <a href="#overview" className="kit-brand" onClick={close}>
        <Brand compact />
        <span className="note">设计系统</span>
      </a>
      <button className="find" onClick={() => open('search')}>
        <SearchIcon size={16} />
        搜索组件<Kbd>{navigator.platform.includes('Mac') ? <CommandIcon size={11} /> : 'Ctrl '}K</Kbd>
      </button>
      {groups.map((group) => (
        <div className="nav-group" key={group.title}>
          {group.title && <div className="nav-label">{group.title}</div>}
          {group.pages.map(({ id, icon: Icon, title }) => (
            <a
              key={id}
              href={'#' + id}
              onClick={close}
              aria-current={page.id === id ? 'page' : undefined}
            >
              <Icon size={17} strokeWidth={1.75} />
              {title}
            </a>
          ))}
        </div>
      ))}
      <Button variant="ghost" className="reset-demo" onClick={() => open('reset')}>
        <RotateCcw size={14} />
        重置示例
      </Button>
    </nav>
  );
  const specSwitch = (
    <label className="row specs-toggle">
      <Switch checked={specs} onCheckedChange={showSpecs} />
      规格标注
    </label>
  );
  return (
    <Notice.Provider value={notify}>
      <header className="top">
        <Button
          variant="ghost"
          size="icon"
          className="open-menu"
          onClick={() => open('menu')}
          aria-label="组件目录"
        >
          <NavigationIcon size={20} />
        </Button>
        <Brand compact />
        <span className="note">设计系统</span>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => open('reset')}>
          <RotateCcw size={14} />
          重置示例
        </Button>
      </header>
      <div className="canvas">
        <aside>{sidebar}</aside>
        <main ref={content} aria-label={page.title}>
          <div className={workspace ? 'workspace-page' : 'page'}>
            {page.id !== 'overview' && !workspace && (
              <div className="line page-title">
                <h1>{page.title}</h1>
                {specSwitch}
              </div>
            )}
            <Specs.Provider value={specs}>
              <Examples key={revision}>
                {page.id === 'overview' ? <Overview toggle={specSwitch} /> : <page.render />}
              </Examples>
            </Specs.Provider>
          </div>
        </main>
      </div>
      {overlay === 'search' && <SearchModal close={close} />}
      <Sheet
        open={overlay === 'menu'}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <SheetContent side="left" className="menu-sheet" showCloseButton>
          <SheetTitle>组件目录</SheetTitle>
          <SheetDescription className="sr-only">选择要预览的组件</SheetDescription>
          {sidebar}
        </SheetContent>
      </Sheet>
      <Modal
        title="重置示例？"
        subtitle="还原本页控件和全部示例任务，保留规格标注偏好。"
        open={overlay === 'reset'}
        onClose={close}
      >
        <div className="row justify-end p-5">
          <Button variant="outline" onClick={close}>
            取消
          </Button>
          <Button
            onClick={() => {
              reset((v) => v + 1);
              close();
              setToasts([]);
              notify('已还原示例');
            }}
          >
            重置
          </Button>
        </div>
      </Modal>
      <div role="status">
        <ToastStack toasts={toasts} onDismiss={dismiss} />
      </div>
    </Notice.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <TooltipProvider>
    <Layout />
  </TooltipProvider>,
);
