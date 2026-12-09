# r384 UI 范式处置表（ANTIPATTERN 50 项 backlog）

> **本表是 backlog 落点，非判死刑。** 分类来自 `docs/UI-PARADIGM-AUDIT.md`
> 的启发式初筛（128 app 中 NATIVE 78 / ANTIPATTERN 50），逐 app 复核后给出
> 处置与优先级。**REDESIGN 项按 P1 优先**；DEMO-KEEP / DEV-KEEP 只是隔离与
> 标注，不是删除。本轮唯一真正改动的是 `app_manager`（已按腕上范式重设计），
> 其余 49 项均为规划，不在本轮实施。

## 处置口径

| 处置 | 含义 |
|---|---|
| `REDESIGN` | 真·手机/桌面范式且值得腕上重做：一屏一对象、大按钮、swipe 翻页。P1。 |
| `NATIVE-FIX` | 任务本身原生，只是信息偏密：保留范式、减密度（分组卡片 / 大数值）。P2。 |
| `DEMO-KEEP` | 组件或手势演示（`*_demo` 与 in-context 组件样板）：保留桌面范式，明确标注 "non-wrist showcase"，只做分类隔离。P3。 |
| `DEV-KEEP` | 开发者/调试工具：保留调试面板，归入 Developer 区，不按腕上 consumer app 评价。P3。 |

分类依据：`docs/UI-PARADIGM-AUDIT.md` 的 A/B/C 三类、原始分级数据
（`/tmp/lume-ui-paradigm.json`，逐 app 附 `why` / `signals`）、以及各
`examples/<app>/app.js` 头部声明的用途。范式信号列保留审计检测到的信号名
（`long_list` / `menu_dropdown` / `dense_form` / `breadcrumb` / `table` /
`tabs` / `toolbar` / `qwerty`）或审计原文摘要。

## 逐 app 处置（50 项）

