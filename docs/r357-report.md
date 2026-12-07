# Lume r357 Report — Wearable-UI-SPEC 字号收敛 wave 1（28 → 1，纯 app 层，零固件/零 runtime 改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
f3f2ed6e (HEAD -> main) docs(r356): add r356 report, roadmap result and known-simplifications entry
6	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `f3f2ed6e`（r356 收口，本地领先 `origin/main` 6 个 commit、落后 0 个），跟踪文件工作区干净；两个未跟踪早轮文件 `docs/WEARABLE-UI-SPEC.md` 与 `tests/wearable-spec-audit.js` 已按要求在 commit 0 (`da04aa95`) 原字未改纳入版本库。根分区使用率 93%（剩余 3.6G），本轮不跑 `idf.py build` 与 esp32sim。

---

## 1. `tests/wearable-spec-audit.js` 真实提取逻辑实证

动手前先读 `tests/wearable-spec-audit.js` 原文（第 37–89 行，原样贴出）：

```javascript
function audit(name, shape) {
  const S = shape==='round'?466:480;
  // Use the packed playground bundle so ESM apps (import/export) are covered too.
  const bundle = fs.readFileSync(path.join(ROOT,'website/playground/apps',name+'.js'),'utf8');
  const m = bundle.match(/window\.LUME_APPS\["[^"]+"\]\s*=\s*"((?:[^"\\]|\\.)*)";?\s*$/);
  if (!m) return {name,shape,error:'cannot extract bundle source'};
  const script = JSON.parse('"'+m[1]+'"');
  const preamble = "if(!lume.raycast)lume.raycast={setMap:function(){},setTextures:function(){},render:function(){}};\n";
  let h;
  try { h = runApp(preamble+script, { screen:{w:S,h:S} }); }
  catch(e){ return {name,shape,error:String(e.message||e)}; }

  const nodes=new Map(); const press=new Set(); const removed=new Set();
  for (const m of h.messages) {
    if (m[0]==='create') { nodes.set(m[1],{id:m[1],kind:m[2],parent:m[3],cw:m[4],ch:m[5],attrs:{}}); }
    else if (m[0]==='attr') {
      const n=nodes.get(m[1]); if(!n) continue; n.attrs[m[2]]=m[3];
    } else if (m[0]==='press') press.add(m[1]);
    else if (m[0]==='remove') removed.add(m[1]);
  }
  const alive=id=>{let c=nodes.get(id);while(c){if(removed.has(c.id))return false;c=nodes.get(c.parent);}return true;};

  const fonts=new Set(); const cta=[]; const pads=[];
  for (const [id,n] of nodes) {
    if (!alive(id)) continue;
    const a=n.attrs;
    if (typeof a[ATTR.FONT]==='number') fonts.add(a[ATTR.FONT]);
    const isBtn = n.kind===2 || press.has(id);
    if (isBtn) {
      const hgt = typeof a[ATTR.HEIGHT]==='number'?a[ATTR.HEIGHT]:n.ch;
      const txt = typeof a[ATTR.TEXT]==='string'?a[ATTR.TEXT]:'';
      const bg = a[ATTR.BG];
      cta.push({text:txt.slice(0,18),h:hgt,bg});
    }
    // root-level container padding
    if (n.parent===1 || n.parent===0 || n.parent===undefined) {
      if (typeof a[ATTR.PADDING]==='number') pads.push(a[ATTR.PADDING]);
    }
  }
  // primary CTA = button with accent-ish background; among them the smallest explicit height
  const accentCta = cta.filter(c=>c.bg==='accent'||c.bg==='primary'||c.bg==='success');
  const primaryH = accentCta.length ? Math.min(...accentCta.map(c=>typeof c.h==='number'?c.h:S)) : null;
  const smallCta = accentCta.filter(c=>typeof c.h==='number' && c.h<72);

  return {
    name, shape,
    typeLevels: fonts.size,
    fontSizes: [...fonts].sort((a,b)=>a-b),
    primaryH,
    smallCta: smallCta.map(c=>`${c.text}(${c.h})`),
    rootPad: pads.length?Math.max(...pads):null,
  };
}
```

