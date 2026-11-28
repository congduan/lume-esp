# r243 — `ws_echo` playground 注册 + `lume.net.ws` 浏览器 stub（host only，无真机验收）

基线 HEAD `af2975b`（`origin/main`，2026-11-29，r242 tip），worktree `/tmp/lume-r243-wt`，
分支 `r243-ws-echo-playground`。未 push。未改 `firmware/`、固件侧 `runtime/`、prelude、
`tools/lume/` 或其他 `examples/` 的 `app.js`（`git diff --name-only -- firmware/ runtime/ tools/lume/` 为空；
`examples/ws_echo/app.js` 零改动）。

## 1. 先实证，再动手

简报要求「假设可能错先实证」，修改前的探针结果：

| 探针 | 实测结果 |
|---|---|
| `manifestApps().length` / `page.js` catalog | **78**（39 round + 39 square），`ws_echo` 不在清单 |
| `website/playground/runtime.js:500` 原 stub | `ws: { _connect: () => -3, _send: () => -1, _close: () => -1 }`；真 prelude 的 `connect()` 包装器会调 `_connect`，注入 GOT_IP 后只能拿到 `-3` |
| `examples/ws_echo/app.js` 调用链 | `lume.net.connect()` → 500 ms 轮询 `lume.net.status().state === GOT_IP` → `lume.net.ws.connect(url, {onMessage,onClose,onError}, cb)` → `handle.send(str)`；成功态需要 stub 把 `_connect` 返回的 id 通过 `__lume_dispatchWS(id,1,…)` 回投，才有 handle |

因此 78→79 的计数级联与 `wsStub()` 的缺口均为实测确认，不是照抄文档推断。

## 2. `lume.net.ws` 浏览器 stub（`website/playground/runtime.js`）

新增 `wsStub(options)`：内存连接表（`Map`，id → `{url, headers}`）+ 异步 echo 引擎。
契约对照 `runtime/types/lume.d.ts:1014-1031` 与固件 prelude 的 `__lume_dispatchWS`
（`firmware/components/lume-engine/prelude/prelude.js:48-106`）：

| 契约 / 语义 | 浏览器 stub 实现 | 验证 |
|---|---|---|
| `_connect(url, headers)` → id ≥ 0 / 负值 | URL 必须匹配 `^wss?://`（与 prelude 一致再校一次）；headers 为字符串或 undefined；`connections.size >= 2` 时返回 `-1`（d.ts 明文「at most two connections」） | 实测 `0 / 1 / -1 / -1` |
| 诚实默认 | 无 scoped preset 时 `_connect` 直接返回 `-3`（浏览器无真实 TCP），与现状一致 | 实测 `-3`，`net.status().state === 0` |
| `_send(id, data)` → 0 / 负值 | id 必须在表内；data 必须为 `string` 或 `ArrayBuffer`（跨 realm 用 `Object.prototype.toString` 判定）；异步（`setTimeout 0`）把同一帧 `_dispatch(id,2,data)` 回投到该连接的 `onMessage` | 实测 `-1 / -1 / 0`，文本与二进制回投均到达 |
| `_close(id)` → 0 / 负值 | id 必须在表内；先删表项再异步 `_dispatch(id,3,null)` 触发 `onClose` | 实测 `-1 / 0`，size 2→1 |
| prelude 回调链 | `_connect` 的 open 事件必须异步，等 prelude 注册完 `__wsPeers[id]` 才能投递；`createSession` 在 prelude 求值后把作用域内的 `__lume_dispatchWS` 注入为 `__browserWs._dispatch` | 实测 `cb(null, handle)` → `onOpen` → `onMessage` → `onClose` |

**与 r242 的 `webStub()` 同构**：诚实默认 + scoped demo 注入 + prelude 求值后重绑权威 stub。
差异是 ws 的 prelude 包装器只调用 `_connect/_send/_close`（stub 本身已实现），无需像 `web`
那样做浅拷贝重绑；只补一个 `_dispatch` 注入口即可。`_size()` 是 demo-only 内省，不在 `.d.ts` 契约内。

### scoped 注入与诚实默认

`LUME_DEMO_PRESETS.ws_echo` 注入 `net.status() → {state:3, ip:'127.0.0.1'}` 与 demo-only 标志
`net.wsEcho: true`。前者让 app 的 500 ms 轮询进入 GOT_IP 分支，后者由 `wsStub()` 读取并开启 echo。
全局默认仍是 `net.status() === {state:0}` 且 `_connect === -3`。`voice_assistant` 的
`kv.get('ai_api_key') + net.status().state` LIVE/DEMO 判定不受影响——`verify.mjs` 的
`MODE DEMO` badge 复验仍为 PASS（见 §5）。

## 3. `examples/ws_echo/app.js` 适配

**零改动**。39 行源码在补上 stub 后直接跑通：ASCII-only 字面量、无圆角/字号/触摸目标违规，
`design_token_audit.js` 未新增任何 ACCEPTED 例外（仍 163）。浏览器里的页面是内存 echo，
`wss://echo.websocket.org` 与真实 TLS/WiFi 对端完全不涉及。

