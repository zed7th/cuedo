import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  Check,
  CircleCheck,
  Ellipsis,
  Info,
  Loader2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AddIcon, SearchIcon } from '@/components/ui/WorkspaceIcons';
import { Button } from '@/components/ui/button';
import { CustomCheckbox } from '@/components/ui/CustomCheckbox';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Textarea } from '@/components/ui/textarea';
import { Modal } from '@/components/ui/Modal';
import { CustomSelect } from '@/components/ui/CustomSelect';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Hint, Notice, Panel } from './kit';
import { Hero } from './Foundations';
import { NewTask, Status, TaskFilter, TaskTable, ViewPicker, useDemo } from './Tasks';

function StarButton() {
  const [saved, set] = useState(false);
  return (
    <Hint text={saved ? '取消收藏' : '收藏'}>
      <Button
        size="icon"
        variant="outline"
        aria-label="收藏"
        aria-pressed={saved}
        onClick={() => set(!saved)}
      >
        <Star size={16} fill={saved ? 'currentColor' : 'none'} />
      </Button>
    </Hint>
  );
}
function More() {
  const { tasks, setDraft } = useDemo();
  const [saved, set] = useState(false);
  const notify = useContext(Notice);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="更多操作">
          <Ellipsis size={18} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => setDraft(tasks[0]!)}>
          查看最新任务
          <ArrowRight size={14} />
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            set(!saved);
            notify(saved ? '已取消置顶' : '已置顶此示例');
          }}
        >
          {saved ? '取消置顶' : '置顶示例'}
          {saved && <Check size={14} />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Controls() {
  const [checked, set] = useState(true);
  const [enabled, toggle] = useState(true);
  const [opt, pick] = useState('all');
  return (
    <div className="row roomy controls">
      <CustomCheckbox label="全选" checked={checked} onChange={set} />
      <label className="row">
        <Switch checked={enabled} onCheckedChange={toggle} />
        提醒
      </label>
      <CustomSelect
        className="w-30"
        ariaLabel="可见范围"
        options={[
          { value: 'all', label: '所有人' },
          { value: 'me', label: '仅自己' },
          { value: 'team', label: '团队成员' },
        ]}
        value={opt}
        onChange={pick}
      />
    </div>
  );
}

export function Overview({ toggle }: { toggle?: ReactNode }) {
  const { tasks, setDraft } = useDemo();
  return (
    <>
      <Hero />
      <div className="overview-title">
        <h2>组件速览</h2>
        {toggle}
      </div>
      <div className="panels">
        <Panel title="按钮" name="Button" to="buttons" meta="高度 32 px · 圆角 6 px · 间距 6 px">
          <div className="row example-buttons">
            <NewTask />
            <Button variant="secondary" onClick={() => setDraft(tasks[0]!)}>
              详情
            </Button>
            <StarButton />
            <More />
          </div>
        </Panel>
        <Panel
          title="选择控件"
          name="Controls"
          to="forms"
          meta="复选框 16 px · 开关 34 × 20 px · 下拉框 32 px"
        >
          <Controls />
        </Panel>
        <TaskTable />
        <Panel title="任务创建" name="Create task" to="tasks" meta="支持预览与连续创建">
          <NewTask />
        </Panel>
        <Panel title="反馈" name="Feedback" to="overlays" meta="提示在 3.2 秒后消失，错误提示保留 5 秒">
          <Toasts />
        </Panel>
      </div>
    </>
  );
}

function Pending() {
  const [busy, set] = useState(false);
  const notify = useContext(Notice);
  useEffect(() => {
    if (!busy) return;
    const timeout = window.setTimeout(() => {
      notify('示例已保存');
      set(false);
    }, 1400);
    return () => window.clearTimeout(timeout);
  }, [busy, notify]);
  return (
    <Button disabled={busy} onClick={() => set(true)}>
      {busy ? (
        <>
          <Loader2 size={15} className="spin" />
          保存中
        </>
      ) : (
        '保存示例'
      )}
    </Button>
  );
}
function Confirm() {
  const [open, set] = useState(false);
  const notify = useContext(Notice);
  return (
    <>
      <Button variant="destructive" onClick={() => set(true)}>
        <Trash2 size={15} />
        删除
      </Button>
      <Modal
        open={open}
        onClose={() => set(false)}
        title="删除示例附件？"
        subtitle="仅演示确认操作，不会删除文件。"
        maxWidthClass="max-w-sm"
      >
        <div className="row justify-end p-5">
          <Button variant="outline" onClick={() => set(false)}>
            取消
          </Button>
          <Button
            variant="destructive-solid"
            onClick={() => {
              set(false);
              notify('已确认删除示例附件');
            }}
          >
            确认删除
          </Button>
        </div>
      </Modal>
    </>
  );
}
export function Buttons() {
  const notify = useContext(Notice);
  return (
    <div className="panels">
      <Panel wide title="操作层级" name="Variants" meta="主按钮使用深墨底色，危险操作需要确认">
        <div className="row roomy">
          <NewTask />
          <Button variant="secondary" onClick={() => notify('已应用次要操作', 'info')}>
            次要按钮
          </Button>
          <Button variant="outline" onClick={() => notify('已选择描边按钮', 'info')}>
            描边按钮
          </Button>
          <Button variant="ghost" onClick={() => notify('已取消', 'info')}>
            取消
          </Button>
          <Confirm />
          <Button variant="cue" onClick={() => notify('示例已提交验收')}>
            <Status value="cue" />
          </Button>
        </div>
      </Panel>
      <Panel wide title="尺寸" name="Size" meta="高度 24 / 28 / 32 / 36 px，触屏加大点击区域">
        <div className="row roomy">
          {(['xs', 'sm', 'default', 'lg'] as const).map((size, i) => (
            <Button
              key={size}
              size={size}
              onClick={() => notify('按钮高度 ' + [24, 28, 32, 36][i] + ' px', 'info')}
            >
              <AddIcon size={14} />
              {['迷你', '紧凑', '标准', '大号'][i]}
            </Button>
          ))}
        </div>
      </Panel>
      <Panel title="图标操作" name="Icon" meta="悬停或聚焦查看提示">
        <div className="row">
          <StarButton />
          <More />
          <TaskFilter />
        </div>
      </Panel>
      <Panel title="加载与禁用" name="Loading" meta="保存时禁用重复提交">
        <div className="row">
          <Pending />
          <Button disabled>不可用</Button>
        </div>
      </Panel>
      <Panel wide title="交互状态" name="States" meta="键盘 Tab 可聚焦上方真实控件">
        <div className="row roomy">
          {['默认', '悬停', '按下', '键盘聚焦', '已选择', '禁用'].map((t, i) => (
            <div className="state-cell" key={t}>
              <span className={'state s' + i}>
                <Bookmark size={15} />
                收藏
              </span>
              <span className="note">{t}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function Forms() {
  const [text, set] = useState('');
  const [name, setName] = useState('');
  const [valid, check] = useState(false);
  const [search, query] = useState('');
  const [pick, choose] = useState('all');
  const { tasks, setDraft } = useDemo();
  const notify = useContext(Notice);
  const results = tasks.filter((t) => t.title.includes(search.trim()));
  const error = valid && !name.trim();
  return (
    <div className="panels">
      <Panel title="文本输入" name="Input" meta="提交空值可查看校验提示">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            check(true);
            if (name.trim()) notify('示例名称已保存');
          }}
        >
          <label>
            空间名称
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={error}
              placeholder="填写空间名称"
            />
          </label>
          {error && (
            <span role="alert" className="error">
              请填写空间名称
            </span>
          )}
          <div>
            <Button type="submit">保存</Button>
          </div>
        </form>
      </Panel>
      <Panel title="多行文本" name="Textarea" meta="最多 160 字 · 允许拖动调整高度">
        <label>
          任务说明
          <Textarea
            rows={3}
            value={text}
            onChange={(e) => set(e.target.value)}
            maxLength={160}
            placeholder="补充要求、验收条件或参考链接…"
          />
        </label>
        <div className="note text-right">{text.length} / 160</div>
      </Panel>
      <Panel title="选择控件" name="Controls" meta="开关即时切换 · 下拉菜单支持方向键">
        <Controls />
        <div className="row roomy">
          <CustomCheckbox checked={false} disabled label="不可用" onChange={() => {}} />
          <Switch disabled aria-label="禁用开关" />
        </div>
      </Panel>
      <Panel title="单选组" name="Radio group" meta="方向键切换选项">
        <fieldset>
          <legend>接收通知</legend>
          <div className="row roomy">
            {[
              ['all', '全部'],
              ['cue', '仅 Cue'],
              ['off', '关闭'],
            ].map(([v, t]) => (
              <label key={v} className="row">
                <input
                  type="radio"
                  name="notification"
                  checked={v === pick}
                  onChange={() => choose(v!)}
                />
                {t}
              </label>
            ))}
          </div>
        </fieldset>
      </Panel>
      <Panel title="搜索任务" name="Search" wide meta="从当前示例中按标题查找，点击结果查看详情">
        <div className="searchbox">
          <SearchIcon size={16} />
          <Input
            value={search}
            onChange={(e) => query(e.target.value)}
            aria-label="搜索任务"
            placeholder="输入任务名称"
          />
          {search && (
            <Button variant="ghost" size="icon-sm" aria-label="清除搜索" onClick={() => query('')}>
              <X size={14} />
            </Button>
          )}
        </div>
        <div>
          {results.map((t) => (
            <button key={t.seq} className="result" onClick={() => setDraft(t)}>
              <span className="note">{t.seq}</span>
              {t.title}
            </button>
          ))}
          {!results.length && <div className="note">没有匹配的任务</div>}
        </div>
      </Panel>
    </div>
  );
}

export function Navigation() {
  const { view } = useDemo();
  return (
    <div className="panels">
      <Panel title="视图切换" name="Segmented" wide meta="高度 32 px · 灰底与加粗文字标记当前视图">
        <div className="line">
          <ViewPicker />
          <Button asChild variant="outline">
            <a href="#workspace">
              预览{{ board: '看板', table: '表格', list: '列表' }[view]}
              <ArrowRight size={14} />
            </a>
          </Button>
        </div>
      </Panel>
      <Panel title="页签" name="Tabs" wide meta="支持左右方向键导航">
        <Tabs defaultValue="task">
          <TabsList variant="underline" aria-label="任务分区">
            <TabsTrigger value="task">任务详情</TabsTrigger>
            <TabsTrigger value="records">操作记录</TabsTrigger>
            <TabsTrigger value="files">附件</TabsTrigger>
          </TabsList>
          <TabsContent value="task">调整列表行高，让任务标题与负责人保持对齐。</TabsContent>
          <TabsContent value="records">林夏将这项任务的状态更新为进行中。</TabsContent>
          <TabsContent value="files">这项任务还没有附件。</TabsContent>
        </Tabs>
      </Panel>
      <Panel title="菜单与筛选" name="Menu" meta="菜单内距 4 px · 选项最小高度 32 px">
        <div className="row">
          <TaskFilter />
          <More />
        </div>
      </Panel>
      <Panel title="标签与键帽" name="Badge" meta="标签用于归类，键帽提示快捷操作">
        <div className="row">
          <Badge>设计</Badge>
          <Badge variant="outline">移动端</Badge>
          <Badge variant="doing">Web</Badge>
          <Kbd>⌘ K</Kbd>
          <Kbd>Esc</Kbd>
        </div>
      </Panel>
    </div>
  );
}

function Toasts() {
  const notify = useContext(Notice);
  return (
    <div className="row">
      <Button variant="success" onClick={() => notify('已保存任务修改')}>
        <CircleCheck size={15} />
        成功
      </Button>
      <Button variant="secondary" onClick={() => notify('任务正在同步', 'info')}>
        <Info size={15} />
        提示
      </Button>
      <Button variant="destructive" onClick={() => notify('保存失败，请稍后重试', 'error')}>
        <AlertCircle size={15} />
        错误
      </Button>
    </div>
  );
}
export function Overlays() {
  const { setDraft, tasks } = useDemo();
  const [loading, set] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div className="panels">
      <Panel title="弹窗与抽屉" name="Dialog / Sheet" wide meta="按 Esc 关闭，抽屉从右侧滑入">
        <div className="row">
          <NewTask />
          <Button variant="secondary" onClick={() => setDraft(tasks[0]!)}>
            任务抽屉
          </Button>
          <Confirm />
        </div>
      </Panel>
      <Panel title="气泡与提示" name="Popover" meta="工具提示延迟 320 ms">
        <div className="row">
          <TaskFilter />
          <Hint text="也可以用 Tab 键聚焦">
            <Button variant="outline">悬停查看提示</Button>
          </Hint>
        </div>
      </Panel>
      <Panel title="消息提示" name="Toast" meta="提示可以提前关闭">
        <Toasts />
      </Panel>
      <Panel
        wide
        title="加载骨架"
        name="Skeleton"
        extra={
          <Button
            variant="secondary"
            onClick={() => {
              set(true);
              timer.current = window.setTimeout(() => set(false), 2000);
            }}
            disabled={loading}
          >
            {loading ? '加载中' : '模拟加载'}
          </Button>
        }
        meta="保持任务行高度，减少内容跳动"
      >
        <div aria-busy={loading}>
          {tasks.slice(0, 3).map((t) => (
            <div key={t.seq} className="result">
              {loading ? (
                <>
                  <i className="bone short" />
                  <i className="bone" />
                </>
              ) : (
                <>
                  <Status value={t.status} />
                  {t.title}
                </>
              )}
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="内联提示" name="Alert" wide meta="图标和文本共同传达状态">
        <div className="row cue-preview">
          <AlertCircle size={16} />
          此任务有新版本，保存前请确认最新进度。
        </div>
      </Panel>
    </div>
  );
}
