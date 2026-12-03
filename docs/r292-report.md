# r292 报告：手机级交互动画演示 app（`examples/mobile_motion`）+ Playground / 官网部署

> 证据口径：`origin/main` 基线 `3e545b8`（r291 原生快照 crossfade `47c4f51` 及对应 `fw-sync` `3e545b8` 已完整合入主仓，`/tmp/lume-r291-wt` 不存在）。本轮**零改动** `firmware/`、`runtime/` 与其他 `examples/`。所有渲染帧、性能指标与交互验证均来自 `esp32sim`、host `prelude_runner` 与浏览器 Playwright；**真机触摸手感、AMOLED 观感与真实 QSPI 时序仍 deferred to board bring-up**。

## 1. 前置确认与 r291 衔接

- `git fetch origin` 后确认 `origin/main` 为 `3e545b8`（`chore(fw-sync): publish latest firmware trio for browser esp32sim`），r291（`47c4f51`）已合入且无未提交现场。
- r291 的原生快照 crossfade 在 C 侧 `lume_render_output.c` 生效于 **app 间切换边界**（实测 `esp32sim` 中 `<home> -> mobile_motion` 自动触发 `mode=snapshot` 13 帧 60 FPS 混合淡入，无黑谷、无超时；见 `artifacts/r292/emu-serial.log` L162–L170）；它不暴露 JS 内部页面快照 API。
- 因此 `mobile_motion` 的场景 4（`PAGE`）在 JS/Canvas 内实现了**跟手水平滑动 + 整数 RGB crossfade**，并采用与 r291 `lume_raster_blend` 一致的整数四舍五入公式 `(src * a + dst * (256 - a) + 128) >> 8`。

## 2. 4 场景实现摘要与物理手感参数

全部 4 场景由单个 `lume.system.setInterval(tick, 16)`（60 Hz 目标）驱动，插值运算全为 Q8（`1.0 = 256`）纯整数，静止后自动休眠（0 空闲重绘）；交互控件与核心文字全部落在圆屏 466 内切安全区（480 逻辑坐标 `[76, 404] × [76, 404]`），底部 4 个切换标签 `76 × 50 px`（原生 466 缩放后 `74 × 49 px ≥ 48 × 48 px`），UI 字面量 100% ASCII。Canvas 尺寸 `328 × 212 = 69,536 px`（双缓冲 PSRAM 占用 `278,144 B`，仅占 `921,600 B` 池的 `30.2%`）。

| 场景 | 交互手势 | 核心物理参数与出处 | 局部脏区策略 |
|---|---|---|---|
| **0 · LIST（惯性列表）** | 上下拖动 / 点击轻推 | 惯性衰减 `248/256 = 0.96875` / 16ms（对应 Apple WWDC 2018 Session 803 `UIScrollView.DecelerationRate.normal = 0.998/ms`，`0.998^16 = 0.9685`）；越界橡皮筋双曲阻力 `c = 141/256 ≈ 0.55`（上限 `64 px`）；边界回弹临界阻尼弹簧 `k = 20/256, damp = 184/256`（不越界反弹入自由滑行，实测 12 tick / ~192 ms 收敛） | 仅重绘 `328 × 212` 列表画布（全屏占比 `30.2%`）；静止后 `tick()` 跳过信号写入与重绘 |
| **1 · DRAW（侧边抽屉）** | 左侧边缘右拉 / 点击开关 | 抽屉宽 `216 px`（约 `66%` 舞台宽，Material 3 窄屏导航抽屉规范）；吸附阈值 `50%`（`108 px`）或速度轻拂覆盖 `≥ 6 px/frame`（`~375 px/s`，对标 Android `ViewConfiguration` 最小 fling 速度）；ease-out `64/256`（`0.25/frame`，8 帧 90% 到位）+ 12.5% 视差 + 8 档量化背景压暗 | 压暗档位不变时仅脏绘抽屉扫过区 `[0, 0, maxX+6, 212]`，不碰右侧静止背景；平均脏区占画布 `75.0%`（全屏 `22.6%`） |
| **2 · TAP（按压涟漪/缩放）** | 点按 / 长按释放 | 纯 signal（`sPressPack` 单 31-bit 打包信号确保 1 tick 仅触发 1 次 `onDraw`）+ 16 ms `setInterval` 插值，零系统 `animate`；按压缩放 `235/256 ≈ 91.8%`（Apple HIG / SwiftUI `0.92` 触感缩放）；回弹弹簧 `k = 52/256, damp = 172/256`；双环涟漪 `6 px/tick` 扩至 `R=72 px`（12 帧 ~192 ms，Material 3 `150–225 ms`）同步透明度 `-14/tick` 淡出 | 仅脏绘 `union(prevBtnRippleBox, curBtnRippleBox)` + 底部遥测条 `2` 个紧凑矩形；平均脏区占画布 `54.0%`（全屏 `16.3%`） |
| **3 · PAGE（页面切换）** | 左右拖动 / 点击翻页 | 吸附阈值 `35%`（`115 px`，iOS `UIPageViewController` / Android `ViewPager2` 惯例）或轻拂 `≥ 5 px/frame`（`~312 px/s`）；越界 `0.55` 橡皮筋 + 弹簧吸附；同步平移与 r291 同口径整数 RGB crossfade | 拆分为卡片视口 `[0, 6, 328, 174]` 与底部页码指示点 `[112, 184, 104, 22]` 两个脏区；平均脏区占画布 `85.4%`（全屏 `25.8%`） |

## 3. 性能证据

