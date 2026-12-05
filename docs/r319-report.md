# r319 — 主题系统第二刀：组件级 token / 主题继承 / 主题过渡意图

## 0. 基线与纪律

开工前 `git fetch origin` 实测：

```
--- HEAD ---
76baaca792f2fdb1e13496963012db60b3086e1e
--- log ---
76baaca7 chore(fw-sync): publish latest firmware trio for browser esp32sim
4899640e docs(r318): implementation report with raw verification output
e518f47d docs(r318): keyframes types, API docs, heart_curve consumer and generated snapshots
21459157 feat(anim): lume.anim.keyframes() on the shared soft scheduler
4a7961b5 test(r318): host harness reproducing lume.anim.keyframes()
--- status ---
--- remote ---
76baaca792f2fdb1e13496963012db60b3086e1e
--- merge base ---
76baaca792f2fdb1e13496963012db60b3086e1e
```

HEAD 恰为任务指定的 `76baaca7`（父 `4899640e`），工作树干净，origin/main 无前进，无需 ff-merge。全程在主仓 main 工作，引擎 codebuddy / hy4free；按任务分 commit 并 push。

## 1. 实证现状（先复核，再动手）

### 1.1 `__theme` 的 signal 身份与订阅触发路径

基线 `firmware/components/lume-engine/prelude/prelude.js` 主题段（340–385 行）全文要点：

- 337–355 行 `signal(value)`：`read()` 内部调用 `__subscribe(read)`（读即订阅，无 active effect 时 no-op）；`read._subs = subs`，`read._ver = function(){return ver;}`；`read.set(v)` 做相等判断、自增 `ver` 与全局 `__version`、把 subs 入队并 `__drain()`。
- 358 行 `var __theme = signal({colors: {}, radius: undefined, fontScale: 1})`：主题快照就是一个普通 signal，`_ver` 即该 signal 的局部版本号。
- 272–277 行 `__subscribe(sig)` 把当前 `__active` effect 写入 `sig._subs` 和 `__activeDeps`；effect 对象形如 `{fn, dirty, _deps}`（386–390 行），**不携带 node id，也不携带 attr**。

真正完成 track 的消费方函数/行（不是定义处）：

| 函数 | 基线行号 | 调用 | 作用 |
| --- | --- | --- | --- |
| `__color(v)` | 939 | `var colors = __theme().colors;` | 命名色字符串（非 `#` 开头）进入 `__theme` 订阅；被 `__applyAttrs` 的 background (1021/1024)、text ink (1035/1038)、borderColor (1122)、Arc ring (1203) 等 owned effect 调用 |
| 隐式圆角 owned effect | 1109 | `var radius = __theme().radius;` | 未显式写 `borderRadius` 的 box 节点订阅主题半径 |
| `lume.theme.get()` | 380 | `var current = __theme();` | 被 `__fontPx`（1064）在 `fontSize` 为函数时经 `__bindNumeric` 的 effect 调用，因而在该路径上完成订阅 |

改动后对应行号变为 1039 / 1209 / 427；新增 `lume.theme.token(path)` 内部同样读 `__theme()`（448 行），在 style effect 中调用会保持订阅。

### 1.2 消费方清单与影响面

- `examples/` 中 40 个 app 调用 `lume.theme.set`，绝大多数只设置 `colors`/`radius`/`fontScale`/shell 的 `spacing`，样式用命名色字符串（如 `background:'surface'`、`color:'textDim'`）；直接按 `colors.<name>` 取值读取的 app 只有 `examples/ipod_music/app.js:53`（`var colors=lume.theme.get().colors;`）。
- `runtime/shell.js` 有 3 处直接读 `theme.get().colors`：`:61`（shell `color(name,fallback)`）、`:751`、`:1081`（`surfaceAlt`）。shell 包装了 `lume.theme.set/get`（`:6`,`:14`,`:30`），但主题查找仍走顶层 `colors`，不受 `components` 新增字段影响。
- 测试/站点脚本里读 `theme.get().colors` 的 harness：`tests/theme_mapping.js`、`tests/canvas_mapping.js`、`tests/text_color_attr.js`、`tests/shell_*` 等；`website/playground/sources/*` 为示例快照。
- 结论：新增可选 `components` 字段并保持 `get()` 在没有 components 时返回原来的三键对象，40 个 app 与 shell 的既有读取路径完全不变。`set()` 的整体替换语义、错误文案也未改。
- `grep -n "theme\.\(components\|extends\|transition\)"` 全仓（排除 artifacts）无输出，确认无半实现。

### 1.3 bg ATTR 是否同源；为何选降级方案 (b)

