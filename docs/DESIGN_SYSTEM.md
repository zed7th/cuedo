# CueDo 设计系统规范（Linear Light-First × shadcn/ui）

本文档是 `packages/web` 前端界面开发的唯一视觉与组件规范，定义了 CueDo 的 **Linear Light-First（浅色优先、长时间舒适使用）** 设计语言、双主题语义 Token、基于 **shadcn/ui（Tailwind CSS v4 + Radix Primitives）** 的组件原语清单与严格的视觉红线。

---

## 1. 核心设计原则（Linear Light-First）

1. **浅色长时间舒适阅读优先**：
   - 默认以浅色模式为核心打磨体验，拒绝刺眼死白（`#FFFFFF` 大面积铺底）与泛黄脏米色；主画布采用护眼微象牙冷白 **`#FCFCFD`**，配合柔和冷雾灰外框 **`#F4F5F7`** 与纯白 **`#FFFFFF`** 浮起卡片，形成自然通透的三层材质纵深。
2. **三层材质几何结构（L0 → L1 → L2）**：
   - **L0 外框与侧边栏（`--surface-shell`）**：承载全局导航与账号操作，视觉收敛、不喧宾夺主。
   - **L1 嵌入主工作区（`--surface-workspace`）**：桌面端主区嵌入在 L0 外框之中，保留 `8px` 外留白、`12px` 圆角与头发丝细边，天然聚焦核心任务流。
   - **L2 卡片、弹窗、下拉与悬浮指令栏（`--surface-card`）**：纯净白底叠加极轻微层叠阴影（`--shadow-card`），清晰浮起却轻如蝉翼。
3. **温润克制的排版与高密度信息效率**：
   - 拒绝 `#000000` 死黑，主文采用冷石墨 **`#1B1E24`**，次文 **`#5D6472`**，弱文与等宽编号 **`#8D95A5`**。
   - 标题字重严格克制在 **`500`（Medium）**，避免粗重 `700+` 带来的压迫感；全部短号（`#42`）、版本号（`v3`）、计数与日期使用 `.font-seq`（严格 `tabular-nums` 等宽对齐）。
4. **克制点缀与高信噪比交互**：
   - 主操作按钮采用沉稳深石墨 **`#1F2329`**（hover `#2E343E`），焦点环与输入激活统一使用细腻的 **Linear Indigo 柔光环**（`#5E6AD2` / `rgba(94, 106, 210, 0.22)`）。
   - `Cue` 信号在浅色下极度温润克制：琥珀微光点 `#D97706` + 左侧 `2px` 暖琥珀引导线 + 极淡柔底 `#FFFBF2` + 极细边 `rgba(217, 119, 6, 0.20)`，绝不使用高饱和厚重黄块。

---

## 2. 双主题语义 Token 对照表

所有 Token 统一定义在 `packages/web/src/styles/index.css`，通过 `:root` / `[data-theme="light"]` 与 `.dark` / `[data-theme="dark"]` 切换，并经由 Tailwind CSS v4 `@theme inline` 映射为语义工具类。

### 2.1 三层材质与表面（Surfaces）

| 语义用途 | CSS 变量 | 浅色模式（Light） | 深色模式（Linear Obsidian） |
| --- | --- | --- | --- |
| L0 外框 / 侧边栏 | `--surface-shell` (`--bg-sidebar`) | `#F4F5F7` | `#0B0C0F` |
| L1 嵌入主工作区 | `--surface-workspace` (`--background`) | `#FCFCFD` | `#101216` |
| L2 卡片 / 浮层 | `--surface-card` (`--card`) | `#FFFFFF` | `#16181E` |
| 弹窗 / 下拉面板 | `--surface-elevated` (`--popover`) | `#FFFFFF` | `#1B1E26` |
| 次级底块 / 标签底 | `--surface-subtle` (`--muted`) | `#F3F4F6` | `#181B22` |
| 悬浮指令栏毛玻璃 | `--surface-glass` | `rgba(255, 255, 255, 0.92)` | `rgba(22, 24, 30, 0.88)` |
| 列表行悬停态 | `--surface-hover` (`--accent`) | `rgba(15, 23, 42, 0.04)` | `rgba(255, 255, 255, 0.05)` |
| 列表行选中态 | `--surface-active` | `rgba(15, 23, 42, 0.068)` | `rgba(255, 255, 255, 0.085)` |

### 2.2 文字、边框、焦点与点缀

