# r262 报告：战役 N2 — React 开发者概念映射文档（`docs/for-react-devs.md`）

基线 HEAD：`origin/main` `173130a`（`docs: Phase 2 north star`）；worktree `/tmp/lume-r262-wt`，分支 `r262-n2-react-docs`。本刀纯文档与文档站入口范围，**零固件 / prelude / runtime / tests / examples 改动**，未触碰任何 r261 并行禁碰文件（`runtime/shell.js`、`runtime/types/lume.d.ts`、`examples/shell_demo*`、`tests/shell_demo*`、`tests/shell_checkbox*`、`docs/roadmap.md`、`docs/r261-report.md`、`website/api.html`），`git diff origin/main --stat -- firmware/` 为空，无需 `idf.py build`，未 push。

---

## 1. 产出清单

1. [`docs/for-react-devs.md`](for-react-devs.md)：面向 React 开发者的概念映射指南，包含：
   - **10 分钟心智模型总览表**（11 组 React/Web ↔ Lume 对照）；
   - **6 组逐条深入对照**（每组含 React 代码块、经宿主实跑验证的 Lume 代码块与「本质异同」分析）：
     - 2.1 `useState` → `signal(initial)`（如实说明无组件 re-render、细粒度属性直写、更接近 SolidJS / Preact Signals，并附 `examples/counter/app.js` 实证消息流）；
     - 2.2 JSX + CSS Flexbox → `View` / `Row` / `Column` / `Text` / `Button` + 内联 `style`；
     - 2.3 `useEffect` → `lume.system.setInterval` + `lume.app.onPause` + `effect(fn)`；
     - 2.4 Controlled input → `lume.ui.shell` 受控家族（`Switch` / `Slider` / `Stepper` / `SegmentedControl` + `dispose`）；
     - 2.5 函数组件 + `props` → 工厂函数 + 参数对象 + `runtime/shell.js` 组件库（`StatusBar` / `Card` 等）；
     - 2.6 条件渲染与列表渲染 → 预建节点 + `ATTR_VISIBLE`（`5`）/ `lume.removeChild` + 静态 `.map()` / 虚拟化 `List<T>`；
   - **差异与陷阱清单**（无 DOM、无 CSS 文件、整数 px 与 256 B 文本上限、单线程同步阻塞硬件 API 与负错误码契约、内存红线与单活应用模型为何无 `react-router`、20 ms 帧率预算与 QuickJS 算力边界、模块打包边界）；
   - **下一步**（`lume create` / `lume check` / `sim.js` / `lume dev` 命令与示例/Playground/硬件契约链接）。
2. **官网入口可见性**（手写静态 HTML 站点，最小化加入口、未重构站点、未触碰 `website/api.html`）：
   - [`website/guide.html`](../website/guide.html)：在页首 intro 区新增双语 React 开发者入口 callout，并在页脚 Documentation 栏新增链接；
   - [`website/index.html`](../website/index.html)：在页脚 Documentation 栏新增双语 `For React Developers` / `React 开发者指南` 入口链接。

---

## 2. 文档内代码块与 `.d.ts` / `prelude.js` 签名一致性自查

