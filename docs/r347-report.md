# Lume r347 实施报告：`lume check --contract` / `lume contract` 双向契约漂移闸门

纯工具链 + 单处 `.d.ts` 声明补齐变更（`tools/lume/`、`runtime/types/lume.d.ts`、`website/api.html`、`tests/` 与文档）：新增 JS 实现 ↔ `runtime/types/lume.d.ts` 双向契约漂移闸门 `tools/lume/contract.js`，接入 `lume check` 管线并新增独立子命令 `lume contract [--json]`，同步补齐已存在但漏声明的 `lume.ui.shell.SwipeRow` 与 `SwipeRow.closeAll()` 并重生成 `website/api.html`。**本轮零固件改动、零 `runtime/shell.js` / `prelude.js` 语义改动、零新增 npm 依赖、未运行 esp32sim 模拟器，也未进行任何真机/板级验收。**

## §0 开工前现场核对（原始输出）

```text
$ git fetch origin
$ git log -1 --oneline
d6f9bde0 (HEAD -> main, origin/main) docs(r346): add r346 implementation report
$ git status --short
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

基线 = `d6f9bde0`，工作区干净，与 `origin/main` 无分叉（`0 0`）。全程未触碰 `firmware/` 构建目录。

## §1 代码实证对照表（文件 + 行号）

实施前逐项读取源码并实证（行号均为修改前基线 `d6f9bde0`）：

| 实证项 | 源码位置 | 实际机制与发现 |
|---|---|---|
| `SwipeRow` 漂移实证 | `runtime/shell.js:409-531,3047`；`runtime/types/lume.d.ts`（零命中） | `runtime/shell.js:409` 定义 `function SwipeRow(p)`，`:508-528` 返回 `{ row, content, action, offset(), isOpen(), close(), dispose() }`，`:531` 挂静态方法 `SwipeRow.closeAll = function () { closeSwipeRows(null); }`，`:3047` 导出 `shell.SwipeRow = SwipeRow`。`grep -n SwipeRow runtime/types/lume.d.ts` 零命中；`examples/inbox_swipe/app.js:120` 已真实消费。 |
| `composition.js` 结构模板 | `tools/lume/composition.js:1-486` | 单一只读遍历；导出显式只读常量（`KNOWN_NON_PLAYGROUND_APPS` / `KNOWN_RETIRED_R166_PATHS`）、纯解析器、`checkComposition(io)` 与 `renderComposition(result, { json })`。 |
| `check.js` 管线接入点 | `tools/lume/check.js:13,280-366,524-580` | `composition` 步在 `bundle` 之后、`--no-emu` 仍执行；三态模式 `auto|strict|off`（默认 `auto` 针对目标 app 报错、其余仓库问题 warn）；`stepSummary()` 与 `render()` 需支持 `{ code, path, detail }` 结构化问题渲染。 |
| `lume.js` CLI 接线点 | `tools/lume/lume.js:18-134,434-472` | `usage` 在 `:19-26`，命令白名单 `:35`，`--help` 子命令放行 `:33`，`--json` `:49`，`--composition/--no-composition` 互斥校验 `:90-92`，无位置参数校验 `:99-101`，分派 `:462-471`。 |
| `gen_api_docs.py` 解析口径 | `scripts/gen_api_docs.py:34-97`；`scripts/check_website.py:48-73` | 逐行大括号深度状态机：追踪 `namespace`、`nested`、`depth`、`pending`（按 `{`/`}` + `(`/`)` 平衡与末尾 `;` 判多行签名结束）；基线输出 `215` 条目、`39` 个函数命名空间。 |
| `runtime/shell.js` 导出 | `runtime/shell.js:3042-3074,3114-3205` | `shell.*` 共 31 项导出（含 `SwipeRow` 及静态 `SwipeRow.closeAll`，以及嵌套对象 `Toast.show`、非组件函数 `hsvToHex`/`hexToHsv`/`safeInsets`/`dispose`）；`var prefs = { ... }` 挂在 `lume.storage.prefs` 共 10 个方法（`keys` 在对象字面量内为完整函数体）。采用隔离 `node:vm` 载入取真实键集合（探针实测加载阶段副作用调用数组为 `[]`），避免正则硬刮对象字面量误判。 |
| `prelude.js` 与 `lume_engine.c` 分组边界 | `firmware/components/lume-engine/prelude/prelude.js:2-218,376-601,848-965,1978-2034`；`firmware/components/lume-engine/lume_engine.c:3585-3946` | 实证发现 `lume.math`/`fft`/`dsp`/`imgscale`/`crypto`/`base64`/`compress`/`raycast`/`perf`/`image`/`render`/`gpio`/`adc`/`pmic`/`imu`/`storage.{kv,Fs,Sd}`/`apps`/`net`/`net.http`/`ota`/`ble`/`audio`/`audio.mp3` 均由 C 侧 `register_bindings()` 注册；而 `lume.ai`/`theme`/`app`/`system`/`power`/`anim`/`gesture`/`net.ws`/`net.web` 由 `prelude.js` 纯 JS 定义（或包装 C `_` 内部钩子），`lume.ui.shell`/`lume.storage.prefs` 由 `runtime/shell.js` 纯 JS 定义。 |
| 既有 `r166_guard` 与步数断言 | `tests/lib/r166_guard.js:162-165`；`tests/r166_guard.js:31`；`tools/lume/lume.test.js:639,747`；`tests/r329_fwimage_freshness.js:311` | 新增 `tools/lume/contract.js` 与 `tools/lume/contract.test.js` 须登记入 `r166_guard.js`（`ALLOWED.length` 123 -> 125）；`check()` 增加 `contract` 步后总步数 6 -> 7。 |
| 重复实现排查 | `grep -rn "contract" tools/ tests/ scripts/` | 仅命中注释与测试描述字符串，无既有契约检查半实现。 |

## §2 `.d.ts` 解析口径与 `scripts/gen_api_docs.py` 逐条对照

`tools/lume/contract.js` 中的 `parseDts(source)` 未引入 `typescript` 包，直接等价重写 `scripts/gen_api_docs.py:34-97` 的行扫描状态机，并补充 `const` / `interface` / `typeof` 收集：

| `scripts/gen_api_docs.py` 行号与行为 | `tools/lume/contract.js` 等价实现 | 说明 |
|---|---|---|
| `:40-43` 维护 `namespace`、`nested = [(name, depth)]`、`depth`、`pending` | `parseDts` 维护同名四状态 `namespace`、`nested`、`depth`、`pending` | 保证与文档生成器命名空间作用域完全一致 |
| `:48-53` `complete(text)`：统计 `{`/`}` 与 `(`/`)` 差值为 0 且 `rstrip().endswith(';')` | `isCompleteSig(text)` 逐字符计数 `{`/`}`/`(`/`)` 差值为 0 且 `trimEnd().endsWith(';')` | 正确处理 `DatePicker`、`anim.to` 等多行对象返回/参数签名 |
| `:56-64` `pending` 续行累加，完成后归入 `globals_` 或 `entries`，同步更新 `depth` | 相同续行累加与 `depth` 更新（仅在 `namespace !== null` 时更新 `depth` 与 `nested`） | 保持多行签名跨行后的深度不漂移 |
| `:67-73` 顶层 `declare function (\w+)(<[^>]*>)?\s*\(` | `^\s*declare function (\w+)(?:<[^>]*>)?\s*\(` | 提取全局 prelude helper（与 `api.html` 9 个全局项一致） |
| `:74-79` 顶层 `declare namespace (lume(?:\.\w+)*)\s*\{` | `^\s*declare namespace (lume(?:\.\w+)*)\s*\{`，记录 `namespaces` 与隐式父前缀 `namespacePrefixes` | 支持如 `lume.storage` 由 `lume.storage.kv` 隐式构成（对应 TS 语义） |
| `:81-83` 嵌套 `namespace (\w+)\s*\{` 压栈 `(name, depth)` | 同口径压栈（限 `depth === 1 + nested.length` 命名空间直属层级） | 递归展开 `lume.ui.shell.Toast`、`lume.ui.shell.SwipeRow`、`lume.net.ws/http/web`、`lume.audio.mp3` |
| `:84-90` 函数 `function (\w+)(<[^>]*>)?\s*\(` 拼装全限定名 | 同口径拼装全限定名（限命名空间直属层级，避免接口内方法误入），保留重复条目供 `DUPLICATE_MEMBER` 检出 | 与实测 `gen_api_docs.py` 条目数 100% 吻合（修前 215，修后 217） |
| `:92-95` 按行更新 `depth += count('{') - count('}')` 并弹栈 `nested` | 同口径先剥离 `/*...*/` 与 `//...` 注释（保留行号与字符串字面量）再做深度计数与 `const`/`interface`/`typeof` 扫描 | 防止 JSDoc 注释里的 `typeof lume.perf.onFrame` 代码示例误触发 `DTS_SELF_INCONSISTENT` |

**`SwipeRow` 静态方法声明与 `gen_api_docs.py` 验证**：
在 `declare namespace lume.ui.shell` 中采用标准 TypeScript 同名声明合并写法：
```ts
function SwipeRow(props?: SwipeRowProps): SwipeRowHandle;
namespace SwipeRow {
  /** Close every live SwipeRow without firing onAction (call on scroll/page change). */
  function closeAll(): void;
}
```
实测 `scripts/gen_api_docs.py` 与 `scripts/check_website.py` 均可原生解析：`function SwipeRow(...)` 产出 `lume.ui.shell.SwipeRow`，`namespace SwipeRow { function closeAll(): void; }` 产出 `lume.ui.shell.SwipeRow.closeAll`，`website/api.html` 条目数由 **215 变为 217**（+2：组件函数与静态方法），函数命名空间由 39 变为 40，两脚本均零报错通过。

## §3 比对范围：A/B 组划分、`KNOWN_C_BACKED_NAMESPACES` 与 `KNOWN_DTS_ONLY`

### 3.1 A 组（JS 源在仓库内，隔离 `node:vm` 加载后双向核对）
通过最小无副作用桩（仅注入引擎内部桥接原语与 `_`-prefixed C 底层钩子，不注入任何 C 公开命名空间）在 `node:vm` 沙箱执行 `firmware/components/lume-engine/prelude/prelude.js` 与 `runtime/shell.js`（加载期 0 副作用调用），提取完整运行期对象树（共 18 个命名空间容器、82 个成员，含函数静态属性如 `SwipeRow.closeAll`、嵌套命名空间如 `Toast.show`、只读 getter 如 `lume.system.board` 与配置常量对象如 `lume.gesture.tuning`）：
- `runtime/shell.js`：`lume.ui.shell`（含嵌套 `Toast`、`SwipeRow`）、`lume.storage.prefs`
- `prelude.js`：`lume.anim`、`lume.theme`、`lume.app`、`lume.gesture`、`lume.power`、`lume.ai`、`lume.system`、`lume.net.ws`、`lume.net.web`（以及混合命名空间上 JS 追加的 `lume.apps.entries`、`lume.audio.recordStream`/`stopStream` 做正向 JS -> d.ts 核对）

### 3.2 B 组（`KNOWN_C_BACKED_NAMESPACES`，25 个 C 侧注册命名空间）
由 `firmware/components/lume-engine/lume_engine.c:3585-3945` 及各组件 C 注册函数绑定，JS 源码不在运行时 JS 文件中。本闸门不做脆弱的 C 源码静态反向解析，显式登记在 `KNOWN_C_BACKED_NAMESPACES`（跳过 `MISSING_IMPL`，仍执行 `DUPLICATE_MEMBER` 与 `DTS_SELF_INCONSISTENT` 自洽检查）：
`lume.image`、`lume.render`、`lume.gpio`、`lume.adc`、`lume.pmic`、`lume.imu`、`lume.storage.kv`、`lume.storage.Fs`、`lume.storage.Sd`、`lume.apps`、`lume.net`、`lume.net.http`、`lume.ota`、`lume.ble`、`lume.audio`、`lume.audio.mp3`、`lume.math`、`lume.fft`、`lume.dsp`、`lume.imgscale`、`lume.crypto`、`lume.base64`、`lume.compress`、`lume.raycast`、`lume.perf`。

### 3.3 显式 `.d.ts`-only 登记（`KNOWN_DTS_ONLY`，9 项）
不以宽泛通配跳过，仅显式登记经源码实证的 9 条历史声明：
1. `lume.start`（`lume.d.ts:2393`）：M1 遗留入口声明；实际 app 直接在顶层调用 `View()`，引擎调用 `__lume_start()`。
2. `lume.system.warn`（`lume.d.ts:1182`）：C 侧绑定为 `lume.warn`（`lume_engine.c:3686`），`prelude.js:570-584` 仅镜像了 `log: lume.log`，未镜像 `warn`；本轮禁止修改 `prelude.js`。
3. `lume.ui.{Arc,View,List,Text,Button,Image,Canvas}`（`lume.d.ts:196-203`）：`prelude.js` 将 7 个组件定义为顶层全局函数（对应 `lume.d.ts:916-960`），未挂到 `lume.ui` 对象上（`lume.ui` 仅由 `shell.js:3073` 创建用于挂载 `lume.ui.shell`）。

## §4 负向实证原始输出

### 4.1 补齐 `SwipeRow` 声明之前：闸门真实捕获存量漂移

```text
$ node tools/lume/lume.js contract; echo "EXIT=$?"
MISSING_DECLARATION lume.ui.shell.SwipeRow: present in JS runtime (function) but missing from runtime/types/lume.d.ts
MISSING_DECLARATION lume.ui.shell.SwipeRow.closeAll: present in JS runtime (function) but missing from runtime/types/lume.d.ts
contract: 2 problem(s) across 39 namespaces (82 JS, 247 d.ts, 0 warning(s))
EXIT=1

$ node tools/lume/lume.js check examples/inbox_swipe --no-emu; echo "EXIT=$?"
lume check examples/inbox_swipe

[PASS] bundle   82410 bytes (39 ms)
[PASS] composition 97 playground (39 round + 58 square), 0 problems
[FAIL] contract 2 problem(s)
       error: MISSING_DECLARATION lume.ui.shell.SwipeRow: present in JS runtime (function) but missing from runtime/types/lume.d.ts
       - MISSING_DECLARATION lume.ui.shell.SwipeRow: present in JS runtime (function) but missing from runtime/types/lume.d.ts
       - MISSING_DECLARATION lume.ui.shell.SwipeRow.closeAll: present in JS runtime (function) but missing from runtime/types/lume.d.ts
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: FAIL (7 steps, 1 failed; exit 1)
EXIT=1

$ node tools/lume/lume.js check examples/counter --no-emu; echo "EXIT=$?"
[WARN] contract: MISSING_DECLARATION lume.ui.shell.SwipeRow: present in JS runtime (function) but missing from runtime/types/lume.d.ts
[WARN] contract: MISSING_DECLARATION lume.ui.shell.SwipeRow.closeAll: present in JS runtime (function) but missing from runtime/types/lume.d.ts
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[PASS] composition 97 playground (39 round + 58 square), 0 problems
[PASS] contract 39 namespaces (82 JS, 247 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
EXIT=0
```

### 4.2 补齐 `SwipeRow` 之后：临时改名 `function Progress(` → `function ProgressRenamed(` 负向实证与还原

```text
exit_code=1
MISSING_DECLARATION lume.ui.shell.Progress: present in JS runtime (function) but missing from runtime/types/lume.d.ts
MISSING_IMPL lume.ui.shell.ProgressRenamed: declared in runtime/types/lume.d.ts:804 (function) but missing from JS runtime
contract: 2 problem(s) across 40 namespaces (82 JS, 249 d.ts, 0 warning(s))
after_restore_exit_code=0
contract: 0 problem(s) across 40 namespaces (82 JS, 249 d.ts, 0 warning(s))
```

## §5 验证清单原始输出

### 5.1 `node --test tools/lume/contract.test.js`（13/13 PASS）

```text
✔ 1. clean input -> ok: true, problems: [], warnings: [], accurate summary (6.601987ms)
✔ 2. MISSING_DECLARATION: JS has foo, d.ts omits it -> 1 problem with code and path (4.627942ms)
✔ 3. MISSING_IMPL: d.ts declares bar, JS omits it -> 1 problem with code and path (1.216687ms)
✔ 4. false-positive guards: interface/type ignored, typeof alias ignored, nested namespace recursion matches (2.214929ms)
✔ 5. DUPLICATE_MEMBER: same function declared twice in one namespace -> problem (1.238397ms)
✔ 6. UNREFERENCED_INTERFACE: orphan XxxProps in lume.ui.shell -> warning only (ok stays true) (1.379598ms)
✔ 7. DTS_SELF_INCONSISTENT: typeof lume.missing.thing -> problem (comments ignored) (2.451772ms)
✔ 8. KNOWN_C_BACKED_NAMESPACES: listed C namespaces skip MISSING_IMPL while unlisted namespaces fail (1.037436ms)
✔ tmp directory rootDir mode: checkContract(tmpDir) reads disk files cleanly (20.935191ms)
✔ real repository self-check: checkContract() passes with 0 problems and 0 warnings (28.901567ms)
✔ check() integration: auto vs strict vs off, --no-emu active, target-app filtering (3.994307ms)
✔ CLI: lume contract [--json], rejects positional args, mutually exclusive flags, --help coverage (990.313773ms)
✔ parseDts and filterAppContractProblems helpers stay pure and accurate (0.942601ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1227.109352
```

### 5.2 `npm test --prefix tools/lume`（108 → 121，+13 项，全绿）

```text
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10243.677267
```

### 5.3 `lume contract`、`lume contract --json`、`lume check`（`counter` 与 `inbox_swipe`）

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (82 JS, 249 d.ts, 0 warning(s))

$ node tools/lume/lume.js contract --json | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('JSON parse ok:', d.ok, 'summary:', JSON.stringify(d.summary));"
JSON parse ok: true summary: {"namespaces":40,"jsNamespaces":18,"cBackedNamespaces":25,"jsMembers":82,"dtsMembers":249,"dtsFunctions":217,"dtsConsts":32,"dtsOnlySkipped":9,"problems":0,"warnings":0}

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (15 ms)
[PASS] composition 97 playground (39 round + 58 square), 0 problems
[PASS] contract 40 namespaces (82 JS, 249 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/inbox_swipe --no-emu
lume check examples/inbox_swipe

[PASS] bundle   82410 bytes (46 ms)
[PASS] composition 97 playground (39 round + 58 square), 0 problems
[PASS] contract 40 namespaces (82 JS, 249 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 5.4 文档生成、网站校验、全量 `tests/*.js`、固件零改动与 ASCII 校验

```text
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (217 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (97 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 217 catalog entries, 217 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL=$total FAILS=$fails"
TOTAL=171 FAILS=0

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ git diff -- ':!website/api.html' | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
```

## §6 范围边界、零固件改动与未做真机验收声明

- **固件零改动**：本轮未修改 `firmware/` 下任何 C/H/CMake/Kconfig/sdkconfig/prelude 源码（`git diff --stat -- firmware/ sdkconfig*` 为空），未修改 `runtime/shell.js` 实现，未修改 vendored 组件，未引入新 npm 依赖，未运行 `idf.py build`。
- **未做真机/模拟器验收**：本轮所有验证均为宿主机 Node.js / Python 静态与单元测试；未运行 esp32sim，亦不声称任何真机/板级验收（`SwipeRow` 的真机触控手感、CO5300 显示对比度等仍留待板级 bring-up）。未改动 `docs/roadmap.md` 任何里程碑复选框或既有结论文字。