| 语义用途 | CSS 变量 | 浅色模式（Light） | 深色模式（Linear Obsidian） |
| --- | --- | --- | --- |
| 主文（冷石墨 / 柔白） | `--text-primary` (`--foreground`) | `#1B1E24` | `#ECEEF2` |
| 次文 | `--text-secondary` | `#5D6472` | `#9299A8` |
| 弱文 / 等宽短号 | `--text-muted` | `#8D95A5` | `#606775` |
| 头发丝弱边 | `--border-subtle` | `rgba(15, 23, 42, 0.065)` | `rgba(255, 255, 255, 0.065)` |
| 标准边框 | `--border-default` (`--border`) | `rgba(15, 23, 42, 0.085)` | `rgba(255, 255, 255, 0.085)` |
| 强调边框 | `--border-strong` | `rgba(15, 23, 42, 0.15)` | `rgba(255, 255, 255, 0.16)` |
| 主按钮背景 | `--accent-bg` (`--primary`) | `#1F2329`（hover `#2E343E`） | `#ECEEF2`（hover `#FFFFFF`） |
| 聚焦环（Indigo） | `--ring` / `--ring-focus` | `#5E6AD2` / `rgba(94, 106, 210, 0.22)` | `#7C86E8` / `rgba(124, 134, 232, 0.25)` |

### 2.3 任务状态与微层叠阴影

| 语义用途 | CSS 变量 | 浅色模式（Light） | 深色模式（Linear Obsidian） |
| --- | --- | --- | --- |
| Cue 文字 / 微光点 | `--cue-color` / `--cue-dot` | `#9A5207` / `#D97706` | `#FBBF24` / `#F59E0B` |
| Cue 柔底 / 细边 | `--cue-bg` / `--cue-border` | `#FFFBF2` / `rgba(217, 119, 6, 0.20)` | `rgba(245, 158, 11, 0.085)` / `0.26` |
| Doing 进行中 | `--doing-color` | `#4F5BD5` | `#818CF8` |
| Done 已完成 | `--done-color` | `#15803D` | `#34D399` |
| Urgent / Danger | `--urgent-color` / `--danger-color` | `#DC2626` / `#C81E1E` | `#F87171` |
| 卡片微层叠阴影 | `--shadow-card` | `0 0 0 1px rgba(15,23,42,0.065), 0 1px 2px rgba(15,23,42,0.04)` | `0 0 0 1px rgba(255,255,255,0.07), 0 1px 2px rgba(0,0,0,0.36)` |

### 2.4 四级问题分级语义规范（P0 ~ P3）

全站复用 `@cuedo/shared` 的 `ITEM_PRIORITY_META` / `PRIORITY_WEIGHT` 作为唯一真相源，通过 `PriorityIcon`、`PriorityBadge` 与 `PriorityQuickPicker` 实现**“图形 + 等宽代号 + 悬浮/菜单中文释义”**的自解释体系，确保研发与非研发成员零学习成本：

| 级别键值 | 代号与名称 | Linear 经典矢量图标 | 浅色主色（Light） | 深色主色（Dark） | 菜单极简中文释义 |
| --- | --- | --- | --- | --- | --- |
| `urgent` | **P0 · 紧急** | 圆角实心方框 + 高对比度镂空感叹号 | `#DC2626`（柔红微底 `rgba(220,38,38,0.068)`） | `#F87171`（`rgba(248,113,113,0.12)`） | `线上故障或阻断` |
| `high` | **P1 · 高** | 3 格满格递增信号柱（全亮） | `#EA580C`（温润琥珀橙） | `#FB923C` | `核心高优推进` |
| `normal` | **P2 · 中** | 3 格递增信号柱（2 格亮 + 1 格浅） | `#64748B`（沉静冷灰） | `#94A3B8` | `常规迭代排期` |
| `low` | **P3 · 低** | 3 格递增信号柱（1 格亮 + 2 格极浅） | `#94A3B8`（柔和淡灰） | `#64748B` | `低优延后处理` |

- **自解释原则**：
  - 表格「分级」列与看板卡片统一呈现紧凑的 **`[信号图标] P0/P1/P2/P3`**（`.font-seq` 严格 `tabular-nums`），悬停通过 shadcn `Tooltip` 展示完整释义（如 `P0 紧急 · 线上故障或关键阻塞`）。
  - 点击展开的 `PriorityQuickPicker` 下拉菜单逐项列出 `[图标] P0 紧急` + 一行中文释义，绝不让用户猜测纯图标含义。

---

## 3. shadcn/ui 原语清单与用量规范

