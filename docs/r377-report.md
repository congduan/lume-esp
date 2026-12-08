# r377 — 小屏范式审计 + 参照实现：从「大屏控件塞小屏」转向「小屏原生」

## Why this slice

用户指出：「lume 做了很多不符合小屏的，反而是更适合大屏的控件」。这是**范式
层**的问题，不是 r375/r376 修的像素层问题（元素重叠/裁切/边距）。r375/r376 让
现有 app「在小屏上不裁切、不错位」，但它们本身用的是**手机/平板/桌面的控件
语言**——多列表格、面包屑、标签栏、工具栏、下拉菜单、密集表单、QWERTY 键盘。

## 审计：128 个 app 的范式分类

详见 `docs/UI-PARADIGM-AUDIT.md`。要点：

- 启发式扫描 128 app 源码的桌面范式信号（shell.Table/Tabs/Menu/Breadcrumb/
  Keyboard/ListView/TextField/多列 flex 等），人工修正误判（weather/calculator/
  calendar/control_center/date_picker 是原生任务被误标）后：
  **NATIVE 78 / ANTIPATTERN 50**
- 关键区分三类：
  - **A 组件演示 app**（table/tabs/toolbar/menu/breadcrumb/accordion...）：存在
    意义是给开发者展示 shell 组件能画什么，**不是手表该有的 app**，问题在
    「不该和真实 app 混在同一个列表」，不在「做错了」。
  - **B 本该是 app 但用大屏范式**（contacts_list/settings/inbox_swipe/files/
    device_monitor...）：需重设计成小屏交互。
  - **C 开发者工具**（adc_meter/frame_budget/perf_jsstats/imu_poll...）：本就
    该是调试面板，应归 Developer 分类。
- vision 实证：table_demo（多列订单表格）与 breadcrumb_demo（五级网页路径）
  在 480 屏上被判定「为手机/平板设计、阅读吃力、易误触、不符合小屏」。

## 参照实现：contacts_card（新增 app）

用同一功能（通讯录）演示**小屏原生范式 vs 手机式长列表**的差别：

- 旧 `contacts_list`：分组 + sticky header + 长滚列表（email/phone 范式）
- 新 `contacts_card`（本轮新增）：
  - 一屏**一张**大联系人卡：96px 头像圆 + 28px 名字 + 20px 电话
  - 顶部**分页圆点**（状态图形化，不用"第3页/共6页"文字）
  - 底部拇指区**两个 72px 高的大按钮** CALL / NEXT（符合 G2 0.15D 拇指区规范）
  - 左右滑动切换联系人（swipe 手势）
  - 全部满足 DESIGN-TOKENS 红线：卡片圆角 12、按钮 72×190 等宽、字号 ≥14

vision 前后判定：contacts_card「明显更适合 480 小屏，一眼看一个联系人，动作
明确，触控目标大，无裁切/重叠/对齐问题」。

## 改动清单

- `examples/contacts_card/app.js`（新增，135 行，小屏原生参考 app）
- `website/playground/page.js`（catalog 注册）
- `website/playground/index.html`（script 标签；此文件硬编码 app 列表，需手动加）
- `tools/playground/build.mjs`（apps 数组）
- `website/examples.html`（gen_examples_gallery.py 重新生成）
- `website/playground/apps/*.js`、`sources.js`（build 产物）
- `tests/design_token_audit.js`（app 计数 124→125 更新）
- `docs/UI-PARADIGM-AUDIT.md`（新增，范式审计）

## 验证（全绿）

- `design_token_audit`：125 apps / **0 violations**
- `wearable-spec-audit` / `playground_css` / `r365_line_chart`：PASS
- `lume check examples/contacts_card --no-emu`：PASS (7 steps, 0 failed)
- playground 实测切换 + vision 复核：一屏一卡、无裁切、圆角统一

## 待用户拍板（无法在本轮自行决定）

50 个范式问题 app 的处置需要产品决策，三档：
1. **分类隔离**（零风险）：app 列表分 Apps / Components / Developer 三区，
   A 类组件演示 + C 类工具移出默认 app 网格。
2. **重设计 B 类**：contacts_list/settings/inbox_swipe/files 等按小屏范式改造
   （contacts_card 是第一个样板）。
3. **保留**：C 类开发者工具与 A 类组件演示保留，仅归类。

On-device 真机验收仍 deferred（本轮为模拟器 + vision 范式验证）。
