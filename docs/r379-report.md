# r379 — bezier_picker 撑满小屏：修「边距太大」

## 用户反馈（截图）

bezier_picker 内容缩在屏幕中间一小块，四周大量空白，"边距太大"。

## 根因

该 app 在 catalog 声明为 `square`，但布局代码硬编码了**圆屏内切安全方**坐标：
`SAFE_X = 76`, `CONTENT_W = 328`，所有元素 y 从 76 起、到 402 止。于是在
480×480 方屏上，内容只占了中间 328×326 的方块，**上下各浪费 ~76px、左右各
76px**——正是用户看到的"边距太大"。这是把圆屏坐标系套到方屏上的典型错误。

## 修复

改成按 shape 自适应，内容纵向铺满：

- `PAD = isRound ? 70 : 24`，`CONTENT_W = 480 - PAD*2`（方屏 432 宽 / 圆屏 340）。
- 各段高度（header/samples/按钮/replay）之和 + 4 个 GAP 反过来算出中间赛跑卡片
  的 `CARD_H`，让整列从 y=PAD 精确铺到 y=480-PAD，**没有死边距**。
- 四个预设按钮由固定 76px 改 `BTN_W = (CONTENT_W - gap) / 4` 等宽填满。
- 圆屏下字号/控件高度略收（12px / 44px）保证落在安全方内；方屏放大（13px / 52px）。
- 赛道圆点半径改为 `DOT_SIZE` 自适应、垂直居中 `(LANE_H-DOT_SIZE)/2`。

改动只在 `examples/bezier_picker/app.js`（作者仍有 `__A_*` shim，无需改桥接）。

## 验证

- `lume check examples/bezier_picker --no-emu`：PASS (7 steps, 0 failed)
- 方屏截图 vision：内容撑满、上下边距明显收窄、四按钮等宽、无裁切/重叠/拥挤。
- 圆屏截图 vision：内容落在圆形安全区内，无边缘裁切（略紧凑，可接受）。
- 门禁全绿：design_token_audit / wearable-spec-audit / playground_css。

## 备注 / 后续同类

这类「圆屏坐标套方屏 / 方屏坐标套圆屏」导致的**整块边距过大**可能不止
bezier_picker 一个。建议后续扫所有固定 `SAFE_X/CONTENT_W` 常量写死的 app，
确认其 shape 声明与坐标是否匹配。本轮只修用户点名的这一个。
