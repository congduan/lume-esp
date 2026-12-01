# r266 报告：战役 N4 — playground 引导式 lessons

- 基线：origin/main `a9a293b`（r265 收口后）；worktree `/tmp/lume-r266-wt`，分支 `r266-playground-lessons`。
- 改动面：`website/playground/`（新增 `lessons.js`，最小改 `index.html` / `page.js` / `playground.css`）、`tools/playground/verify.mjs`、`docs/phase2-roadmap.md`、本报告、`artifacts/r266/`。未动 `firmware/` / `runtime/` / `tools/lume/` / `examples/` / prelude；未 push；guard 输出 `model=hy4flash-free ✓`。

## 写教程前的 API 实证（假设可能错先实证）

| 教程引用 | 实证来源 | 结论 |
|---|---|---|
| 第 1 课预置源码 | `website/playground/sources.js` 的 `LUME_SOURCES.counter` 与 `examples/counter/app.js` 逐字节一致（2598 字符） | 第 1 课直接引用 `window.LUME_SOURCES.counter`，不是凭记忆重写的示例 |
| `'TOTAL TAPS'` / `signal(0)` / `lume.theme.set(...)` / `Button({...,onPress:...})` / `background:'accent'` / `color:'textDim'` | `examples/counter/app.js:2-41`（与上面的 `LUME_SOURCES.counter` 同一份源码） | 文案任务里出现的字面量与 token 全部来自真实源码 |
| `lume.system.setInterval(cb, ms): number` | `runtime/types/lume.d.ts:622`；`website/playground/prelude.js` 内 `lume.system = { setInterval: function (cb, ms) { return __setTimer(cb, ms, true); }, ... }` | 秒表课的签名与返回类型属实 |
| 定时器生命周期 | 同一 prelude：`__setTimer` 接受 finite nonnegative ms（repeat 时下限 1ms）；`__lume_shutdown()` 执行 `__timers = {}` | 切 app / 切课不会遗留秒表定时器 |

## 实现内容

- `website/playground/lessons.js`：4 课渐进教程，en/zh 双语文案 + 预置源码 + 1~2 个动手任务 + 可自查判据 + 3 个「下一步」链接（README 十分钟教程、React 概念映射、agent prompt 模板）。
  1. `first-change`：原样 counter，把 `TOTAL TAPS` 改成自己的名字并运行。
  2. `cap-and-max`：`signal` 计数 + 上限，改 `var limit = 5;` 为 `100`，临时改回 `2` 快速看到 `MAX`。
  3. `accent-color`：改 `accent:'#40D8B0'`，观察 theme token 驱动的按钮换色。
  4. `stopwatch`：`signal` + `lume.system.setInterval(...)`，不点屏也自增。
- `website/playground/index.html`：editor tab 内加 `<select id="lesson-picker">` 与任务卡容器，新增 `<script defer src="lessons.js">`（先于 `page.js`，无新依赖、无构建步骤）。
- `website/playground/page.js`：`t(en, zh)` 复用 `status(en, zh)` 的语言判定；选课 = 载入预置源码 + 显示任务卡 + 走现有 `runEditor()` 编译路径；语言切换沿用 `MutationObserver(renderList)` 重建课程选项与卡片。
- `website/playground/playground.css`：仅新增 picker / 卡片的最小样式。
- `docs/phase2-roadmap.md`：N4 行按 Q1（r265）先例补「lessons 已建于 r266」；同时把已过时的「当前只读」改为编辑器与分享链接已在 r213/r214 可用。

## 验证（原始输出存放 `artifacts/r266/`）

### 1. Playwright 全量（含新增 check）

命令：`NODE_PATH=/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules node tools/playground/verify.mjs`（`artifacts/r266/verify.log`）

```
PASS guided lessons load preset source, show a bilingual task card, and compile every preset
  first-change: 2598 chars, 2 tasks, screen "TOTAL TAPS"
  cap-and-max: 927 chars, 2 tasks, screen "TAP COUNTER"
  accent-color: 804 chars, 2 tasks, screen "ACCENT COLOR"
  stopwatch: 874 chars, 2 tasks, screen "STOPWATCH"
  bilingual card: "Lesson 4 - A stopwatch with setInterval" -> "第 4 课 - 用 setInterval 做秒表" -> "Lesson 4 - A stopwatch with setInterval"
VERIFY_EXIT=0
```

同次运行全部旧用例 PASS（page load、round/466 双模式、editor 编辑与语法错误、hash/share、abc123 桌面+移动、79 app 480/466 两轮）。新增 check 逐课断言：picker 选项数、预置源码含屏显 marker、第 1 课与 `LUME_SOURCES.counter` 严格相等、任务数、3 个 next-step 链接、任务卡非空、屏幕真实渲染、无 `#error`、en→zh→en 语言跟随。

### 2. playground 重建（apps = 79 不变）

命令：`node tools/playground/build.mjs`（`artifacts/r266/build.log`，共 81 行）

```
PASS bundle counter 2249 bytes
...
PASS esbuild-wasm assets and 79 editable sources
PASS prelude 69271 bytes; 79 apps
BUILD_EXIT=0
```

### 3. 静态站检查

命令：`python3 scripts/check_website.py`（`artifacts/r266/check_website.log`）

```
examples.html gallery up to date (79 cards)
HTML pages: 7; internal href/src and anchors checked
API: 176 catalog entries, 176 type declarations, 35 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
CHECK_WEBSITE_EXIT=0
```

### 4. 全量 host harness 回归

命令：`for t in tests/*.js; do node $t || echo "FAIL $t"; done`（`artifacts/r266/tests.log`，2264 行）

```
$ grep -c '^FAIL ' artifacts/r266/tests.log
0
...
PASS wordring ~60 s smoke (taps=120, submits=39, restarts=14, draws=91765, paints=187)
ALL tests/wordring.js PASSED
...
WebSocket host prelude: PASS
```

### 5. 改动面守卫

命令：`git diff origin/main --stat -- firmware/ runtime/ tools/lume/`（`artifacts/r266/diff_guard.log`）

```
（输出为空）
DIFF_GUARD_EXIT=0
```

`git status --short` 只列出 `docs/phase2-roadmap.md`、`tools/playground/verify.mjs`、`website/playground/{index.html,page.js,playground.css}`、未跟踪的 `website/playground/lessons.js` 与 `artifacts/r266/`。因此本轮未触发 firmware build / `idf.py size`。

## 主机验证 vs 真机验收

- 以上全部是主机 / 浏览器语义级证据：esbuild 编译、预lude 模拟、DOM 渲染、语言切换、静态链接与 host harness。**没有**板子、烧录或真机测量。
- 屏幕配色、触摸手感、时序与功耗仍属战役 Q 的 board acceptance 台账；本轮不声称任何硬件验证。

## 提交拆分（不 push）

- `feat(playground): add guided bilingual lessons to the editor tab`：lessons.js + index.html + page.js + playground.css。
- `test(playground): verify lesson presets compile through the editor path`：verify.mjs 新增 check + `artifacts/r266/` 原始输出。
- `docs: mark N4 lessons built in r266 and add the r266 report`：phase2-roadmap.md + 本报告。