`packages/web/components.json` 遵循正统 shadcn/ui（Tailwind CSS v4 + Lucide + `@/` 路径别名），所有基础原语位于 `packages/web/src/components/ui/`，统一遵守 **Linear 紧凑密度**：
- 默认按钮 `h-8`（32px）、紧凑按钮 `sm` `h-7`（28px）、微按钮 `xs` `h-6`（24px）、图标按钮 `size-8` / `size-7` / `size-6`。
- 默认输入框与 Select 触发器 `h-8`（32px），认证页与新建表单主输入可使用 `lg` `h-9`（36px）。
- 圆角层级：控件 `rounded-md`（6px）或 `rounded-[7px]`，卡片 `rounded-[10px]` / `rounded-xl`（10-12px），工作区嵌入面板与抽屉 `rounded-[12px]`，悬浮指令栏 `rounded-2xl`（16px）。

### 3.1 基础原语（15 个标准 shadcn/ui 组件）

| 原语文件 | 底层依赖 | 典型场景 |
| --- | --- | --- |
| `button.tsx` | `@radix-ui/react-slot` + `cva` | 全站操作按钮（支持 `default`/`secondary`/`outline`/`ghost`/`subtle`/`destructive`/`success`/`cue`） |
| `input.tsx` | 原生 `<input>` + `cva` | 表单单行输入、搜索输入（支持 `sm`/`default`/`lg` 与 Indigo 聚焦环） |
| `textarea.tsx` | 原生 `<textarea>` | 多行说明、进度编辑、Markdown 编辑 |
| `badge.tsx` | `cva` | 标签 `#tag`、角色标记、状态/来源微标 |
| `dialog.tsx` | `@radix-ui/react-dialog` | 模态弹窗（经 `Modal.tsx` 统一封装） |
| `sheet.tsx` | `@radix-ui/react-dialog` | 移动端左侧导航抽屉与侧滑面板 |
| `select.tsx` | `@radix-ui/react-select` | 下拉选择原语（Portal 渲染至 `body`，`z-[90]` 彻底防裁切） |
| `popover.tsx` | `@radix-ui/react-popover` | 顶栏筛选浮层、轻量属性浮卡（`z-[75]`） |
| `dropdown-menu.tsx` | `@radix-ui/react-dropdown-menu` | 行内状态快切菜单（`StatusQuickPicker`，`z-[85]`） |
| `tabs.tsx` | `@radix-ui/react-tabs` | 支持 `underline`（设置弹窗顶栏）与 `segmented`（列表/看板、代码片段切换） |
| `checkbox.tsx` | `@radix-ui/react-checkbox` | 多选勾选框（支持 `rounded` 方形与 `circle` 圆形） |
| `switch.tsx` | `@radix-ui/react-switch` | Git 同步 / Outgoing Webhook 启用开关 |
| `tooltip.tsx` | `@radix-ui/react-tooltip` | 图标按钮延迟悬停提示（全局由 `App.tsx` 挂载 `TooltipProvider`） |
| `separator.tsx` | `@radix-ui/react-separator` | 头发丝级水平/垂直分割线 |
| `kbd.tsx` | 原生 `<kbd>` | 快捷键键帽（如 `⌘K`、`⌘V`） |

### 3.2 业务高阶封装组件

- **`Modal.tsx`**：基于 `dialog.tsx` 封装统一标题头、副标题、关闭按钮与内部滚动容器。
- **`CustomSelect.tsx`**：基于 `select.tsx` 封装图标 + 主副标题支持，并内置空值哨兵 `__cuedo_empty__` 自动映射空字符串筛选项（规避 Radix Select 禁止 `value=""` 报错），同时在无空选项时正确展示 `placeholder`。
- **`CustomCheckbox.tsx`**：基于 `checkbox.tsx` 封装可点击 `label` 与辅助描述。
- **`StatusBadge.tsx` / `StatusQuickPicker`**：单圆状态符号、表格自解释中文微胶囊（`待接球 / 进行中 / 待办 / 已完成`）及基于 `dropdown-menu.tsx` 的行内快切菜单。
- **`PriorityBadge.tsx` / `PriorityIcon` / `PriorityQuickPicker`**：Linear 4 级问题分级矢量图标、自解释徽章与带中文释义的行内快选菜单（叠加 `Tooltip` 完整释义，菜单展开时自动收起 Tooltip 防遮挡）。
- **`ActorBadge.tsx` / `AssigneeQuickPicker`**：人机同构参与者徽章（Agent 呈 `Zed · CC` 双徽章）与表格行内 1 秒负责人快选菜单（支持切换成员 / Agent 或一键清空为「未指派」）。

### 3.3 Linear 式自解释分列表格视图规范（`TodoListView.tsx`）

