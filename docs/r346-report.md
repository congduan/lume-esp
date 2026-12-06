# Lume r346 实施报告：`lume check --composition` 与 `lume composition` 组合/注册完整性闸门

纯工具链变更（`tools/lume/`、`tests/` 与文档）：新增跨 6 处注册点的只读完整性闸门 `tools/lume/composition.js`，接入 `lume check` 管线并新增独立子命令 `lume composition [--json]`。**本轮零固件改动、零 `runtime/` / `examples/` / 生成器改动、未运行 esp32sim 模拟器，也未进行任何真机/板级验收。**

## §0 开工前现场核对（原始输出）

```text
$ git fetch origin
$ git log -1 --oneline
9c57bc91 (HEAD -> main, origin/main) docs(r345): add implementation report and roadmap result
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

基线 = `9c57bc91`，工作区干净，与 `origin/main` 无分叉（`0 0`），根目录可用空间 `3.7G`。全程未触碰 `firmware/` 构建目录及 `/tmp/lume-r327*` 残留。

## §1 代码实证表（文件 + 行号）

实施前逐项读取源码并实证（行号均为修改前基线 `9c57bc91`）：

| 实证项 | 源码位置 | 实际机制与发现 |
|---|---|---|
| `check.js` 管线与渲染 | `tools/lume/check.js:279-521` | `check(appDir, options, deps)` 构造可注入 `io` 依赖表（`:280-291`）；依次 push `bundle`（`:318`）、可选 `fwImage`（`:323-346`）、`eval`（`:349-387`）、`layout`（`:390-404`）、`perf`（`:407-410`）、`alloc`（`:413-449`）、可选 `visual`（`:451-457`）；`result.ok = result.steps.every(s => ('skipped' in s) \|\| s.ok === true)`（`:459`）；`stepSummary()`（`:476-491`，注意 `:484` 在 `!step.ok` 时返回 `''`，自定义失败摘要需放在其前）与 `render()`（`:497-521`）。 |
| `lume.js` CLI 参数解析与分发 | `tools/lume/lume.js:18-124,424-480` | `usage` 在 `:18-25`；`parse()` 在 `:29-124`，命令白名单 `:34`，`--json` `:48`，三态 flag `--alloc-gate` / `--no-alloc-gate` 在 `:55-56,84-86,122`；`check` 分发在 `:452-456` 并设置 `process.exitCode = result.ok ? 0 : 1`。 |
| `build.mjs` 清单 | `tools/playground/build.mjs:10-17` | 顶部 `const apps = [...]`（97 项）与 `export function manifestApps() { return [...apps]; }`。 |
| `page.js` 元数据与 r207/r208 解析器 | `website/playground/page.js:2-101`；`tools/lume/examples.js:30-113` | `page.js` 是浏览器 IIFE（内含 `document.querySelector`），不可在 Node 中直接 `require`。`examples.js`（r208 修复 #4）用严格结构化 7-tuple 字符串词法分析器 `parseStringTuples()` 提取 `const examples = [...]`（禁止 `eval`/`Function`），每项 7 字符串且第 7 字段为 `'round' \| 'square'`。当前实测 97 项（39 round + 58 square）。 |
| `examples/` 目录现状 | `examples/`（实测 `fs.readdirSync`） | 共 102 个子目录：其中 `examples/games/` 无 `app.js`（仅 `README.md` + `shared.js` 公共库）；含 `app.js` 的有 **101** 个；注册进 `build.mjs` 的为 **97** 个；剩余 **4** 个（`launcher`、`net_check`、`nettest_open`、`typewriter_min`）已在 `docs/KNOWN-SIMPLIFICATIONS.md:2487-2488` 与 `docs/roadmap.md:3332,3350-3355` 明确登记为有意不入 playground 的设备端/模拟器测试应用。 |
| `design_token_audit.js` 计数守卫 | `tests/design_token_audit.js:137-151,449` | 从 `website/playground/page.js` 解析 `catalog`，在 `:149` 断言 `catalog.length === 97 && roundCount === 39 && squareCount === 58`，并在 `:449` 断言 `audited === 97`。 |
| `ws_echo.js` 清单计数守卫 | `tests/ws_echo.js:217-220` | 解析 `tools/playground/build.mjs` 的 `const apps = [...]`，在 `:220` 断言 `assert.equal(apps.length, 97, ...)`（仅校验 playground 总数，不拆圆/方屏）。 |
| `r166_guard.js` 真实机制（纠正前提） | `tests/lib/r166_guard.js:20-174`；`tests/r166_guard.js:20-53` | **重要实证纠正**：`ALLOWED` 并非 `tests/*.js` harness 白名单（`tests/` 下实有 171 个 `.js` 文件，仅 `tests/ws_echo.js` 因 r243 历史并集在内），而是 20 个历史宿主测试共享的 `git diff` 路径白名单（监控 `firmware/`、`runtime/`、`tools/lume/` 相对 `3514c76` / `94f5d4e` 的改动），共 121 项（本轮新增 `composition.js` / `composition.test.js` 后为 123 项），由 `tests/r166_guard.js:30` 锁死 `ALLOWED.length` 并验无重复。其中 12 条历史条目在磁盘上已不存在（r296 迁至 `lume-render-ext` 子模块的 11 个旧文件 + 已归档的 `docs/r243-report.md`）。 |
| `gen_examples_gallery.py` 画廊数据源 | `scripts/gen_examples_gallery.py:4-11,55-87,108-113,158-166`；`website/examples.html:68-1192` | 读取 `tools/playground/build.mjs`、`website/playground/page.js`、`website/playground/sources.js`，硬断言三集合相等（`:79`），并在 `<!-- examples-gallery:start -->` 与 `<!-- examples-gallery:end -->` 之间生成 97 张 `<article class="example-card ... data-app="...">` 卡片。因此画廊集合对齐的是 playground 集合（97 个），而非磁盘全部 101 个 `app.js`。 |
| 重复实现排查 | `grep -rn "composition" tools/ tests/ scripts/` | 仅命中 `tests/canvas_aa.c:206`（`decomposition`）及 esbuild 二进制，无既有半实现。 |

## §2 实现设计：7 项检查语义与管线集成

### 2.1 `tools/lume/composition.js` 7 条检查项

`checkComposition(io = {})` 支持真实文件系统与全内存注入（`listExamples` / `readFile` / `exists` / `loadR166Allowed` / `loadR166Changed` / `nonPlaygroundApps` / `retiredR166Paths`），返回 `{ ok, apps, problems, stats }`：

| # | 检查项 | PASS 条件 | FAIL 语义与示例消息 |
|---|---|---|---|
| 1 | 孤儿 app | 每个 `examples/<name>/app.js` 均在 `build.mjs` 中（或属于显式登记的 4 个 `KNOWN_NON_PLAYGROUND_APPS`，且未反向出现在 `build.mjs`） | 1 条聚合 problem，指明 app 名与缺失注册点：`orphan app "orphan_app": examples/orphan_app/app.js exists but missing from tools/playground/build.mjs, website/playground/page.js, website/examples.html` |
| 2 | 幽灵 app | `build.mjs` 与 `page.js` 并集中的每个 app 均有真实 `examples/<name>/app.js` | `ghost app "gamma": registered in tools/playground/build.mjs, website/playground/page.js, website/examples.html but examples/gamma/app.js does not exist` |
| 3 | `page.js` ↔ `build.mjs` 双向差集 | `Set(build.mjs) == Set(page.js)` | `registration drift "gamma": present in website/playground/page.js but missing from tools/playground/build.mjs`（双向皆报） |
| 4 | 圆/方屏分组与计数守卫 | 从 `page.js` 现算 `roundCount` / `squareCount` / `liveTotal`，与 `tests/design_token_audit.js`（`catalog.length`/`roundCount`/`squareCount`/`audited`）及 `tests/ws_echo.js`（`apps.length`）一致 | `tests/design_token_audit.js: round/square count mismatch (computed 1 round + 2 square = 3 from page.js vs guard 2 round + 1 square = 3; update guard to 1 round + 2 square)` 及 `tests/ws_echo.js: manifest count mismatch (... vs guard 99; update guard to 3)` |
| 5 | `r166_guard` 白名单完整性 | `ALLOWED` 无重复、`ALLOWED.length` 等于 `tests/r166_guard.js:30`、所有非 `KNOWN_RETIRED_R166_PATHS` 的路径在磁盘存在、所有 `gitChanged` 变更路径（`firmware/`、`runtime/`、`tools/lume/`）均已登记 | `tests/lib/r166_guard.js: changed path "tools/lume/unregistered.test.js" is not registered in ALLOWED`；`ALLOWED entry "tools/lume/deleted_file.js" does not exist on disk`；`ALLOWED.length mismatch (actual 3 vs guard 999; update guard to 3)` |
| 6 | 画廊卡片一致性 | `website/examples.html` 标记区内 `data-app` 集合等于 `build.mjs` playground 集合（对齐 `gen_examples_gallery.py` 真实行为） | `gallery card missing "beta": registered in tools/playground/build.mjs but missing from website/examples.html`（多余卡片报 `gallery card extra`） |
| 7 | 重复名与大小写冲突 | `build.mjs`、`page.js`、`examples.html` 内部均无重复名，且 `examples/` 目录名与 `page.js` 名称无大小写冲突 | `duplicate app "alpha" in tools/playground/build.mjs`；`name conflict between examples/Foo and website/playground/page.js "foo"` |

**取舍说明（已同步登记至 `docs/KNOWN-SIMPLIFICATIONS.md` r346 节）**：
- `page.js` 采用与 `tools/lume/examples.js` 同源的严格结构化 7-tuple 解析器（零 `eval`/`vm` 执行风险），且保留重复项供检查 #7 报告而非中途抛异常。
- 4 个既有非 playground 示例（`launcher`、`net_check`、`nettest_open`、`typewriter_min`）和 12 条 `r166_guard` 历史退役路径作为显式只读常量列出，不放松对任何新增孤儿、新增缺失文件或计数漂移的拦截。

### 2.2 `lume check` 集成与独立入口 `lume composition`

- 步骤顺序：`bundle` → **`composition`** →（可选 `fwImage`）→ `eval` → `layout` → `perf` → `alloc` →（可选 `visual`）。
- 三态控制（与 `--alloc-gate` / `--no-alloc-gate` 同风格，互斥报错）：
  - 默认 `auto`：对 `examples/<app>` 仅因该 app 自身的注册问题判 FAIL，全仓其它问题通过 `io.warn('[WARN] composition: ...')` 输出警告而不阻断；对 `examples/` 外的外部目录（如 `lume create` 脚手架）记 `skipped: 'app outside examples/'`。
  - `--composition`（`strict`）：全仓严格模式，任何 problem 均判 FAIL。
  - `--no-composition`（`off`）：跳过，记 `{ step: 'composition', skipped: '--no-composition' }`。
- **为何 `--no-emu` 与 `--visual` 下 `composition` 仍执行**：`composition` 是纯宿主文件静态交叉检查（<80ms），不依赖固件镜像、`esp32sim` 或串口日志；这与依赖模拟器运行产物的 `eval` / `layout` / `perf` / `alloc` 本质不同，因此在无 emu 的快速本地/CI 校验中仍应生效。
- `--json` 输出中非 skipped 的 `composition` 步骤包含 `problems: string[]` 与 `stats` 对象。
- 独立入口：`node tools/lume/lume.js composition [--json]` 执行全仓严格检查，文本模式逐行打印 problem，末行输出 `composition: <k> problem(s) across <n> apps`，退出码 `0/1`。

## §3 既有测试与守卫同步（改前 / 改后）

| 文件与行号 | 改前 | 改后 | 原因 |
|---|---|---|---|
| `tools/lume/lume.test.js:639-645` | `['bundle', 'eval', 'layout', 'perf', 'alloc']`（5 步） | `['bundle', 'composition', 'eval', 'layout', 'perf', 'alloc']`（6 步，同步索引 +1） | `check()` 在 `bundle` 后新增 `composition` 步骤 |
| `tools/lume/lume.test.js:745` | `parsed.steps.length === 5` | `parsed.steps.length === 6` | `--no-emu --json` 新增 `composition` 步骤 |
| `tests/r329_fwimage_freshness.js:311` | `assert.equal(parsed.steps.length, 5);` | `assert.equal(parsed.steps.length, 6);` | 同上 |
| `tests/lib/r166_guard.js:161-164` | 121 项（末项 `tools/lume/check.test.js`） | 123 项（追加 `tools/lume/composition.js`、`tools/lume/composition.test.js`） | 20 个历史 harness 监控 `tools/lume/` 相对 `94f5d4e` 的改动 |
| `tests/r166_guard.js:30` | `assert.equal(ALLOWED.length, 121);` | `assert.equal(ALLOWED.length, 123);` | 与 `r166_guard.js` 并集长度对齐 |

## §4 真实仓库自检与全量验证（原始输出）

### 4.1 真实仓库自检（`lume composition` 与 `--json` 头部）

```text
$ node tools/lume/lume.js composition
composition: 0 problem(s) across 97 apps
EXIT=0

$ node tools/lume/lume.js composition --json | head -n 25
{
  "ok": true,
  "apps": [
    {
      "name": "abc123",
      "registered": {
        "build": true,
        "page": true,
        "gallery": true,
        "tokens": true,
        "wsEcho": true,
        "guard": true
      },
      "problems": []
    },
    {
      "name": "accordion_demo",
      "registered": {
        "build": true,
        "page": true,
        "gallery": true,
        "tokens": true,
        "wsEcho": true,
        "guard": true
      },
```

当前仓库自检 **全绿（0 problems）**：`stats = { examples: 101, playground: 97, nonPlayground: 4, round: 39, square: 58, gallery: 97, r166Allowed: 123 }`。

### 4.2 单元测试：`tools/lume/composition.test.js`（9/9 PASS）

```text
$ node --test --test-reporter=tap tools/lume/composition.test.js
TAP version 13
ok 1 - 1. consistent fixture -> ok: true, problems: [], accurate stats and per-app map
ok 2 - 2. orphan app (examples/<name>/app.js exists, absent from build/page/gallery) -> 1 problem naming app and missing points
ok 3 - 3. ghost app (registered in build.mjs/page.js, missing examples/<name>/app.js) -> problem
ok 4 - 4. round/square count mismatch -> problem states live X round + Y square vs guard M round + N square
ok 5 - 5. r166_guard: unallowlisted changed path, nonexistent ALLOWED file, and ALLOWED.length drift -> problems
ok 6 - 6. duplicate names (build.mjs, page.js, gallery) and bidirectional drift -> problems
ok 7 - 7. real repository self-check: checkComposition() passes cleanly and aligns with build.mjs and page.js
ok 8 - check() integration: auto vs strict vs off, --no-emu keeps composition active, warnings on unrelated problems
ok 9 - CLI: lume composition [--json], mutually exclusive flags, and --help coverage
1..9
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

### 4.3 CLI 全量单元测试：`npm test --prefix tools/lume`（108/108 PASS）

```text
$ npm test --prefix tools/lume -- --test-reporter=tap | tail -n 10
1..108
# tests 108
# suites 0
# pass 108
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

（较 r344 基线 99 用例新增 `composition.test.js` 9 例，共 108 pass / 0 fail。）

### 4.4 全量宿主测试：`tests/*.js`（171/171 PASS，0 FAIL）

```text
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "DONE total=$total fails=$fails"
DONE total=171 fails=0
```

### 4.5 `lume check` CLI 实测（`--no-emu` 仍执行 composition，`--no-composition` 跳过）

```text
$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[PASS] composition 97 playground (39 round + 58 square), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (6 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-composition --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (17 ms)
[SKIP] composition --no-composition
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (6 steps, 0 failed; exit 0)
```

### 4.6 文档与网站检查、固件零改动、非 ASCII 代码行检查

```text
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (215 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (97 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 215 catalog entries, 215 type declarations, 39 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ git diff -- tools/ tests/ docs/build.md | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' tools/lume/composition.js tools/lume/composition.test.js | wc -l
0
```

## §5 范围与验收边界声明

- 本轮**未修改**任何 `firmware/` 源码或 `sdkconfig*`、未修改 `runtime/`、`examples/`、`scripts/`；未触碰 `firmware/build*` 与 `/tmp/lume-r327*`。
- 本轮**未运行 esp32sim 模拟器**，也**不声称任何真机/板级验收**。所有验证均为宿主机 Node.js / Python 静态与单元测试。