## 4. 注册级联（改前实测 78，改后 79）

| 文件 | 改前 | 改后 |
|---|---|---|
| `tools/playground/build.mjs` `apps[]` | 78 | 79（`ws_echo` 追加） |
| `website/playground/page.js` `examples[]` | 78（39+39） | 79（**39 round + 40 square**，`ws_echo` 为 square，ASCII icon `WS`，中文在 `cn`/描述字段） |
| `website/playground/index.html` | 无 `ws_echo.js` | 增加 `<script defer src="apps/ws_echo.js">` |
| `tests/design_token_audit.js` | 78 / 39+39 / `audited===78` | 79 / 39+40 / `audited===79` |
| `tools/playground/verify.mjs` | "all 78 examples…" | "all 79 examples…" |
| `tests/round_corner_audit.js` | 39 round | 不变（新 app 是 square，浏览器审计仍访问 39 个 round app） |
| `tests/ota_consumers.js` `R166_ALLOWED` | 未登记 r243 路径 | 追加 6 条 r243 路径作诚实列举；守卫 diff 范围仍为 `firmware/ runtime/ tools/lume/`，谓词与 BASE 未改 |
| `website/examples.html`（生成） | 78 cards | 79 cards，`--check` PASS |
| 生成物 `apps/ws_echo.js`、`sources/ws_echo.js`、`sources.js` | 无 | `build.mjs` 重建 |

全量 grep `=== 7[0-9]` / `apps.length` / `78 apps` / `39+39` 后确认只有上述计数断言需要改；
`ota_consumers.js` 的 manifest 检查是 `list.length > 0 && list.includes('dashboard')`（数据驱动，非计数），
`tests/lume_context.js` / `tests/playground_manifest.js` / `tests/examples_gallery.js` 均从生成物动态复算，无需改。
`tests/shell_components.js` 中出现的 `78` 是像素坐标，不是 app 计数。

## 5. 验证（原始输出在 `artifacts/r243/`）

| 命令 | 结果 |
|---|---|
| `NODE_PATH=/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules node tools/playground/verify.mjs` | exit 0，**18 PASS / 0 FAIL**；含 `ws_echo: 5 nodes`、`ws_echo: 5 nodes (466)`、`PASS all 79 examples load at native 466 without runtime errors`；voice_assistant `DEMO badge + tap -> LISTEN` 仍 PASS。`verify.log` |
| `node tools/playground/build.mjs` ×2 | 两次 exit 0；`PASS esbuild-wasm assets and 79 editable sources` / `PASS prelude 68299 bytes; 79 apps`；两份日志 `diff` 为空即幂等。`build-1st.log` / `build-2nd.log` |
| `node tests/ws_echo.js` | exit 0，**8 PASS**（stub API 8/8、诚实默认、返回码/2 连接上限/帧类型门控、prelude open→文本 echo→二进制 echo→close、app 全流程收到 echo、无 preset 不连接、注册元数据、ASCII）。`ws_echo.log` |
| `for t in tests/*.js; do node $t \|\| echo "FAIL $t"; done` | **0 FAIL / 1687 PASS**（r242 为 1679，新增 harness +8）。`regression.log` |
| `node tests/design_token_audit.js` | `AUDIT apps=79 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)`。`design_token_audit.log` |
| `PLAYWRIGHT_MODULE=… node tests/round_corner_audit.js` | `AUDIT round_apps=39 risks=0 watchface=0`；`PASS browser audit visited all 39 round apps`（39 round 不变）。`round_corner_audit.log` |
| `npm test --prefix tools/lume` | `# tests 87 / # pass 86 / # fail 0 / # skipped 1`。`npm-test.log` |
| `python3 scripts/gen_examples_gallery.py --check` | `examples.html gallery up to date (79 cards)`。`gallery-check.log` |

## 6. Ledger：6 → 5 剩余未注册项

`ws_echo` 从 r242 ledger #8 移除。剩余五项与 `docs/r242-report.md` §6 历史清单一致
（该历史报告按惯例不修改）：

| # | 项目 | 类别 | 仍未注册原因 |
|---|---|---|---|
| 2 | `games` | C | 无 `app.js`，是已注册 `games_*` 家族的辅助模块 |
| 3 | `launcher` | B+C | 需 `lume.ui` / `apps.entries` shell stub，与已注册 `launcher_grid` 重叠 |
| 4 | `net_check` | B | 需注入配置与固定网关的 emu 验收 harness |
| 5 | `nettest_open` | B | 需固定 SSID 的 ESP-EMU 关联测试 |
| 6 | `typewriter_min` | A+C | 浏览器可用，但与已注册 `typewriter` 冗余 |

## 7. 未宣称 / 延后

未使用真机。`lume.net.ws` 在浏览器里是内存连接表 + echo 引擎，不是真实 TCP/WebSocket 服务；
`wss://echo.websocket.org` 的 TLS 握手、WiFi 关联、2 连接并发、64 KiB 入站上限、真实 echo 时延
一律未验证。真机上的回投时序、错误码、断线重连、touch/显示/电流等留待 board bring-up。
本轮未跑固件构建（`firmware/` 在范围外）。