- 同源部分：`__animAttr('bg')` → `ATTR_BG_COLOR`（597–605 行），而 `__applyAttrs` 的 `s.background`/`p.bg` 也写 `ATTR_BG_COLOR`（1021/1024/1025 行）。所以 `lume.anim.to(node,{attr:'bg'})` 与样式 background 确实是同一个属性，r302 的 24-bit 插值实现在 `__animSoftTick`（581–586 行）与 `__animColorLerp`（643–648 行）。
- 不同源/不可枚举部分（决定性证据）：
  1. 主题色变化不只改 bg：还驱动 `ATTR_TEXT_COLOR`(58)、`ATTR_BORDER_COLOR`(14)、`ATTR_ARC_COLOR`(29) 和 Canvas；`__animAttr` 的 attr 表只有 x/y/width/height/opacity/bg/translateX/translateY，**没有 textColor/borderColor/arc**。只插值 bg 会让文字/边框瞬时跳色，视觉上更糟。
  2. `__theme._subs` 可达，但订阅项是裸 effect `{fn,_deps,dirty}`，没有 node id / attr；`__ownedEffects` 只是 node→effect 的单向映射，反查仍需遍历且无法判断 effect 写的是 bg 还是 text ink / radius。想按 attr 枚举订阅者必须改 effect 协议，属于在引擎里发明第二套节点遍历机制。
  3. prelude 没有 `lume.getAttr`，拿不到每个节点当前颜色作为插值起点；也没有“可见节点”查询可做“只动可见节点”的过滤。
  4. 原生 `nativeAnimate` 路径由 `__animForget(key)` 按 `node+attr` 管理，与主题的全量改名天然不同构。
- 因此按任务授权选择 **(b)**：`set(theme,{transitionMs})` 只做校验、记录意图并提供 `lume.theme.transition()` 状态查询；**主题层不做跨节点视觉动画，不新建常驻 interval**，视觉过渡交给上层 app/shell 用 `keyframes()`/`to()` 实现。d.ts JSDoc 与 `KNOWN-SIMPLIFICATIONS.md` 均如实写明该能力边界。

## 2. 实现设计

- **components**：`Theme.components?: Record<string, Record<string, string|number>>`，两层结构（组件 → token 名 → 值），token 名本身可含点，所以 `button:{'primary.bg':'#40D8B0'}` 即 `button.primary.bg`。校验：非对象/数组/嵌套对象/坏色值/非有限数一律 `throw`，错误前缀 `lume: theme `。顶层 `colors`/`radius`/`fontScale` 的校验顺序、文案完全不变；`set` 仍是先全量校验后发布（原子）。
- **共享扁平表**：`set()` 构建 `__themeFlat`，先铺 `colors`（`colors[key]` 优先），再铺 `components[group][name]` 为 `group + '.' + name`；`__color()` 和 `token()` 都查这张表。样式里写 `background:'card.bg'` 与写 `background:'text'` 走同一条 track/解析路径。
- **get()**：深拷贝 colors 与 components；仅当主题显式带 `components` 时快照才多出该键，因此旧主题（含 `tests/theme_mapping.js` 的 JSON 断言）逐字节等价。
- **token(path)**：公开 API，`token('card.bg')`/`token('text')`，未定义返回 `undefined`；内部读 `__theme()` 保持 effect 订阅。
- **extend(base,patch)**：纯函数，`clone(base)` 后递归 merge patch；对象递归、数组整体替换、`undefined` 忽略，不改入参、不调用 `set()`。校验仅 null/非对象；合法性与颜色校验仍由 `set()` 负责。`patch.colors:{}` 保留全部 base colors，与 `set()` 的整体替换（`colors:{}` 清空）在 d.ts JSDoc 中明确对比。
- **set(theme, options?)**：`transitionMs` 整数 0..2000，默认 0；校验失败不改主题也不改过渡意图；`transition()` 返回 `{transitionMs}`。全程无 `setInterval`/`setTimeout`/`__animSoft` 写入。
- **shell.js**：包装函数补传 `options`（`nativeThemeSet(next, options)`），否则 shell app 无法使用新签名；其余颜色读取不动。
- **生成物**：`tests/lib/prelude_runner.js` 的 prelude SHA-256 基准重钉；`python3 scripts/gen_api_docs.py` 生成 `website/api.html`；`node tools/playground/build.mjs` 重生成 playground prelude/全部 apps/sources。

## 3. 验证（原始输出）

### 3.1 新增 host harness

```
$ node tests/r319_theme_tokens.js
PASS components two-level validation; bad shapes/colors/depth throw
PASS token() resolves components/colors and tracks named styles
PASS extend() deep merge, arrays replace, undefined ignored, pure
PASS set() legacy snapshot, ATTR repaint and error messages unchanged
PASS transitionMs 0..2000 integer validation; transition() records intent
PASS get() returns an isolated deep copy of colors and components
PASS theme.set never starts an interval; no second scheduler
ALL R319 THEME TOKEN CASES PASSED
```

覆盖：合法/非法 components（非对象、数组、坏色值、超深层）、token 命中与未定义、命名色 effect 重绘、extend 深合并/数组替换/undefined 忽略/`colors:{}` 保留/纯函数/null 与非对象 throw、旧版 `set()` 快照与 ATTR 消息/错误文案、transitionMs 0..2000 与非整数/越界/options 非法、失败 set 的原子性、get 深拷贝、无 timer/无 anim interval。

### 3.2 全量 host harness