### 提取机制关键实证

1. **运行时消息采集（非正则/AST）**：通过 `tests/lib/prelude_runner.js` 执行打包后的 `website/playground/apps/<name>.js`（使用真实固件 prelude），统计所有未 `remove` 节点的 `ATTR.FONT`（属性 ID `55`）数值去重集合。
2. **Canvas 绘图字体不计入**：`ctx.font` 不走 `ATTR.FONT(55)`，不会被统计。
3. **`shell.*` 组件内部节点计入**：`runtime/shell.js` 内部渲染的 `Text`/`Button`（如 `SwipeRow` 的 `14`、`SegmentedControl`/`Spinner`/`Tabs`/`Toast` 的 `14`、`ListView` 空态的 `16`）会发出 `ATTR.FONT(55)` 并计入 app 的字号集合；因本轮禁止改动 `runtime/`，消费这些组件的 app 需将自身字号对齐到 `shell.*` 锁定的档位。
4. **必须重打包 playground 产物**：`wearable-spec-audit.js`、`design_token_audit.js` 与 `playground_manifest.js` 均读取 `website/playground/{apps,sources,sources.js}`，因此改完 `examples/<app>/app.js` 后必须执行 `node tools/playground/build.mjs` 重新生成产物。

---

## 2. 收敛结果、硬约束证据与溢出保护清单

### 2.1 28 个 app 字号前后对照表（`28 -> 1`）

| App | Shape | Before (`typeLevels` & sizes) | After (`typeLevels` & sizes) |
|---|---|---|---|
| `settings` | round | 8 (`12,13,14,15,16,18,20,22`) | 3 (`12,16,20`) |
| `adc_meter` | round | 7 (`12,13,14,16,17,19,44`) | 3 (`12,16,44`) |
| `watchface` | round | 7 (`12,13,14,20,24,32,48`) | 4 (`14,20,32,48`) — **表盘例外** |
| `inbox_swipe` | square | 6 (`12,13,14,15,16,18`) | 3 (`12,14,18`) |
| `compass` | round | 5 (`12,14,16,18,32`) | 3 (`12,20,32`) |
| `compress_roundtrip` | square | 5 (`12,13,14,16,18`) | 2 (`12,18`) |
| `range_slider_demo` | square | 5 (`13,14,15,20,26`) | 3 (`14,20,32`) |
| `voice_assistant` | square | 5 (`12,13,18,20,28`) | 3 (`12,20,32`) |
| `weather` | round | 5 (`12,13,15,20,44`) | 3 (`12,20,44`) |
| `contacts_list` | square | 4 (`13,14,15,16`) | 2 (`14,16`) |
| `counter` | square | 4 (`12,13,20,48`) | 3 (`12,20,48`) |
| `date_picker_demo` | square | 4 (`14,18,20,24`) | 3 (`14,20,24`) |
| `device_monitor` | round | 4 (`12,13,16,24`) | 3 (`12,16,24`) |
| `files` | round | 4 (`12,13,14,18`) | 3 (`12,14,18`) |
| `frame_budget` | square | 4 (`12,13,15,18`) | 2 (`12,20`) |
| `game_of_life` | round | 4 (`12,13,16,18`) | 2 (`12,20`) |
| `games_tetris` | square | 4 (`13,14,16,24`) | 3 (`12,16,24`) |
| `hr_monitor` | round | 4 (`14,16,20,32`) | 3 (`14,20,32`) |
| `image_gallery` | round | 4 (`12,13,14,21`) | 2 (`12,20`) |
| `img_view` | round | 4 (`12,13,14,20`) | 2 (`12,20`) |
| `ipod_music` | round | 4 (`14,16,18,20`) | 3 (`14,16,20`) |
| `memory` | square | 4 (`12,13,14,15`) | 2 (`12,16`) |
| `pet` | square | 4 (`12,13,16,22`) | 3 (`12,16,20`) |
| `piano` | square | 4 (`12,14,16,24`) | 3 (`12,16,24`) |
| `spectrum` | round | 4 (`12,14,18,22`) | 3 (`12,18,24`) |
| `spinner_demo` | square | 4 (`13,14,15,20`) | 2 (`14,20`) |
| `storybook` | square | 4 (`14,16,20,24`) | 3 (`14,20,24`) |
| `tabs_demo` | square | 4 (`14,16,18,24`) | 3 (`14,18,24`) |