- **宽屏舒展居中**：容器采用 `max-w-[1200px] mx-auto`，在 1920px 宽屏下保持呼吸留白而不撑满散架；表头高 `34px`（`sticky top-0` + 极细底边），仅在有任务时渲染，空态统一展示 `SpaceEmptyState`（示例胶囊自然含 1 条 `P1` 分级示例）。
- **7 列严格对齐列宽（表头与每一行共享同一列宽常量，Cue 分组容器通过 `-mx-px` 抵消边框，实现 0px 垂直误差）**：

| 列名 | 宽度与响应策略 | 排序支持 | 展示与自解释交互 |
| --- | --- | --- | --- |
| **分级** | 固定 `82px` | 支持升/降序 | `[信号图标] P0~P3`（`PriorityQuickPicker`），阻止冒泡行内 1 秒直改 |
| **编号** | 固定 `66px` | 支持升/降序 | `#42` 严格 `.font-seq`（`tabular-nums`） |
| **状态** | 固定 `104px` | — | `[状态圆点] 待接球 / 进行中 / 待办 / 已完成` 自解释微胶囊（`StatusQuickPicker`），行内 1 秒快切 |
| **任务** | `flex-1 min-w-0` | — | 单行锐利标题（`font-medium`）+ 最多 2 颗标签（超限 `+N`）+ 链接/附件微标；Cue 任务在主行末端放置 `✓ 通过` 按钮并在主行下贴附 1 行柔和暖琥珀进展提示（`@handle · 进展`），丝毫不破坏右侧列对齐 |
| **负责人** | `hidden sm:flex` 固定 `152px` | — | 行内 `AssigneeQuickPicker` 1 秒切换成员 / Agent（`Zed · CC`）/ 未指派 |
| **截止** | `hidden md:flex` 固定 `90px` | 支持升/降序（空值置尾） | 逾期柔和红、今/明柔和琥珀、空值克制 `—` |
| **更新** | `hidden lg:flex` 固定 `84px`（右对齐） | 支持升/降序 | 相对时间（`刚刚`、`3 小时前`、`昨天`），悬浮显示精确本地时间 |

- **顶栏分组与 4 种模式**：列表视图下，52px 单行顶栏在「筛选」按钮左侧呈现自解释分组下拉（文案直接显示 `分组: 状态` / `分组: 分级` / `分组: 负责人` / `平铺`，持久化至 `localStorage`），支持 4 种视图自由切换与一键折叠；零任务的分组自动隐藏，避免空占版面。
- **行内零误触与乐观更新**：分级、状态、负责人、Cue 通过按钮均严格阻止点击冒泡，修改后立即乐观更新本地列表，接口失败或 409 版本冲突时自动回滚或同步服务端最新快照并 Toast 提示；点击行其余任意区域平滑滑出右侧活快照抽屉。

### 3.4 浮层 Z-Index 阶梯约定

```
CommandBar (z-30) < Drawer/Sheet (z-40) < Dialog/Modal (z-50)
< ToastStack (z-70) < Popover/Tooltip (z-75) < Lightbox (z-80)
< DropdownMenu (z-85) < Select Portal (z-90)
```

---

## 4. Do / Don't 视觉与工程红线

### Do（必须遵循）

- **优先复用原语**：任何新增按钮、输入、弹窗、下拉、Tab、开关、复选框必须优先从 `@/components/ui/` 导入，保持交互手感与聚焦环全站一致。
- **严守 `@layer` 边界**：全局 reset 写入 `@layer base`，自定义复合样式写入 `@layer components`，绝不在无层级顶层覆盖 Tailwind utilities。
- **使用语义 Token**：颜色与阴影全部引用 CSS 变量（如 `var(--surface-workspace)`、`var(--shadow-card)`、`var(--cue-bg)`），确保浅色与深色模式自动同步。
- **保护桌面端洁净度**：移动端专用控件（如侧栏关闭 `×`）在桌面端不得渲染进 DOM 或须严格隐藏；任何弹窗内的下拉与浮层必须通过 Radix Portal 渲染至 `document.body`，做到零裁切。

### Don't（严禁出现）

- **严禁使用浏览器原生 `<select>` 与原生 `<input type="checkbox">`**（一律使用 `CustomSelect` / `Select` 与 `CustomCheckbox` / `Checkbox`）。
- **严禁使用刺眼死白大画布或 `#000000` 纯黑正文**，禁止给标题添加粗重 `font-bold` / `font-extrabold` 或多余渐变发光特效。
- **严禁给 Cue 任务铺大块高饱和浊黄底色**，禁止在看板空态渲染 4 个无意义空虚线框（统一走 `SpaceEmptyState`）。
- **严禁引入重型第三方全套主题库**（如 `@radix-ui/themes`、MUI、Ant Design）破坏轻量级定制与 Tailwind v4 样式控制权。