### 3.1 `lume check` 全流程（`esp32sim` + 浏览器 `--visual`）

```text
$ node tools/lume/lume.js check examples/mobile_motion
lume check examples/mobile_motion

[PASS] bundle   15284 bytes (23 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[SKIP] layout   no layout expectations for mobile_motion
[SKIP] perf     profile disabled

screenshot: artifacts/check/mobile_motion/tft.png
RESULT: PASS (4 steps, 0 failed; exit 0)
```

`esp32sim` 串口日志摘录（`artifacts/r292/emu-serial.log`）：
```text
I (2698) lume-engine: engine recv RELOAD -> recycle runtime
I (2700) lume-render-out: transition: snapshot taken 480x480 (460800 bytes)
I (2701) lume-render-out: transition: overlay created (480x480) snapshot
I (2702) lume-render-out: transition: covered (snapshot ready)
I (2711) lume-engine: runtime up; eval app '<embedded-demo>' (15284 bytes)
I (2790) lume-engine: js: MOBILE MOTION READY scenes=4 canvas=328x212
I (2793) lume-engine: app eval ok; entering event loop
I (3014) lume-render-out: transition: revealed (overlay removed, frames=13, mode=snapshot)
I (3015) lume-render-out: transition: snapshot buffer released
```

- 首帧加载+求值耗时：`2793 - 2711 = 82 ms`（含首帧完整渲染），并完成 r291 原生快照 13 帧 60 FPS crossfade。
- `lume check --visual`（`artifacts/r292/visual.json`）：`t = 1s / 3s / 6s` 三帧累积 `canvasDrawCalls = 52 / 52 / 52`（远低于 `250` 预算，静止 0 空转重绘），`nonEmptyRatio = 1.0`，全部视觉断言 PASS。

### 3.2 四场景稳态帧耗时与脏区占比（`artifacts/r292/perf-bench.json`）

在真实 firmware `prelude.js`（`tests/lib/prelude_runner.js`）下对 4 个活跃动效场景各跑至收敛：

| 场景 | 活跃帧数 | Host JS avg (ms) | Host JS p95 (ms) | Host JS max (ms) | Draw ops/帧 | 脏矩形数/帧 | 画布脏区比 | 整屏脏区比 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `list_scroll` | 27 | **0.383** | 1.109 | 1.517 | 27.7 | 1.00 | 100.0% | **30.2%** |
| `drawer_slide` | 25 | **0.124** | 0.167 | 0.227 | 16.2 | 1.00 | 75.0% | **22.6%** |
| `press_ripple` | 16 | **0.110** | 0.187 | 0.187 | 9.9 | 2.00 | 54.0% | **16.3%** |
| `page_switch` | 42 | **0.140** | 0.215 | 0.865 | 15.9 | 2.00 | 85.4% | **25.8%** |

所有活跃动效场景单帧绘制操作仅 `9.9–27.7` 条、整屏脏区仅 `16.3%–30.2%`，稳态 JS 耗时远低于 16 ms 预算。

### 3.3 截图产物（`artifacts/r292/`）

- `artifacts/r292/emu-tft.png`：真实 `esp32sim` 固件渲染帧（并转为 `website/assets/shots/mobile_motion.webp` 供官网画廊与首页精选使用）
- `artifacts/r292/scene-0-list.png`：场景 0 惯性滚动 + 底部越界回弹条
- `artifacts/r292/scene-1-drawer.png`：场景 1 侧边抽屉展开 + 量化压暗背景
- `artifacts/r292/scene-2-press.png`：场景 2 按钮按压缩放 + 双环涟漪 + 实时信号遥测
- `artifacts/r292/scene-3-pager-mid.png` / `scene-3-pager.png`：场景 3 页面跟手过渡中段与 Page 2 落定态
- `artifacts/r292/scene-round-466.png`：原生 466×466 圆屏模式安全区验证截图

## 4. Playground / 官网注册与全量回归

- **双源注册（80 → 81 apps）**：`tools/playground/build.mjs` + `website/playground/page.js` + `website/playground/index.html`，`node tools/playground/build.mjs` 重新生成 `apps/mobile_motion.js`、`sources/mobile_motion.js` 与 `sources.js`。
- **官网入口**：`python3 scripts/gen_examples_gallery.py` 生成第 81 张画廊卡片（附真实 `esp32sim` 缩略图 `website/assets/shots/mobile_motion.webp`，无误报 `Board hardware` 徽章）；`website/index.html` 精选区挂入 `Mobile Motion` 卡片并将示例计数同步至 81。
- **回归结果**：
  - `node tests/mobile_motion.js`：全部 PASS（纯整数物理 4 场景 + 480/466 真实 prelude + 0 空转 + 注册一致性）。
  - `node tests/design_token_audit.js`：`AUDIT apps=81 violations=0 (round=0 square=0)`。
  - 全量 JS host sweep（`tests/*.js`）：**141/141 PASS, 0 FAIL**。
  - CLI 单测（`npm test --prefix tools/lume`）：**90/90 PASS, 0 FAIL**。
  - Playground Playwright（`tools/playground/verify.mjs`）：全 PASS（含新增 `mobile_motion` 4 场景实时交互+编辑器测试，及 81/81 480 与原生 466 全量加载测试）。
  - 官网检查：`python3 scripts/check_website.py`（8 pages / 81 gallery cards）与 `python3 scripts/gen_api_docs.py --check`（176 entries）全绿。
- **固件三件套**：本轮未修改 `firmware/`，固件产物无变化，无需触发额外固件重建。