### 2.2 `watchface` 表盘例外评估结论

`watchface` 从 7 级 (`12,13,14,20,24,32,48`) 收敛到 4 级 (`14,20,32,48`)：
- 消除噪声：将 `12`（astro 副标题 2 处）、`13`（顶角同步状态 1 处）统一归入已占 22/25 处的 `14`（LVGL 内置字号）；将 modular 2x2 卡片数值 `24` 归入 `20`（对齐 digital 秒针 `20` 且适配 `width: 124, height: 32`）。
- 无法硬压至 3 级的几何原因：`watchface` 在同一棵节点树上预挂载了 6 个表盘面板（通过可见性切换）。其中 `digital` / `modular` 全宽大时间采用 `48`（若压到 `32` 会显著削弱表盘主时间可读性），而 `rings` / `goals` / `astro` 的表盘时间嵌在环形/圆盘中央（容器宽仅 `130–176px`、高 `44–52px`），无法放大到 `48`；同时 `14` 档承载 `height: 18–24` 窄标签与 360px 长状态句，无法升到 `20`。
- **单屏实测**：任一可见表盘面板本身均为 **≤3 级**（`digital`: `{14,20,48}`、`modular`: `{14,20,48}`、`rings`/`goals`/`astro`: `{14,32}`、`analog`: `{14}`）。仅因 audit 统计全树并集而报 4 级。按简报 §1.1 第 2 条，不硬压 `48`，在 `docs/KNOWN-SIMPLIFICATIONS.md` 明确登记为「表盘例外」。

### 2.3 因溢出/盒高限制未升档清单（§1.1 第 4 条）

- `settings`（round, 328px 安全宽）：正文/按钮档保持 `16` 未升至 `20`，避免 `width: 156` 按钮（`Advertise`/`Sleep now`/`Power off`）与 `height: 24` 列表行横向溢出或垂直裁切。
- `adc_meter`（round, 328px 安全宽）：正文/标题档收至 `16` 未升至 `20`，避免 `height: 22`（`rawDisplay`、`mV`）和 `width: 174`（`ADC Voltmeter`）裁切溢出；保留 `44` 电压表主读数（`height: 50`）维持仪表可读性。
- `weather`（round）：`15`（指标卡值 `width: 96, height: 20` 与副行 `width: 176, height: 22`）降档至 `12` 而非升至 `20`，防止 `9.4 km/h` 与 `局部多云  9° / 21°` 溢出；保留 `44` 主温度（`height: 48`）。
- `memory`（square）：标题 `MEMORY`（`y: 18`，下一行在 `y: 38`，行距仅 `20px`）由 `15` 收到 `16` 未升至 `20/32`，避免与 `y: 38` 状态行垂直碰撞。
- `ipod_music`（round）：曲目列表行保持 `16` 未升至 `20`，因其盒高仅 `height: 20`。
- `pet`（square）：状态/皮肤/数值栏保持 `16` 未升至 `20`，因其盒高仅 `height: 24` 且 `HUNGER ... HAPPY ...` 横向较长。
- `piano`（square）：`OCT C4   LAST --` 保持 `16` 未升至 `20`（`height: 24`），底排 4 键对齐至 `16`；标题保留 `24`（`height: 28`）未升 `32`。
- `games_tetris`（square）：右侧栏宽仅 `170px`，`13/14` 归为 `12` 防止横向换行溢出，`LEVEL`/`LINES` 保持 `16` 未升 `20`，标题保留 `24` 未升 `32`。
- `device_monitor`（round）：小卡片数值保持 `16` 未升 `20`，大卡/标题保持 `24` 未升 `32`，适配圆屏 2x2 卡片宽度。
- `spectrum`（round）：`VU 0%` 保持 `18` 未升 `20`（`height: 28`），标题由 `22` 调至 `24` 未升 `32`（`height: 34`）。
- `storybook` / `date_picker_demo` / `tabs_demo`（square）：主标题保留 `24` 未强升 `32`，因其盒高为 `height: 32–36`。
- `inbox_swipe` / `files` / `contacts_list` / `tabs_demo` / `spinner_demo` / `compress_roundtrip`：因消费 `runtime/shell.js` 内部组件（锁定 `14` 或 `16`）或紧凑行高（`height: 18–28`），将 app 内对应档位对齐到 `14`/`16`/`18`，不强升 `20`/`32`。

