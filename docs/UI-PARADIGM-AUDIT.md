# Lume UI 范式审计：哪些控件是「大屏思维塞进 480 小屏」

> 主控 × 用户共识：r375/r376 一直在修「元素重叠/裁切/边距」的像素问题，
> 但如果控件范式本身是手机/平板/桌面的，修像素只是在错误的范式上抛光。
> 本文件把 128 个 app 按「小屏范式契合度」分类，作为后续处置的依据。

## 核心结论

**128 个 app 里，约 50 个是桌面/大屏控件范式**（多列表格、面包屑、标签栏、
工具栏、下拉菜单、密集表单、QWERTY 键盘、开发者调试面板）。这些在 480×480
手腕屏上"能画出来"，但违反小屏交互的四个根本要求：

1. **一眼可读（glanceable）** — 手表抬腕 1 秒扫视，多列密集表格读不完
2. **一屏一件事** — 标签栏+内容面板、面包屑多级路径，都是"页面/层级"概念
3. **大目标易点** — 并排多个小按钮在手腕抖动下必然误触
4. **拇指区操作** — 桌面工具栏/菜单栏把高频操作放在顶部，手表够不到

对照依据：`docs/WEARABLE-UI-SPEC.md`（Google 官方 Wear OS 设计稿实测比例
+ Apple watchOS HIG）。真正的官方手表 app 是：单一大数值/单一对象、
2-3 级文字、大按钮、状态图形化——绝不是表格和面包屑。

## 两类要分开看（关键区分）

**A. 组件演示 app（component demo）** — 它们的存在是**给开发者展示
shell.XXX 组件能画什么**，不是"手表该有的 app"。这类不是"做错了"，而是
**定位问题：不该和真正的 app 混在同一个 app 列表里**。
例：table_demo、tabs_demo、toolbar_demo、menu_demo、breadcrumb_demo、
accordion_demo、description_list_demo、tree_demo、divider_demo、
pagination_demo、stack_demo、card_demo、badge_pill_demo、banner_demo、
empty_state_demo、skeleton_demo、range_slider_demo、rating_demo、
color_demo、controls_demo、number_input_demo、text_field_demo、
shell_demo、spinner_demo

**B. 本该是 app 但用了大屏范式** — 这些是真要做的事，但交互错了，需要重设计。
例（按小屏正确做法）：

| app | 现状（大屏） | 小屏正确做法 |
|---|---|---|
| contacts_list | 分组 + sticky header + 长滚列表 | 一屏 3-4 张大行卡片，上滑翻页，大字号 |
| settings | 多分区长设置列表 | 2-3 张分组卡片，每卡 2-3 项，逐屏 |
| inbox_swipe | 邮件式 swipe-to-archive | 单条消息卡片，左右分「归档/保留」大按钮 |
| list_swipe / list_reorder | 手机列表手势 | 大行卡片 + 明确的手势提示 |
| files | 文件管理器 + 面包屑 | 简化为「返回 + 当前目录名 + 大图标格」 |
| wordle / wordring | QWERTY 5×6 / 环形键盘 | 480 上 QWERTY 必然小键；改大键+滚动或换输入法 |
| device_monitor / crypto_check | 工程师数据面板（多行小字） | 分区大数值卡片，每次一屏 |
| weather | 预报表格较密 | 当前天气大数值 + 3 天简卡 |

**C. 开发者工具（dev tool）** — adc_meter、frame_budget、perf_jsstats、
imu_poll、compress_roundtrip、archive_view、ws_echo、web_config、img_view、
svg_icon、power_demo、bezier_picker、spring_tuner 等。它们**本就该是调试面板**，
不该进普通 app 列表，应归入「Developer」分类或独立工具区。

## 处置建议（三档）

1. **分类隔离（零风险，立即可做）**：app 列表加分类——「Apps」（小屏原生）、
   「Components」（组件演示，标注明这是 UI 能力展示）、「Developer」（调试工具）。
   外观上把 B 类从默认 app 网格里拿出去，避免"打开手表看到 File 菜单"的荒谬感。
2. **重设计（中等工作量）**：B 类 8-10 个按上表改造成真正的小屏交互。
3. **保留优化**：C 类开发者工具保留，但归到 Developer 区；组件演示保留归 Components。

## 客观数据（启发式扫描，已人工修正误判）

- 扫描 128 app 源码，检测桌面范式信号（shell.Table/Tabs/Menu/Breadcrumb/
  Keyboard/ListView/TextField 等）
- 初判 51 桌面范式；人工修正 weather/calculator/calendar/control_center/
  date_picker 等原生任务误判后：**NATIVE 78 / ANTIPATTERN 50**
- 原始分级数据：`/tmp/lume-ui-paradigm.json`（启发式，逐 app 附理由）

⚠ 本分类是启发式初筛，个别 app 需按实际视觉复核；分类是为了「定位问题」，
不是「判死刑」。多个 app（weather、dashboard 系列）属于"原生但偏密"，应优化
不是删除。

## 与 r375/r376 的关系

r375（box-sizing 根因）+ r376（逐 app 裁切/圆屏适配/按钮等宽）解决的是
**"在现有范式下的实现缺陷"**。本审计指出的是**上一层：范式选择本身**。
两者不冲突——r375/r376 的修复让现有 app 在小屏上"不裁切、不错位"，
本审计让"该不该用小屏范式"这件事有据可依。

On-device 真机验收仍 deferred；本审计基于源码范式 + 模拟器 vision 实测。
