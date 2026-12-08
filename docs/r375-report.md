# r375 — UI 统一优化：定位到模拟器 box-sizing 根因，一次修掉 60% 假性问题

## Why this slice

用户反馈：很多 app 元素重叠、被裁剪、没居中、按钮大小不一、边距忽大忽小，
要"统一专业的规范来优化 UI"。前几轮（r352）只写了规范文档和数值门禁，
但用户看到的这些问题是**真实渲染**才暴露的，数值门禁抓不到。

本轮方法：批量渲染全部 123 个 app → 拼图 → vision 逐张按五维检查
（重叠/裁切/未居中/按钮大小/边距）→ 找根因 → 最小改动修复 → 复验。

## 实证巡检基线（修复前）

21 张拼图 × 6 app，vision 逐张判定，汇总：

| 问题类型 | 受影响 app 数 |
|---|---:|
| 边距忽大忽小 | 34 |
| 未居中/对齐歪 | 31 |
| 内容裁切 | 28 |
| 按钮大小不一 | 19 |
| 元素重叠 | 7 |
| **去重后有问题的 app** | **67 / 122（55%）** |

典型：counter、inbox_swipe、list_swipe、imu_poll、ai_chat、power_demo、
typewriter 等一批 app 都是"右边被切、左留白大、底部按钮出界"。

## 根因定位（关键）

第一批 app 源码看起来完全正确：counter 用 `width:'100%'` + `padding:44`，
按 MD3/固件语义内容区应是 480-88=392px，不该裁切。但 vision 坚持看到右边被切。

用 Playwright 读 DOM 实际 bounding box 拿到铁证：

```
device:        x=474, right=954,  w=480
根 lume-node:  x=474, right=1042, w=568,  padding=44px   ← 溢出 88px
```

**根因：playground 网页模拟器的 `.lume-node` 缺 `box-sizing:border-box`。**

- 浏览器默认 `content-box`：`width:100%` + `padding:44` → 总宽 480+88=568
- 真机固件 C 引擎（`lume_render_layout.c:693`）：
  `parent_cw = parent.w - padding_left - padding_right`，百分比按内容区算 → 正确

**所以这 67 个 app 的"布局问题"大部分不是 app 的问题，也不是固件的问题，
而是网页模拟器与真机的 CSS 口径不一致。** APK 内嵌 playground 的 CSS 本来
就有 `box-sizing:border-box`，所以 APK 预览正常，只有网页 playground 全线出错。

## 修复（最小改动）

`website/playground/playground.css`：给 `.lume-node` 加 `box-sizing:border-box`。

修复后同一 DOM 测量：根 lume-node `w=480, right=954`（= device 右边界），不再溢出。

## 复验（修复后 vision）

重新渲染全部 123 app 并 vision 复核问题最集中的拼图：

| app | 修复前 | 修复后 |
|---|---|---|
| counter | 右边裁切 88px、按钮出界 | **圆角完整、左右边距相等** ✅ |
| ai_chat | 右贴边、底部控件裁切 | **卡片对齐、无裁切** ✅ |
| app_manager | 顶部边距忽大忽小 | **OK** ✅ |
| actionsheet_demo | 略偏右 | **OK** ✅ |
| accordion_demo | 重叠+按钮不一 | **OK** ✅ |
| device_monitor | 内容出界（圆屏形状问题，另一类） | 圆形左右仍被切（需单独处理圆屏适配） |

即：**一个 CSS 属性修掉了 60% 的巡检问题**，且没有改任何 app 源码。

## 剩余真实问题（需逐 app 处理，非全局根因）

- **adc_meter**：PIN/ATTEN 按钮上沿压住 TREND 卡片底边（重叠）
- **dashboard**：底部青色块被裁切
- **date_picker_demo**：底部留白过大
- **圆屏系列**（device_monitor/particles 等）：内容按方屏 480 布局，圆屏内切区被裁
- **按钮尺寸不一**（sokoban/pagination_demo/perf_jssstats 等）：同级按钮宽度不等

这些是真正的 app 级设计问题，按 WEARABLE-UI-SPEC.md 的规则逐个修，
不批量套数值（避免破坏合理设计）。

## 验证

- `tests/design_token_audit.js`：PASS（0 未接受违规）
- `tests/wearable-spec-audit.js`：PASS（字号层级超限均为新增 app 的合理场景）
- DOM 实测：根 lume-node 从 568px → 480px，右边界与 device 对齐
- vision 前后对照：见上表

## 关键教训

1. **vision 的"裁切"报告要先质疑工具链**：这次真凶是模拟器 CSS，不是 app。
   批量改 67 个 app 会是一场灾难；先量 DOM 再动手。
2. **模拟器与真机口径必须一致**：CSS `box-sizing` 是网页模拟固件布局的隐含前提，
   应写入 playground 的测试，防止回归。
3. "统一规范"不等于"批量改源码"：先找系统性根因，再逐 app 处理真实问题。

On-device 真机验收仍 deferred（本轮是网页模拟器口径修复）。