### 2.4 硬约束逐条核查

1. **禁止触碰路径**：`git diff --stat f3f2ed6e..HEAD -- firmware/ runtime/ tools/lume/ sdkconfig*` 为空（0 行改动）；`tests/wearable-spec-audit.js` 与 `docs/WEARABLE-UI-SPEC.md` 仅纳入版本库，内容零修改。
2. **仅改 `fontSize` 数值**：`examples/` 下 28 个 app 共 `99 insertions(+), 99 deletions(-)`，均为纯 `fontSize` 字面量替换，0 个 UI 元素被删除，0 处布局几何（padding/gap/width/height/x/y）被修改。
3. **零新增非 ASCII 字节**：对 `git diff f3f2ed6e..HEAD -- examples/` 全部新增行扫描，`Non-ASCII added lines in examples/: 0`。
4. **语法约定**：所有改动未引入任何 ESM `import`/`export` 或非常规语法，28/28 `lume check --no-emu` 全部通过。

---

## 3. Audit 精度遗留（本轮不修 `tests/wearable-spec-audit.js`，留给下一刀）

1. **未排除不可见节点（`ATTR_VISIBLE(5) === 0`）**：`wearable-spec-audit.js` 仅过滤 `remove` 节点，未过滤初始隐藏的多页/弹窗面板。典型案例：`watchface` 6 个表盘面板同树挂载，单屏实际均 ≤3 级，audit 却统计 6 屏并集报 4 级；此外 `inbox_swipe` 的 `emptyText`（`visible: false`）与 `files` 隐藏的 viewer 面板也会在首屏被计入。
2. **未区分 app 自写字号与 `shell.*` 组件内置字号**：例如 `contacts_list` 原 `app.js` 仅用 2 级（`13, 15`），因叠加 `shell.Toast`（`14`）与 `shell.ListView` 空态（`16`）才被报为 4 级；`inbox_swipe`（`SwipeRow` 14）、`range_slider_demo`/`date_picker_demo`/`spinner_demo`（`SegmentedControl`/`Spinner` 14）、`tabs_demo`（`Tabs` 14）均存在跨层耦合。下一刀可考虑将 shell 内部节点单独标注或明确口径。
3. **读取静态打包产物 `website/playground/apps/*.js`**：若仅修改 `examples/<app>/app.js` 未执行 `node tools/playground/build.mjs`，audit 会读取旧 bundle 导致数字不变化；建议后续在 audit 头部或提示里提醒先同步 playground bundle（或校验源/包一致性）。

---

## 4. 全量验证原始输出

### 4.1 `wearable-spec-audit.js` 与基线前后对比

```text
$ node tests/wearable-spec-audit.js
lume: Card rendered without children or a11yLabel
Wearable-UI-SPEC audit: 106 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      1 apps
  root padding < 40px (G1/G2):    45 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  watchface [round] 4 levels: 14,20,32,48
```

```text
$ diff /tmp/r357-audit-before.json <(node tests/wearable-spec-audit.js --json 2>/dev/null) | head -60
4c4
<  "manyType": 28,
---
>  "manyType": 1,
10c10
<    "typeLevels": 4,
---
>    "typeLevels": 3,
13d12
<     13,
116c115
<    "typeLevels": 5,
---
>    "typeLevels": 3,
119,120d117
<     13,
<     15,
143c140
<    "typeLevels": 4,
---
>    "typeLevels": 3,
146d142
<     16,
157c153
<    "typeLevels": 4,
---
>    "typeLevels": 3,
161d156
<     18,
244c239
<    "typeLevels": 7,
---
>    "typeLevels": 4,
246,247d240
<     12,
<     13,
250d242
<     24,
261c253
<    "typeLevels": 4,
---
>    "typeLevels": 3,
263,264c255
<     13,
<     14,
---
>     12,
275c266
<    "typeLevels": 4,
---
>    "typeLevels": 2,
278,280c269
<     13,
<     16,
<     18
---
>     20
289c278
<    "typeLevels": 4,
---
```