| 文档章节 | 使用的 API / 属性 | 事实源位置 | 实证核对结论 |
|---|---|---|---|
| 2.1 State | `signal<T>(initial: T): (() => T) & { set(value: T): void }` | `runtime/types/lume.d.ts:558`; `prelude.js:337-355` | 签名一致；`===` 短路 + 同步 `__drain()`（1024 guard），无 `computed`/`batch` |
| 2.1 / 2.2 Theme | `lume.theme.set(theme)` / `get()` (`colors`, `radius`, `spacing`, `fontScale`) | `runtime/types/lume.d.ts:572-587`; `prelude.js:358-385`; `runtime/shell.js:14-30` | 签名一致；`spacing` 扩展由 `shell.js` 接管并在文中说明 |
| 2.2 Layout | `Style` (`display: 'flex'`, `flexDirection`, `justifyContent`, `alignItems`, `gap`, `padding`, `flexGrow`, `borderRadius`, `background`, `width`, `height`, `opacity`, `fontSize`, `scroll`) | `runtime/types/lume.d.ts:6-65`; `prelude.js:699-875` | 签名与取值枚举一致（`'start'`/`'end'` 非 `'flex-start'`） |
| 2.2 Text color | `Text` 的 `style.color`（`#RRGGBB` / theme token / getter） | `prelude.js:243, 762-771`（r257 `ATTR_TEXT_COLOR = 58`） | 实证 `prelude.js` 已实现并用于 `examples/counter/app.js`；文中注明源自 prelude r257 |
| 2.2 Factories | `View(props, children?)`, `Row(props?, children?)`, `Column(props?, children?)`, `Text({ text, style })`, `Button({ title, onPress, style })` | `runtime/types/lume.d.ts:79-96, 188-194, 513-544`; `prelude.js:876-961` | 签名与返回值 `Node = number` 完全一致 |
| 2.3 Timers & Lifecycle | `lume.system.setInterval/setTimeout/clearInterval/clearTimeout/log`; `lume.app.onStart/onPause/onResume/onBack` | `runtime/types/lume.d.ts:589-597, 665-672`; `prelude.js:402-407, 443-497` | 签名与 20 ms tick / 跳过丢失节拍 / 暂停停跑语义一致 |
| 2.3 / 2.6 `effect` | `effect(fn)` | `prelude.js:386-391`（用于 `examples/timer_kit/app.js:718`） | 实证全局可用；文中如实注明尚未写入 `lume.d.ts` |
| 2.4 Controlled Shell | `lume.ui.shell.Switch` (`:291-307`), `Slider` (`:401-426`), `Stepper` (`:338-363`), `SegmentedControl` (`:315-335`), `dispose` (`:509`) | `runtime/types/lume.d.ts:289-426, 509`; `runtime/shell.js:403-600` | 全部 props 名称、类型、值域与受控语义逐字对齐 |
| 2.5 Shell Kit | `lume.ui.shell.Card` (`:213-214`), `StatusBar` (`:236-241, 504`), `SafeArea` (`:200-211`), `Dialog` (`:223-231`), `Toast.show` (`:232-235`), `EdgeNavigation` (`:242-246, 506`), `Launcher` (`:488-503, 507`) | `runtime/types/lume.d.ts:198-510`; `runtime/shell.js` | `Card`/`SafeArea` 的 `children` 在 `props` 内传参，与 `View(props, children)` 区别已显式指出 |
| 2.6 Conditional | `ViewProps.visible?: boolean`; `lume.setAttr(id, 5, 0 \| 1)` (`ATTR_VISIBLE = 5`); `lume.removeChild(id)` | `runtime/types/lume.d.ts:90`; `prelude.js:224, 874`; `examples/settings/app.js:399` | 实证 `visible` 非响应式；文中以仓库真实做法为准并给出示例链接 |
| 2.6 List | `List<T>({ style: Style & { height: number }, items: T[] \| (() => T[]), itemHeight, overscan?, renderItem })` | `runtime/types/lume.d.ts:94, 189, 541`; `prelude.js:979-1044` | 签名、视口窗口化与 `overscan <= 20` 约束一致 |
| 三.4 / 三.5 Hardware & Apps | `lume.pmic.battPercent` (`:785`), `lume.net.httpGet` (`:1150`), `lume.net.httpRequest` (`:1165`), `lume.net.scan` (`:1183`), `lume.net.ws.connect` (`:1086`), `lume.apps.launch/home` (`:1023-1024`), `lume.anim.to` (`:564`), `CanvasProps` (`:155-166`) | `runtime/types/lume.d.ts` 对应行号 | 同步阻塞边界、921,600 B Canvas PSRAM 池、256 KiB bundle / 64 KiB Fs / 32 KiB HTTP 上限均与事实源一致 |

---

## 3. 验证汇总（原始输出全在 `artifacts/r262/`）

| 检查项 | 命令 | 结果 | 原始日志 |
|---|---|---|---|
| 文档 JS 代码块实跑 + counter 消息流 | `node` 提取 `docs/for-react-devs.md` 全部 `js` 代码块在 `prelude_runner` 中执行 | **8/8 JS 代码块 PASS**；`examples/counter/app.js` 实测初始创建 15 节点、每次按 `Add one` 仅发 2 条 `attr`（`ATTR_TEXT` + `ATTR_OPACITY`）、0 重建 | [`artifacts/r262/snippets_exec.log`](../artifacts/r262/snippets_exec.log) |
| `examples/counter` 打包自检 | `node tools/lume/lume.js check examples/counter --no-emu` | **PASS**（bundle 2249 bytes，exit 0） | [`artifacts/r262/lume_check_counter.log`](../artifacts/r262/lume_check_counter.log) |
| 官网静态链接与 API 校验 | `python3 scripts/check_website.py` | **PASS**（7 HTML pages，175 API entries，0 errors） | [`artifacts/r262/check_website.log`](../artifacts/r262/check_website.log) |
| 仓库内路径链接 + 代码块非 ASCII 自检 | Python 扫描 `docs/for-react-devs.md` 全部本地链接与代码块 | **51/51 路径存在（missing=0）**；**17/17 代码块非 ASCII = 0** | [`artifacts/r262/link_and_ascii_audit.log`](../artifacts/r262/link_and_ascii_audit.log) |
| 全量 host harnesses | `for f in tests/*.js; do node "$f" ...; done` | 首轮 126/127 PASS；`tests/music_player.js:181` 出现基线既有的 1 ms `Date.now()` 边界抖动（`12003 !== 12002`），随即连跑 3 次 **3/3 PASS** | [`artifacts/r262/harnesses.log`](../artifacts/r262/harnesses.log)、[`artifacts/r262/music_player_rerun.log`](../artifacts/r262/music_player_rerun.log) |
| CLI 单元测试（附带回归） | `npm test --prefix tools/lume` | **89 pass, 0 fail, 1 skipped** | [`artifacts/r262/cli_tests.log`](../artifacts/r262/cli_tests.log) |
| 固件零改动边界 | `git diff origin/main --stat -- firmware/` | **为空** | [`artifacts/r262/git_diff_firmware.log`](../artifacts/r262/git_diff_firmware.log) |

---

## 4. 真机验收边界

本轮全部验证在 Linux 宿主侧完成（`prelude_runner`、`lume check --no-emu`、`check_website.py`、`tests/*.js`）。文档中涉及的板级视觉表现、CO5300 对比度、触摸手感、USB/WiFi 推包延迟、射频与功耗等指标均明确标注为 **deferred to board bring-up**，未宣称真机验收通过。
