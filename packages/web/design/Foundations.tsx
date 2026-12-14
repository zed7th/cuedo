import { useState } from 'react';
import {
  Copy,
  Download,
  Ellipsis,
  Eye,
  Hand,
  MessageSquare,
  PanelRight,
  Pencil,
  Play,
  Tag,
  Trash2,
  UserRound,
  X,
  Check,
} from 'lucide-react';
import * as glyphs from '@/components/ui/WorkspaceIcons';
import mark from '@/assets/cuedo.svg';
import { Brand } from '@/components/ui/Brand';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Hint, Panel, useCopy } from './kit';

const surfaces = [
  ['工作区外框与侧栏', 'surface-shell'],
  ['工作区', 'surface-workspace'],
  ['卡片', 'surface-card'],
  ['悬停', 'surface-hover'],
  ['选中行', 'surface-active'],
  ['选中视图', 'surface-view-selected'],
  ['边线', 'border-default'],
  ['焦点', 'ring'],
  ['主操作', 'accent-bg'],
  ['主操作悬停', 'accent-bg-hover'],
  ['控件边框', 'control-border'],
  ['行分隔线', 'border-subtle'],
  ['主操作按下', 'accent-bg-active'],
  ['焦点边框', 'ring-border'],
  ['强调边线', 'border-strong'],
  ['代码底色', 'bg-code'],
  ['列表分组与看板列', 'surface-section'],
  ['属性面板', 'surface-panel'],
] as const;
const text = [
  ['主文字', 'text-primary'],
  ['次文字', 'text-secondary'],
  ['辅助文字', 'text-muted'],
  ['反色文字', 'accent-fg'],
] as const;
const states = [
  ['进行中', 'doing-color'],
  ['Cue 提醒', 'cue-color'],
  ['已完成', 'done-color'],
  ['危险', 'danger-color'],
] as const;
type ColorEntry = (typeof surfaces | typeof text | typeof states)[number];

function colorOf(key: string) {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue('--' + key)
    .trim()
    .toUpperCase();
  return value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value;
}
function ColorChip({ entry, small = false }: { entry: ColorEntry; small?: boolean }) {
  const copy = useCopy();
  const [label, key] = entry;
  const value = colorOf(key);
  return (
    <Hint text={small ? label + '  ' + value + ' · 复制色值' : '复制 ' + value}>
      <button
        className={small ? 'chip' : 'swatch'}
        onClick={() => copy(value)}
        aria-label={'复制' + label + '色值 ' + value}
      >
        <span className="paint" style={{ backgroundColor: value }} />
        {!small && (
          <>
            <span className="line">
              {label}
              <Copy size={13} />
            </span>
            <code>{value}</code>
            <small>--{key}</small>
          </>
        )}
      </button>
    </Hint>
  );
}

export function Hero() {
  return (
    <div className="hero">
      <div>
        <h1>CueDo Light</h1>
        <p>浅色项目工作区 · 点击色块复制色值</p>
      </div>
      <div className="chips">
        {[text[0], surfaces[8], surfaces[5], states[1], states[2], states[3]].map((c) => (
          <ColorChip entry={c} key={c[1]} small />
        ))}
      </div>
    </div>
  );
}

export function Colors() {
  return (
    <div className="panels">
      {(
        [
          ['表面与交互', surfaces],
          ['文字', text],
          ['任务与反馈', states],
        ] as const
      ).map(([name, colors]) => (
        <Panel key={name} wide title={name} meta="sRGB · 十六进制色值">
          <div className="color-grid">
            {colors.map((c) => (
              <ColorChip entry={c} key={c[1]} />
            ))}
          </div>
        </Panel>
      ))}
    </div>
  );
}