### 4.2 `design_token_audit.js`、`ws_echo.js` 与全量 `tests/*.js` Sweep

```text
$ node tests/design_token_audit.js
PASS catalog has 106 apps (39 round + 67 square)
PASS self-check catches all 4 violation types and passes compliant fixture
lume: Card rendered without children or a11yLabel
PASS audited every catalog app via real prelude
... (164 accepted QWERTY/clear-X entries unchanged) ...
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=106 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (106 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ PASS=0; FAIL=0; for f in tests/*.js; do if node "$f" >/dev/null 2>&1; then PASS=$((PASS+1)); else FAIL=$((FAIL+1)); echo "FAIL $f"; fi; done; echo "tests/*.js sweep: $PASS passed, $FAIL failed"
tests/*.js sweep: 181 passed, 0 failed
```

### 4.3 CLI 单测、28 个 App `lume check --no-emu`、Composition / Contract / Website

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 17874.738647

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[PASS] composition 106 playground (39 round + 67 square), 0 problems
[PASS] contract 40 namespaces (89 JS, 257 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ # 28 modified apps lume check --no-emu sweep
lume check --no-emu 28 modified apps: 28 passed, 0 failed

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 106 apps

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (89 JS, 257 d.ts, 0 warning(s))

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (225 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (106 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 225 catalog entries, 225 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 4.4 Diff 范围与 ASCII 纪律核查

```text
$ git diff --stat f3f2ed6e..HEAD -- firmware/ runtime/ tools/lume/ sdkconfig*
(empty)

$ git diff --stat f3f2ed6e..HEAD -- examples/
 examples/adc_meter/app.js          | 10 +++++-----
 examples/compass/app.js            |  6 +++---
 examples/compress_roundtrip/app.js |  6 +++---
 examples/contacts_list/app.js      |  8 ++++----
 examples/counter/app.js            |  4 ++--
 examples/date_picker_demo/app.js   |  2 +-
 examples/device_monitor/app.js     |  6 +++---
 examples/files/app.js              |  8 ++++----
 examples/frame_budget/app.js       | 12 ++++++------
 examples/game_of_life/app.js       |  6 +++---
 examples/games_tetris/app.js       |  6 +++---
 examples/hr_monitor/app.js         |  2 +-
 examples/image_gallery/app.js      |  8 ++++----
 examples/img_view/app.js           |  6 +++---
 examples/inbox_swipe/app.js        |  6 +++---
 examples/ipod_music/app.js         |  2 +-
 examples/memory/app.js             |  6 +++---
 examples/pet/app.js                |  4 ++--
 examples/piano/app.js              |  4 ++--
 examples/range_slider_demo/app.js  |  8 ++++----
 examples/settings/app.js           | 32 ++++++++++++++++----------------
 examples/spectrum/app.js           |  4 ++--
 examples/spinner_demo/app.js       |  6 +++---
 examples/storybook/app.js          |  8 ++++----
 examples/tabs_demo/app.js          |  4 ++--
 examples/voice_assistant/app.js    |  6 +++---
 examples/watchface/app.js          |  8 ++++----
 examples/weather/app.js            | 10 +++++-----
 28 files changed, 99 insertions(+), 99 deletions(-)

Non-ASCII added lines in examples/: 0
```

---

## 5. 真机与仿真验收边界

本轮仅完成主机侧验证（`wearable-spec-audit.js`、`design_token_audit.js`、`tests/*.js` 181/181、`tools/lume` 121/121、28 个 app `lume check --no-emu`、playground bundle 同步与网站校验），零固件/零 runtime 改动，未执行 `idf.py build` 与 esp32sim。CO5300 480x480 AMOLED 实屏上的字号观感、中英混排宽度截断与可读性留待接板验收。