| app | 当前范式信号 | 处置 | 理由（一句话） | 优先级 |
|---|---|---|---|---|
| accordion_demo | dense_form（手风琴表单） | DEMO-KEEP | 手风琴组件标本，展示 shell.Accordion 本身，非腕上任务。 | P3 |
| actionsheet_demo | menu_dropdown（长按动作面板） | DEMO-KEEP | 动作面板组件标本，non-wrist showcase。 | P3 |
| adc_meter | 工程读数面板 | DEV-KEEP | ADC 电压表是硬件调试工具，归 Developer。 | P3 |
| app_manager | 手机设置式已装应用列表 | REDESIGN | 核心管理任务；本轮已改为一屏一大卡 + 72px 按钮 + swipe。 | P1 |
| archive_view | inflate payload viewer | DEV-KEEP | 压缩载荷查看器是开发期自检工具。 | P3 |
| badge_pill_demo | 徽标/药丸标本 | DEMO-KEEP | 纯视觉标本，non-wrist showcase。 | P3 |
| banner_demo | long_list（横幅标本） | DEMO-KEEP | 横幅组件标本，non-wrist showcase。 | P3 |
| bezier_picker | cubic-bezier 编辑器 | DEV-KEEP | 缓动曲线调参工具，归 Developer。 | P3 |
| breadcrumb_demo | breadcrumb（网页面包屑） | DEMO-KEEP | 面包屑组件标本，层级导航本身不适用腕上，仅作展示。 | P3 |
| card_demo | 卡片色调标本 | DEMO-KEEP | 卡片组件标本，non-wrist showcase。 | P3 |
| color_demo | 桌面 HSV 取色器 | DEMO-KEEP | ColorPicker 组件标本，桌面取色器仅作能力展示。 | P3 |
| compress_roundtrip | DEFLATE 回环自检 | DEV-KEEP | 压缩往返校验是工程自检工具。 | P3 |
| contacts_list | long_list（分组 + 吸顶头） | REDESIGN | 通讯录是核心任务，应改成一屏数张大行卡、上滑翻页。 | P1 |
| controls_demo | dense_form（开关/滑块/进度） | DEMO-KEEP | 表单控件标本，non-wrist showcase。 | P3 |
| crypto_check | 工程状态面板（多行小字） | NATIVE-FIX | 自检任务原生，只需把多行小字压成分区大数值卡。（r390 已完成：全卡 20px 大字，54->72px 卡高） | P2 |
| description_list_demo | long_list（键值描述列表） | DEMO-KEEP | 描述列表组件标本，non-wrist showcase。 | P3 |
| device_monitor | 工程遥测面板 | DEV-KEEP | PMIC/IMU/无线电遥测是开发者面板，保留归 Developer。 | P3 |
| divider_demo | 排版标本 | DEMO-KEEP | 分隔线标本，non-wrist showcase。 | P3 |
| empty_state_demo | 空态标本 | DEMO-KEEP | 空态组件标本，non-wrist showcase。 | P3 |
| files | breadcrumb（文件管理器） | REDESIGN | 文件浏览是核心任务，改为「返回 + 当前目录 + 大图标格」。 | P1 |
| frame_budget | 帧预算 HUD | DEV-KEEP | 性能 HUD 是开发者工具，归 Developer。 | P3 |
| img_view | 图像缩放 demo | DEV-KEEP | 图像缩放/栅格化验证工具。 | P3 |
| imu_poll | IMU 轮询控制台 | DEV-KEEP | 传感器原始值轮询工具，归 Developer。 | P3 |
| inbox_swipe | 邮件式 swipe-to-archive | REDESIGN | 收件箱是核心任务，改为单条消息卡 + 归档/保留大按钮。（r387 已完成） | P1 |
| keyboard_demo | qwerty（QWERTY 键盘） | DEMO-KEEP | 键盘组件标本，non-wrist showcase。 | P3 |
| list_reorder | 手机长按拖拽列表 | DEMO-KEEP | 展示 shell 长按拖拽手势的 in-context 样板，非腕上任务。 | P3 |
| list_swipe | long_list（swipe-row 列表） | DEMO-KEEP | 展示 shell.SwipeRow 的 in-context 样板，non-wrist showcase。 | P3 |
| menu_demo | menu_dropdown（File/Edit 菜单） | DEMO-KEEP | 桌面菜单栏标本，non-wrist showcase。 | P3 |
| number_input_demo | dense_form（数字步进器） | DEMO-KEEP | 步进器组件标本，non-wrist showcase。 | P3 |
| pagination_demo | 分页控件 | DEMO-KEEP | 分页组件标本，non-wrist showcase。 | P3 |
| perf_jsstats | JS 性能 HUD | DEV-KEEP | 运行时统计 HUD，归 Developer。 | P3 |
| power_demo | 睡眠状态调试演示 | DEMO-KEEP | 电源状态行为演示标本，non-wrist showcase。 | P3 |
| range_slider_demo | 双臂区间滑块（筛选 UI） | DEMO-KEEP | RangeSlider 组件标本，non-wrist showcase。 | P3 |
| rating_demo | 星级评分控件 | DEMO-KEEP | 评分组件标本，non-wrist showcase。 | P3 |
| settings | 多分区长设置列表 | NATIVE-FIX | 设置任务原生，改为 2-3 张分组卡、每卡 2-3 项逐屏即可。（r391 已完成：分组卡片降密） | P2 |
| shell_demo | dense_form（外壳组件演示） | DEMO-KEEP | StatusBar/EdgeNavigation 组件标本，non-wrist showcase。 | P3 |
| skeleton_demo | 骨架屏标本 | DEMO-KEEP | 骨架屏组件标本，non-wrist showcase。 | P3 |
| spring_tuner | 物理弹簧调参 | DEV-KEEP | 缓动参数调参工具，归 Developer。 | P3 |
| stack_demo | 布局栈标本 | DEMO-KEEP | 布局组件标本，non-wrist showcase。 | P3 |
| svg_icon | SVG 渲染验证 | DEV-KEEP | mini-SVG 栅格化渲染探针，是工程验证工具。 | P3 |
| table_demo | table（多列表格） | DEMO-KEEP | 表格组件标本，保留以展示 shell.Table 能力，非腕上场景。 | P3 |
| tabs_demo | tabs（标签栏 + 内容面板） | DEMO-KEEP | 标签页组件标本，non-wrist showcase。 | P3 |
| text_field_demo | dense_form（文本输入标本） | DEMO-KEEP | 输入框组件标本，non-wrist showcase。 | P3 |
| timeline_demo | long_list（网页信息流） | DEMO-KEEP | 时间线组件标本，non-wrist showcase。 | P3 |
| toolbar_demo | toolbar（桌面工具条） | DEMO-KEEP | 工具条组件标本，保留以展示组件能力，非腕上场景。 | P3 |
| tree_demo | toolbar / 树形文件浏览 | DEMO-KEEP | 树组件标本，non-wrist showcase。 | P3 |
| web_config | Web 配置表单 | DEV-KEEP | 设备配网/token 配置工具，归 Developer。 | P3 |
| wordle | qwerty（5x6 QWERTY） | REDESIGN | 猜词是真实游戏任务，480 上 QWERTY 必小键，需换大键/滚轮输入。（r388 已完成：字母轮 + 72px 动作按钮） | P1 |
| wordring | qwerty（环形键盘） | REDESIGN | 同上，环排 QWERTY 仍是手机输入法移植，需腕上重做。（r389 已完成：大字母环 + 72px 点按区） | P1 |
| ws_echo | WebSocket echo 控制台 | DEV-KEEP | 网络回环调试控制台，归 Developer。 | P3 |

## 分类统计

| 处置 | 数量 | app |
|---|---:|---|
| `REDESIGN` | 6 | app_manager, contacts_list, files, inbox_swipe, wordle, wordring |
| `NATIVE-FIX` | 2 | crypto_check, settings |
| `DEMO-KEEP` | 29 | 27 个 `*_demo` + list_reorder, list_swipe |
| `DEV-KEEP` | 13 | adc_meter, archive_view, bezier_picker, compress_roundtrip, device_monitor, frame_budget, img_view, imu_poll, perf_jsstats, spring_tuner, svg_icon, web_config, ws_echo |
| **合计** | **50** | 与 `UI-PARADIGM-AUDIT.md` 的 50 项一一对应 |

## 执行顺序建议（不在本轮实施）

1. **P1 / REDESIGN**：`app_manager`（本轮已完成样板）→ `contacts_list` →
   `files` → `inbox_swipe` → `wordle` / `wordring`。前四个是高频核心任务；
   两个猜词游戏需要在「大键 + 滚动」方案上先做一次交互验证。
2. **P2 / NATIVE-FIX**：`settings`、`crypto_check` 只做密度与卡片化，不改范式。
3. **P3 / KEEP**：在 app 列表守卫里把 DEMO 与 DEV 分组（r377 已完成分组），
   并在 playground 元数据里标注 "non-wrist showcase"；本表只规划，不改代码。

On-device 真机验收仍 deferred：以上均为源码范式 + 模拟器视觉判断，
不代表硬件交互已验证。

REDESIGN/P1 六项已全部完成（r384-r389）；分类列保留原始处置。