```
$ pass=0; fail=0; for f in tests/*.js; do node "$f" || fail++; ...
harness_pass=148 harness_fail=0
```

（首次运行曾出现 `tests/design_token_audit.js` 对新按钮 `46x38` 的 touch-target 违规；改为 `48x48` 并重生成 playground bundle 后为 0 违规：`AUDIT apps=82 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)`。）

### 3.3 CLI 单测与 lume check

```
$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5894.99138

$ node tools/lume/lume.js check examples/color_demo --no-emu
lume check examples/color_demo

[PASS] bundle   37418 bytes (27 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

完整 emu check 首次失败，原因是 `check.js` 发现 `firmware/build/` 已有旧镜像便设 `EMU_SKIP_BUILD=1`，而旧 `lume.bin` 里的 prelude 没有 `extend`：

```
[FAIL] eval
       error: TypeError: not a function
       line: 1
screenshot: artifacts/check/color_demo/tft.png
RESULT: FAIL (4 steps, 1 failed; exit 1)
```

按构建 quirk 重编固件后（见 3.5）重跑：

```
$ node tools/lume/lume.js check examples/color_demo
lume check examples/color_demo

[PASS] bundle   37418 bytes (27 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[SKIP] layout   no layout expectations for color_demo
[SKIP] perf     profile disabled

screenshot: artifacts/check/color_demo/tft.png
RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 3.4 站点脚本

```
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (183 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (82 cards)
HTML pages: 8; internal href/src and anchors checked
API: 183 catalog entries, 183 type declarations, 36 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 3.5 固件改动范围、编译与 size

`git diff --stat -- firmware/` 只含 prelude JS：

```
 firmware/components/lume-engine/prelude/prelude.js | 114 +++++++++++++++++++--
 1 file changed, 107 insertions(+), 7 deletions(-)
```

构建（VIRTUAL_ENV 泄漏与 py3.12 env quirk 均按任务给出的模板处理）：

```
$ cd /opt/esp/esp-idf && env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env bash -c '. ./export.sh >/dev/null 2>&1; cd /home/ubuntu/lume/firmware && idf.py build'
exit=0
...
[100%] Built target app
Project build complete.
lume.bin binary size 0x2ef9c0 bytes. Smallest app partition is 0x300000 bytes. 0x10640 bytes (2%) free.
Warning: The smallest app partition is nearly full (2% free space left)!
```

size：

```
$ idf.py size
DIRAM               │       248215 │    72.63 │          93545 │        341760
IRAM                │        16384 │    100.0 │              0 │         16384
Total image size: 3078471 bytes (.bin may be padded larger)
exit=0
```

本轮没有 C 源码改动，bin 增量来自 prelude 生成数组；构建与 size 均引用本轮实测数值，不与历史镜像虚构差值。

### 3.6 非 ASCII 与快照同步

```
non_ascii_added_lines= 2
```

两条均为生成器整行重写（`website/playground/prelude.js`、`sources.js`），逐字符比对确认非 ASCII 字符集与 HEAD 完全相同（`new_chars=` 空）：它们来自其他既有 app 的中文文案，**本轮手工新增代码非 ASCII = 0**；`examples/color_demo/app.js` 保持纯 ASCII。

playground 快照 diff 抽样（16 个 app bundle 变动，其中 15 个仅因 shell 包装函数补传 `options` 而重新 minify）：

```
OLD: lume.theme.set=function(e){if(!e||typeof e!="object"||Array.isArray(e))return p(e);...
NEW: lume.theme.set=function(e,r){if(!e||typeof e!="object"||Array.isArray(e))return p(e,r);...
```

`website/playground/prelude.js` 的 theme 段随 `prelude.js` 同步；`sources/color_demo.js`、`apps/color_demo.js` 随示例同步。

## 4. 消费方示例

`examples/color_demo/app.js`（ASCII）现在：

- `baseTheme.components` 定义 `card.bg`、`card.ink`、`text.muted`、`button.primary.bg` 四个组件级 token；
- `darkTheme = lume.theme.extend(baseTheme, {colors:{...}, components:{card:{...},text:{...}}})` 演示派生变体（只覆盖需要改的键）；
- `D/L` 按钮切主题时调用 `lume.theme.set(theme, {transitionMs:200})`；
- 标题、读数、toast 的颜色用 `function(){return lume.theme.token('...')}`，作为 effect 订阅主题并重绘；
- `globalThis.colorDemo` 暴露 `themeButton`/`darkTheme` 供 harness 检查。

## 5. 未做真机验收声明

本轮 **没有上板验证**。主题观感、深浅切换是否硬闪、过渡手感、触摸与显示功耗等硬件指标仍待主控轮或用户接板验收。验收范围仅为：固件编译成功、host harness 全绿（148/148）、CLI 单测全绿（90/90）、`lume check` full/--no-emu 双绿、站点脚本绿，以及 JS 逻辑自洽。任何“主题过渡已可用”的说法都只指 API 表面与意图记录，不代表视觉过渡已在引擎或板上实现。
