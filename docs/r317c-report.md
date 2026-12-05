# r317c — list_reorder example（手机式长按拖动排序）+ 主控收口

基线 `origin/main = 4690b224`（docs(r317)）。r317c 由 r317 之后的引擎轮起稿，随后引擎
撞 429 限流（`将在 2026-12-05 20:03:35 UTC+8 重置`，`engine_exit=0`），未收口。主控收口轮
实证半成品完整、独立复测全绿后合入。

## 交付

- `examples/list_reorder/app.js`（新增）+ `meta.json`：长按行抬起（透明度 0.85、底色高亮）
  → 拖动经 `translateY` 跟手（布局无关，不抢 List 的行布局）→ 松手按 `round(dy/ROW_H)`
  落位并重排 `order` signal；`< HOME` 返回、`onBack` 吞掉返回键。
  手势订阅按行节点 `lume.gesture.on(row, 'longpress' | 'hold' | 'holdend' | 'panstart' |
  'pan' | 'panend')`，列表窗口复用行时回调随节点 dispose 一起丢弃，不泄漏。
- 消费的是 r317 框架改动（`83b3467d` 的 LVGL 逐帧 swipe 门 + 长按仲裁）：长按赢得按压后
  不再补发 tap/pan/swipe，所以 app 侧只需处理 longpress 流，不需要自己写仲裁。
- `tests/list_reorder.js`（新增 host harness）：静态 + vm 执行 app.js，断言 8 行初始、
  `move(from,to)` 可逆重排、长按后拖 2 行在 release 时重排、释放后无卡死 DRAG 行、
  普通短 tap 不重排。
- playground 快照脚本重生成：`node tools/playground/build.mjs` →
  `PASS bundle list_reorder 2485 bytes` / `PASS prelude 83729 bytes; 82 apps`；
  `website/playground/{apps,sources}/list_reorder.js`、`sources.js`、`page.js`、
  `index.html`、`website/examples.html` 全部同步（`data-search` 中英双语、方形屏 `square`）。

## 主控复测（独立于引擎自述）

- `for f in tests/*.js; do node "$f"; done` → **0 FAIL / 146 个 harness**
  （含 `tests/list_reorder.js` 5 PASS、`tests/gestures.js`、`tests/r315_anim_orchestrate.js`）
- `npm test --prefix tools/lume` → pass 90 / fail 0
- playground 构建产物与示例源一致；工作树无遗留改动

## 未做真机验收

长按振动/抬起手感、拖动跟手度、落位动画只能上板验收。本轮只证：示例逻辑经 host harness
绿、示例可被 playground 构建、框架无回归。**不声称真机验收**；未改里程碑 checkbox。

## 备注

r316（keyframes）仍未落地（上轮 429 + resume 派发器 `command not found` 断链），
`/tmp/lume-r318-brief.md` 已写好待派发（���线 `4690b224`，keyframes 主题）。