const fontRows = [
  ['页面标题', 20, 28, 600, 'CueDo Light'],
  ['空间标题', 15, 22, 600, '产品研发'],
  ['正文', 14, 21, 400, '需要我验收的任务'],
  ['任务标题', 13, 20, 500, '优化登录页的移动端布局'],
  ['控件文字', 13, 20, 500, '新建任务'],
  ['辅助说明', 12, 18, 400, '由 Codex 更新于 5 分钟前'],
  ['等宽数字', 12, 18, 500, '128　v3　2026-12-13'],
] as const;
export function TypeScale() {
  const [sample, setSample] = useState('');
  return (
    <div className="panels">
      <Panel title="字阶预览" wide meta="系统字体 · PingFang SC · Microsoft YaHei · sans-serif">
        <Input
          aria-label="试排文字"
          value={sample}
          maxLength={80}
          onChange={(e) => setSample(e.target.value)}
          placeholder="输入一段中英文，预览不同字阶"
        />
        <div>
          {fontRows.map(([name, size, height, weight, content]) => (
            <div className="type-line" key={name}>
              <span className="note">{name}</span>
              <span
                style={{
                  fontSize: size,
                  lineHeight: height + 'px',
                  fontWeight: weight,
                  fontVariantNumeric: name === '等宽数字' ? 'tabular-nums' : 'normal',
                  letterSpacing: size > 20 ? '-.035em' : 'normal',
                }}
              >
                {sample || content}
              </span>
              <code>
                {size} / {height} px　{weight}
              </code>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
export function Geometry() {
  return (
    <div className="panels">
      <Panel title="间距" name="Spacing" meta="4 px 为基础单位">
        <div className="gauge">
          {[4, 8, 12, 16, 20, 24, 32, 40, 48].map((s) => (
            <div key={s}>
              <span style={{ height: s }} />
              <code>{s}</code>
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="圆角" name="Radius" meta="菜单项 4 · 按钮 6 · 卡片 8 · 弹窗 10">
        <div className="gauge radii">
          {[4, 6, 8, 10].map((s) => (
            <div key={s}>
              <span style={{ borderRadius: s }} />
              <code>{s}px</code>
            </div>
          ))}
        </div>
      </Panel>
      <Panel wide title="表面与浮层" name="Elevation" meta="工作区用边线分隔，弹窗和浮层增加投影">
        <div className="depth">
          {['输入面板', '浮层菜单', '搜索弹窗'].map((n, i) => (
            <div key={n} style={{ boxShadow: 'var(--shadow-' + ['command', 'md', 'dialog'][i] + ')' }}>
              {n}
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
const icons = {
  MyTasksIcon: '我的任务',
  ProjectIcon: '共享空间',
  PrivateIcon: '个人空间',
  NavigationIcon: '展开导航',
  ListViewIcon: '列表',
  BoardViewIcon: '看板',
  TableViewIcon: '表格',
  GroupIcon: '分组',
  FilterIcon: '筛选',
  SearchIcon: '搜索',
  SettingsIcon: '设置',
  AddIcon: '新建',
  SendIcon: '发送',
  AttachmentIcon: '附件',
  DateIcon: '截止日期',
  AgentIcon: 'Agent',
  TodoIcon: '待办',
  DoingIcon: '进行中',
  CueIcon: 'Cue',
  DoneIcon: '已完成',
  CanceledIcon: '已取消',
} satisfies Record<keyof typeof glyphs, string>;

const commonIcons = {
  Check,
  X,
  Copy,
  Ellipsis,
  Eye,
  Hand,
  MessageSquare,
  PanelRight,
  Pencil,
  Tag,
  Trash2,
  UserRound,
};
export function Symbols() {
  const [size, setSize] = useState(18);
  const [run, setRun] = useState(0);
  const copy = useCopy();
  return (
    <div className="panels">
      <Panel
        wide
        title="品牌标识"
        name="CueDo"
        meta="图标与字标间距 8 px · 图标使用固定墨色和琥珀色，独立于交互色"
        extra={
          <Button asChild variant="outline" size="sm">
            <a href={mark} download="CueDo.svg">
              <Download size={14} />
              下载 SVG
            </a>
          </Button>
        }
      >
        <div className="row roomy justify-around py-3">
          <img src={mark} width={80} height={80} alt="开口的 C 与完成勾，右上角是琥珀色提示点" />
          <div className="grid justify-items-center gap-2">
            <Brand />
            <span className="note">登录页 · 32 px</span>
          </div>
          <div className="grid justify-items-center gap-2">
            <Brand compact />
            <span className="note">侧栏 · 24 px</span>
          </div>
          <div className="grid justify-items-center gap-2">
            <img src={mark} alt="" width={16} height={16} />
            <span className="note">浏览器标签 · 16 px</span>
          </div>
        </div>
      </Panel>
      <Panel
        wide
        title="工作区图标"
        name="CueDo"
        meta="20 单位网格 · 圆角描边 · 点击图标复制组件名称"
        extra={
          <div className="row">
            {[16, 18, 20, 24].map((n) => (
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={size === n}
                key={n}
                onClick={() => setSize(n)}
              >
                {n}
              </Button>
            ))}
          </div>
        }
      >
        <div className="symbols">
          {(Object.keys(icons) as (keyof typeof icons)[]).map((key) => {
            const Icon = glyphs[key];
            return (
              <button key={key} title={key} onClick={() => copy(key)}>
                <Icon size={size} />
                <span>{icons[key]}</span>
              </button>
            );
          })}
        </div>
      </Panel>
      <Panel wide title="通用操作" name="Lucide" meta="点击图标复制组件名称">
        <div className="symbols">
          {Object.entries(commonIcons).map(([key, Icon]) => (
            <button key={key} onClick={() => copy(key)}>
              <Icon size={size} strokeWidth={1.8} />
              <span>{key}</span>
            </button>
          ))}
        </div>
      </Panel>
      <Panel
        wide
        title="动效时长"
        name="Motion"
        meta="系统启用减少动态效果时，直接展示终态"
        extra={
          <Button variant="outline" size="sm" onClick={() => setRun((v) => v + 1)}>
            播放
          </Button>
        }
      >
        <div className="stack" key={run}>
          {[150, 200, 300].map((ms, i) => (
            <div key={ms} className="motion">
              <span>{['控件', '浮层', '抽屉'][i]}</span>
              <div>
                <span className={run ? 'play' : ''} style={{ animationDuration: ms + 'ms' }} />
              </div>
              <code>{ms} ms</code>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
