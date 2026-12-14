# CueDo Light 设计系统

Web 应用与[组件展示页](../packages/web/design/README.md)固定使用浅色。入口声明 `color-scheme: light`，无主题切换、系统主题监听或历史偏好读取。

## 1. 工作区结构

打开一个空间，第一屏要能看清当前项目、哪些任务需要我处理、谁在推进，以及如何新建任务。界面层级按这四个问题组织。

- 侧栏显示「我的任务」、项目空间、全局设置、账号与退出。桌面侧栏宽 202–236px。点击项目标题前的侧栏按钮可折叠导航，浏览器记住选择。当前空间使用中性灰底、加粗的墨色文字和 `aria-current`。窄屏从「空间」打开导航抽屉。
- 桌面使用浅灰外框，白色工作区距窗口上下及右边缘各 8px，圆角 12px。项目名和任务数、视图切换、筛选和新建操作共用一条工具栏。搜索和已选条件按需展开。日常工作页不加封面、大标题或重复面包屑。
- 桌面列表用圆角浅灰底区分分组，组内通过间距和悬停底色区分任务。表格只保留横向细线。工具栏和任务行的内容居中，最大宽度 1440px。看板使用浅灰列底和独立白卡片。
- 「新建任务」是空间工具栏的主操作。搜索、筛选、设置使用中性控件。琥珀色开口圆环与提示点专门标记 Cue，任务进展紧邻标题。待验收任务优先显示。
- 参考 [Plane 工具栏](https://github.com/makeplane/plane/blob/9ce8ad23bab6f349b908e50f4334dbc6c87df9fd/packages/blocks/src/layout/header/helper.tsx)、[行内属性](https://github.com/makeplane/plane/blob/9ce8ad23bab6f349b908e50f4334dbc6c87df9fd/packages/blocks/src/pill-button/helper.tsx)、[列表](https://github.com/makeplane/plane/blob/9ce8ad23bab6f349b908e50f4334dbc6c87df9fd/apps/web/components/issues/issue-layouts/list/block.tsx) 与 [看板](https://github.com/makeplane/plane/blob/9ce8ad23bab6f349b908e50f4334dbc6c87df9fd/apps/web/components/issues/issue-layouts/kanban/block.tsx) 的密度和层次。只为 CueDo 已有操作设置入口，保持现有路由、权限和任务状态。

桌面布局参考 [Multica 任务行](https://github.com/multica-ai/multica/blob/main/packages/views/issues/components/list-row.tsx)、[看板卡片](https://github.com/multica-ai/multica/blob/main/packages/views/issues/components/board-card.tsx) 和 [Linear 界面改版记录](https://linear.app/now/how-we-redesigned-the-linear-ui)。导航、工具栏和内容区按标题及图标对齐。高频动作常显，次要操作在悬停或键盘聚焦时出现。

### 品牌标识

[图标源文件](../packages/web/src/assets/cuedo.svg) 将字母 C、完成勾和琥珀色提示点组合成一个标识。侧栏用 24px，登录和初始化用 32px，浏览器标签直接使用同一份 SVG。图标与字标间距 8px。提示点是固定的品牌元素，任务数量另用文字标明。

### 工作区图标

[WorkspaceIcons.tsx](../packages/web/src/components/ui/WorkspaceIcons.tsx) 使用 20 × 20 网格、1.55 单位基础描边和圆角端点。常用尺寸为 14–16px。侧栏和页头使用相同的图形，收件托盘代表我的任务，文件夹代表共享空间，锁代表个人空间。关闭、返回、删除等通用操作沿用 Lucide，图标按钮需提供可访问名称。

| 状态 | 图形 | 用户需要知道的事 |
| --- | --- | --- |
| 待办 | 空心圆 | 尚未开始 |
| 进行中 | 半实心圆 | 正在推进 |
| Cue | 开口圆环与琥珀色提示点 | 等待接收人验收成果或决定下一步 |
| 已完成 | 实心圆与勾 | 工作已完成 |
| 已取消 | 斜线圆环 | 进入单独归档区 |

**Cue 是独立的活跃状态。** 列表按状态分组时优先显示「Cue · 待验收或决策」。看板保留独立的第三列。行内属性、看板列头和侧栏计数直接写 Cue，菜单与详情解释用途。展示接收人和进展时，不用负责人代替接收人。「我的任务」列出需要当前用户处理的 Cue，支持验收通过和退回待办。桌面「我的任务」中，Cue 决策操作保持可见，其他任务行在悬停或键盘聚焦时将更新时间切换为操作按钮。

任务编号直接展示数字，标签直接展示名称。保留用户原文和外部系统的语法。优先级从 P0 到 P3 依次使用双上箭头、上箭头、双横线和下箭头，同时保留代号与中文含义。

## 2. 语义变量与排版

[light.css](../packages/web/src/styles/light.css) 提供应用和展示页共用的颜色、圆角、阴影与关键尺寸。[index.css](../packages/web/src/styles/index.css) 负责应用布局、容器查询和 Tailwind 颜色映射。[desktop.css](../packages/web/src/styles/desktop.css) 负责桌面工作区和分栏详情。颜色按用途取值。相同色值也应保留不同的语义名称。

| 用途 | CSS 变量 | 色值 |
| --- | --- | --- |
| 侧栏与外框 | `--surface-shell` | #F6F7F9 |
| 列表分组、看板列、属性面板 | `--surface-section`、`--surface-panel` | #F5F6F8、#FAFBFC |
| 工作区、卡片 | `--surface-workspace`、`--surface-card` | #FFFFFF |
| 悬停、选中任务 | `--surface-hover`、`--surface-active` | #EFF1F4、#EEF5FB |
| 当前导航和文字 | `--surface-view-selected`、`--text-primary` | #E6E9EE、#20232B |
| 主操作悬停、按下 | `--accent-bg-hover`、`--accent-bg-active` | #005685、#003C5C |
| 主操作、键盘焦点 | `--accent-bg`、`--ring` | #006399 |
| 正文、次文、辅助 | `--text-primary`、`--text-secondary`、`--text-muted` | #20232B、#404551、#666D7B |
| 行分隔线、面板边线、控件边框 | `--border-subtle`、`--border-default`、`--control-border` | #E9EBEF、#E1E4E9、#D4D8DF |
| 待验收文字、标记、浅底 | `--cue-color`、`--cue-dot`、`--cue-bg` | #9A5207、#D97706、#FFFBF2 |
| 进行中、完成、危险 | `--doing-color`、`--done-color`、`--danger-color` | #006B91、#167146、#BD3033 |

成员头像按账号、标签圆点按名称选择固定辅助色。人类使用圆形首字头像，Agent 使用紫色圆角图标。账号旁绿点仅在实时连接正常时显示。当前导航用灰底和深色文字，当前视图在浅灰底上使用白色选中块。深青蓝用于主操作、链接、选中控件和焦点。主操作色取自 Plane 锁定的 Propel 0.9.7 浅色主题，按 sRGB 近似值实现。

字体使用系统字体与苹方、微软雅黑。工作区标题 15px、600，手机 14px。任务标题 13px、450–500，表单标签 13px，正文 14px，辅助文字 12px。任务短号、版本、日期与计数使用 `.font-seq` 对齐数字。

## 3. 组件

优先使用 `packages/web/src/components/ui/` 的 shadcn/ui 与 Radix 原语。间距以 4px 为单位，成对的图标与文字间距可用 6px。

| 元素 | 尺寸 | 用法 |
| --- | --- | --- |
| 工具栏 | `--toolbar-height` 52px | 桌面单行，窄屏换行 |
| 列表分组 | `--task-group-height` 32px | 展开箭头、状态图标、名称、数量 |
| 普通任务行 | `--task-row-height` 34px 起 | 标题和属性对齐，允许进展换行 |
| 按钮 | 24 / 28 / 32 / 36px | 行内属性、紧凑操作、默认、主表单 |
| 单行输入与下拉框 | 默认 32px，圆角 6px | 键盘聚焦显示蓝色描边和外环 |
| 菜单 | 内距 4px，选项至少 32px | 选项圆角 4px，浮层圆角 8px |
| 看板卡片 | 水平内距 12px，圆角 8px，卡间距 8px，列间距 12px | 悬停时显示描边与浅阴影 |
| 弹窗、编辑区 | 圆角 10px | 阴影与内容区分层 |

控件过渡 150ms，抽屉进入 280ms。响应系统减少动态效果的偏好，保留键盘焦点和可访问名称。

### 3.1 基础原语（15 个标准 shadcn/ui 组件）

| 原语文件 | 底层依赖 | 典型场景 |
| --- | --- | --- |
| `button.tsx` | `@radix-ui/react-slot` + `cva` | 全站操作按钮（支持 `default`/`secondary`/`outline`/`ghost`/`subtle`/`destructive`/`success`/`cue`） |
| `input.tsx` | 原生 `<input>` + `cva` | 表单单行输入、搜索输入（支持 `sm`/`default`/`lg` 与蓝色焦点环） |
| `textarea.tsx` | 原生 `<textarea>` | 多行纯文本、实时编辑器加载失败时的备用输入框 |
| `badge.tsx` | `cva` | 标签、角色标记、状态/来源微标 |
| `dialog.tsx` | `@radix-ui/react-dialog` | 模态弹窗（经 `Modal.tsx` 统一封装） |
| `sheet.tsx` | `@radix-ui/react-dialog` | 移动端左侧导航抽屉与侧滑面板 |
| `select.tsx` | `@radix-ui/react-select` | 下拉选择原语（Portal 渲染至 `body`，`z-[90]` 彻底防裁切） |
| `popover.tsx` | `@radix-ui/react-popover` | 顶栏筛选浮层、轻量属性浮卡（`z-[75]`） |
| `dropdown-menu.tsx` | `@radix-ui/react-dropdown-menu` | 行内状态快切菜单（`StatusQuickPicker`，`z-[85]`） |
| `tabs.tsx` | `@radix-ui/react-tabs` | 支持 `underline`（设置弹窗顶栏）与 `segmented`（列表/看板/表格、代码片段切换） |
| `checkbox.tsx` | `@radix-ui/react-checkbox` | 多选勾选框（支持 `rounded` 方形与 `circle` 圆形） |
| `switch.tsx` | `@radix-ui/react-switch` | Git 同步 / Outgoing Webhook 启用开关 |
| `tooltip.tsx` | `@radix-ui/react-tooltip` | 图标按钮延迟悬停提示（全局由 `App.tsx` 挂载 `TooltipProvider`） |
| `separator.tsx` | `@radix-ui/react-separator` | 头发丝级水平/垂直分割线 |
| `kbd.tsx` | 原生 `<kbd>` | 快捷键键帽（如 `⌘K`、`⌘V`） |

### 3.2 业务高阶封装组件

- **`Modal.tsx`**：基于 `dialog.tsx` 封装统一标题头、副标题、关闭按钮与内部滚动容器。
- **`CustomSelect.tsx`**：基于 `select.tsx` 封装图标 + 主副标题支持，并内置空值哨兵 `__cuedo_empty__` 自动映射空字符串筛选项（规避 Radix Select 禁止 `value=""` 报错），同时在无空选项时正确展示 `placeholder`。
- **`CustomCheckbox.tsx`**：基于 `checkbox.tsx` 封装可点击 `label` 与辅助描述。
- **`StatusBadge.tsx` / `StatusQuickPicker`**：状态符号、行内图标与中文标签（`待办 / 进行中 / Cue / 已完成`）及基于 `dropdown-menu.tsx` 的行内快切菜单。
- **`PriorityBadge.tsx` / `PriorityIcon` / `PriorityQuickPicker`**：四级优先级方向图标、自解释徽章与带中文释义的行内快选菜单（叠加 `Tooltip` 完整释义，菜单展开时自动收起 Tooltip 防遮挡）。
- **`ActorBadge.tsx` / `AssigneeQuickPicker`**：人机同构参与者徽章（Agent 呈 `Zed · CC` 双徽章）与表格行内负责人快选菜单（支持切换成员 / Agent 或一键清空为「未指派」）。

### 3.3 任务视图

- 可用宽度达到 866px 时，项目工具栏为 52px 单行。窄屏分两行，优先保留按钮文字。搜索框与筛选条件按需展开。
- 列表和表格的表头高 32px，普通任务行高 34px。状态、优先级和负责人默认无边框、无底色，悬停、键盘聚焦或菜单展开时显示浅灰底，键盘聚焦时另加蓝色描边。行内点击区域高 28px，触屏增至 32px。标签使用浅灰底，未设置的日期显示「—」。
- 桌面列表从左到右显示编号、状态、任务、优先级、负责人、截止日期和更新时间。按状态分组时行内仅显示可点击的状态图标，名称在分组栏和控件提示中提供。状态分组右侧加号可按所在状态创建任务，已取消组除外。排序移到工具栏，验收进展另起一行。支持状态、优先级、负责人和平铺四种分组，按优先级、编号、截止和更新时间排序。
- 按任务区可用宽度依次收起标签、更新、截止、负责人。手机保留列头，日期列折叠后可从任务表头的排序菜单操作。任务区宽度不超过 510px 时收起优先级图标。最窄时优先保留状态名称、优先级代号与含义，详情抽屉可查看全部属性。
- 看板沿用 `BOARD_COLUMNS`，按可用宽度显示四列、两列或单列。状态由列头表示，拖动卡片可调整状态。任务编号在标题前，优先级和负责人在卡片底部直接修改。取消的任务仍走单独归档区。优先级与权重从 `@cuedo/shared` 的 `ITEM_PRIORITY_META` 和 `PRIORITY_WEIGHT` 获取，P0–P3 保留图形、代号、悬浮释义与选择菜单。
- 表格用于逐行对比，固定表头，桌面横向滚动时保留任务标题。默认展示任务、状态、优先级、负责人、创建人、截止日期、标签和更新时间。编号默认显示在任务标题左侧，与标题共用首列，可单独隐藏或排序。可另选 Cue 接收人、最新进展、创建时间和父任务。点击列名切换排序，空值排在最后。当前排序方向常显，其余排序箭头在悬停或键盘聚焦时显示。列偏好保存在当前浏览器。
- 新建任务弹窗默认宽度上限 744px，标题、说明、属性紧凑排列。展开后上限 1000px，宽屏将属性移至右侧。底部固定附件、连续创建、取消和创建操作。切换到 Cue 时显示接收人和待确认事项。
- 浮层顺序为详情抽屉、弹窗、消息、轻浮层、附件预览、下拉菜单、选择器。Radix 浮层通过 Portal 挂载，避免滚动容器裁切。

### 3.4 任务详情与活动历史

- 桌面任务详情与工作区之间保持 8px 间距。面板达到 735px 时，左侧放标题、进展、Markdown 说明和活动，右侧放可编辑属性与精确时间。用户可隐藏属性或展开到全宽。手机上属性默认收起。
- 从列表、看板、表格打开任务时，上一项与下一项沿用打开时的排序。复制的任务链接包含空间和编号，访问者仍需要原空间权限。
- 详情中的 Cue 操作始终靠近进展。子任务、要点、链接和 Git 分区按需展开。子任务查询限定同一空间的直接下级，独立于工作区筛选条件。
- 活动历史只读，默认按版本倒序。标题行提供类型筛选和时间排序。每条摘要高 30px，显示操作者、变更和相对时间，状态与优先级直接显示前后值。点击整行或聚焦后按 Enter 展开版本、来源、精确时间和完整差异。

### 3.5 编辑与协作

- 说明、进展、Cue 请求、要点与评论使用 CodeMirror 实时排版，保存原始 Markdown。聚焦时显示格式工具，标题、强调、列表、清单、引用、代码和链接输入后就地显示。点击表格或独占一行的图片可修改对应原文。输入 @ 可按姓名或账号匹配当前空间成员。方向键移动，回车选择，Esc 先关闭候选。
- 在任务说明中用回形针、粘贴或拖入插入文件。图片按原比例预览，其他文件显示为文件名，点击可放大或下载。保存前使用本地预览。仅有关联记录的旧附件显示在说明末尾。
- 任务说明清单可点选，保存沿用任务版本检查。评论按时间正序独立展示，作者可删除本人评论。历史中的原始差异保留 Markdown 标记。
- 我的任务按 Cue、进行中、待办排列。飞书与单点登录的个人绑定收在「全局设置 → 账号与通知」，未配置时显示原因。仅本人主动操作时发送测试私聊。

### 3.6 设置中心

- 桌面使用分组导航和独立滚动的内容面板，窄屏改用同一组选项的选择器。个人设置和开发者工具向成员开放，实例管理仅对实例管理员显示。
- 飞书应用配置放在「第三方集成」，应用凭据测试与个人私聊测试分开。OIDC 在「常规与登录」显示只读状态。环境变量覆盖的字段标识锁定，密钥永不回显。
- 实例角色调整需明确确认，唯一管理员不可被降级。空间 Owner 与成员在空间设置中管理。

## 4. 自解释界面

- 常用操作用简短动词标明结果，如「验收通过」「退回待办」「发起 Cue」。仅图标的次要操作必须有可访问名称和提示。触屏操作不依赖悬停。
- 数字说明统计对象。侧栏标明 Cue、进行中或未完成。优先级同时显示代号与中文含义。状态不仅依靠颜色表达。
- 保持设置字段可识别，给出输入示例、默认行为或影响范围。
- 「新建任务」和快捷键 C 打开同一个表单，默认聚焦标题，空状态提供同一入口。连续创建保留属性，清空标题、说明、Cue 进展和附件。

## 5. 实施约束

- 禁止引入原生 select 和 checkbox，使用现有封装。移动端菜单与关闭入口不得在桌面露出。
- 组件样式放入 Tailwind 分层。布局使用语义变量，表面用轻描边区分，浮层再增加阴影。避免大面积高饱和背景、标题光效及重复的空看板占位。
- 审阅时覆盖长任务标题、空状态、分组折叠、行内操作、拖拽、键盘导航、附件、设置和小屏抽屉。检查修改仅影响展示，任务权限、版本冲突和会话行为保持原样。
