# r242 — `web_config` playground 注册 + `lume.net.web` 浏览器 stub（host only，无真机验收）

基线 HEAD `2822996`（`origin/main`，2026-11-29，r241 已推），worktree `/tmp/lume-r242-wt`，
分支 `r242-web-config-playground`。未 push。未改 `firmware/`、固件侧 `runtime/`、prelude、
`tools/lume/` 或其他 `examples/` 的 `app.js`（`git diff --name-only -- firmware/ runtime/ tools/lume/` 为空；
`examples/web_config/app.js` 零改动）。

## 1. 先实证，再动手

简报要求「假设可能错先实证」，两项探针均在修改前跑：

| 探针 | 实测结果 |
|---|---|
| `manifestApps().length` / `page.js` catalog | **77**（39 round + 38 square），`web_config` 不在清单 |
| 在 Node vm 中加载 `runtime.js` + 真实 prelude + 真实 `web_config/app.js` | `typeof lume.net.web === 'undefined'`；app 在 `lume.net.web.on(...)` 处抛 `TypeError: Cannot read properties of undefined (reading 'on')` |

因此 77→78 的计数级联与 `webStub()` 的缺口都是实测确认，不是照抄文档推断。

## 2. `lume.net.web` 浏览器 stub（`website/playground/runtime.js`）

新增 `webStub(options)`：内存路由表（`Map`，**last-wins**），按 `runtime/types/lume.d.ts:1149-1182`
逐条对齐；同时提供 demo HTTP 引擎 `_request(method, path, {queryRaw, body})` 供测试/注入侧发起伪请求。

| 契约（`.d.ts` / prelude） | 浏览器 stub 实现 | 验证 |
|---|---|---|
| `start(options)`：`0` / `-1` 参数 / `-2` 无 WiFi IP / `-3` 已运行 / `-4` OOM | token 必须非空字符串且 `<64`；port 整数 `1024-65535`；先查 GOT_IP 再查 running；`-4` 在浏览器无可复现的分配失败路径（诚实不伪造） | 实测 `-1/-1/-2/0/-3/0` |
| `stop()` → `0` | 清 running/token/port，返回 `0` | 实测 |
| `on(method,path,handler)`：`0` / `-1` 坏参；method 大写；path 以 `/` 开头、不含 `?`、`<192`；last-wins | 同前，key = `METHOD /path` | 实测 `-1/-1/0/0` + 第二个 handler 生效 |
| `url()`：`http://<ip>:<port>/?key=<token>` 或 `null` | 仅当 **已 start 且注入的网络态为 GOT_IP** 才返回 URL；否则 `null` | `http://127.0.0.1:8080/?key=tk` / stop 后 `null` / 无 preset 时 `null` |
| token 不匹配 → `403`，先于任何 handler | `_request` 先解 `query.key`，不符直接 `403` | 无 key 的 GET/POST 均 403 |
| 精确路由、无匹配 `404`、`GET /` 无路由显示欢迎页 | 欢迎页列出已注册路由（ASCII） | 实测 404 / 200 欢迎页含 `GET /dup` |
| handler 异常 `500`；响应归一化 `status` 默认 200、`body` 默认 `''` | 与 `__lume_web_dispatch`（prelude.js:177-195）同逻辑 | 测试覆盖 status/headers/body/query 解码 |

**关键实证纠偏**：prelude 的 `if (lume.net && lume.net.web)` 块是**原地改写**传入的 `web` 对象
（`prelude.js:196-218`），所以像 r241 的 `lume.ai` 那样「同一个引用再绑一次」无效——探针显示
`lume.net.web === __browserWeb` 为 true 但 `start` 仍是 prelude 包装器、调用即 `_start is not a function`。
修法是在 prelude 求值前先做一次浅拷贝 `const browserWeb = { ...lume.net.web }`，求值后把**干净副本**
绑成权威命名空间；prelude 包装过的原对象保留其 `__lumeWebRoutes` 记账，不再被 app 使用。

### scoped 注入与诚实默认

`LUME_DEMO_PRESETS.web_config` 只注入 `net.status() → {state:3, ip:'127.0.0.1'}`，使 app 的 500 ms
轮询能进入 GOT_IP 分支并 `start()`；不注入 kv key（app 自带 `WEB_TOKEN` 常量，即 demo key）。
全局默认仍是 `net.status() === {state:0}` 且 `url() === null`。`voice_assistant` 的
`kv.get('ai_api_key') + net.status().state` LIVE/DEMO 判定不受影响——`verify.mjs` 的
`MODE DEMO` badge 复验仍为 PASS（见 §5）。

## 3. `examples/web_config/app.js` 适配

**零改动**。61 行源码在补上 stub 后直接跑通：ASCII-only 字面量、无圆角/字号/触摸目标违规，
所以 `design_token_audit.js` 未新增任何 ACCEPTED 例外（仍为 163）。浏览器里的页面是 stub 提供的
伪请求响应，不代表真机 HTTP 行为。

## 4. 注册级联（改前实测 77，改后 78）

| 文件 | 改前 | 改后 |
|---|---|---|
| `tools/playground/build.mjs` `apps[]` | 77 | 78（`web_config` 追加） |
| `website/playground/page.js` `examples[]` | 77（39+38） | 78（**39 round + 39 square**，`web_config` 为 square，ASCII icon `WC`，中文在 `cn`/描述字段） |
| `website/playground/index.html` | 无 `web_config.js` | 增加 `<script defer src="apps/web_config.js">` |
| `tests/design_token_audit.js` | 77 / 39+38 / `audited===77` | 78 / 39+39 / `audited===78` |
| `tools/playground/verify.mjs` | "all 77 examples…" | "all 78 examples…" |
| `tests/round_corner_audit.js` | 39 round | 不变（新 app 是 square） |
| `website/examples.html`（生成） | 77 cards | 78 cards，`--check` PASS |
| 生成物 `apps/web_config.js`、`sources/web_config.js`、`sources.js` | 无 | `build.mjs` 重建 |

`grep -rn '=== 77\|77 apps\|77 examples\|39+38\|39 round + 38 square' tools/playground/*.mjs tests/*.js website/playground/index.html` 为空。

## 5. 验证（原始输出在 `artifacts/r242/`）

| 命令 | 结果 |
|---|---|
| `NODE_PATH=/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules node tools/playground/verify.mjs` | exit 0，**18 PASS / 0 FAIL**；含 `web_config: 4 nodes`、`web_config: 4 nodes (466)`、`PASS all 78 examples load at native 466 without runtime errors`；voice_assistant `DEMO badge + tap -> LISTEN` 仍 PASS。`verify.log` |
| `node tools/playground/build.mjs` ×2 | 两次 exit 0；`PASS esbuild-wasm assets and 78 editable sources` / `PASS prelude 68299 bytes; 78 apps`；生成树哈希一致（`c0dac01b…`）即幂等。`build-1st.log` / `build-2nd.log` |
| `node tests/web_config.js` | exit 0，**8 PASS**（stub API 11/11、start 码 + url 门控、on last-wins + 403/404/handler/welcome、app GET / 表单 + POST 写 kv + 400/403、500 ms 轮询渲染 URL、诚实默认、注册元数据、ASCII）。`web_config.log` |
| `for t in tests/*.js; do node $t \|\| echo "FAIL $t"; done` | **0 FAIL / 1679 PASS**，含 `tests/ai_chat.js` 与 `tests/ai.js` 不回归。`regression.log` |
| `node tests/design_token_audit.js` | `AUDIT apps=78 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)`。`design_token_audit.log` |
| `npm test --prefix tools/lume` | `# tests 87 / # pass 86 / # fail 0 / # skipped 1`。`npm-test.log` |
| `python3 scripts/gen_examples_gallery.py --check` | `examples.html gallery up to date (78 cards)`。`gallery-check.log` |

## 6. Ledger：7 → 6 剩余未注册项

`web_config` 从 r241 ledger #7 移除。剩余六项与 `docs/r240-report.md` §4 历史清单一致
（该历史报告按惯例不修改）：

| # | 项目 | 类别 | 仍未注册原因 |
|---|---|---|---|
| 2 | `games` | C | 无 `app.js`，是已注册 `games_*` 家族的辅助模块 |
| 3 | `launcher` | B+C | 需 `lume.ui`/`apps.entries` shell stub，与 `launcher_grid` 重叠 |
| 4 | `net_check` | B | 需注入配置与固定网关的 emu 验收 harness |
| 5 | `nettest_open` | B | 需固定 SSID 的 ESP-EMU 关联测试 |
| 6 | `typewriter_min` | A+C | 浏览器可用，但与已注册 `typewriter` 冗余 |
| 8 | `ws_echo` | B | 需公共 WebSocket echo stub / 服务 |

## 7. 未宣称 / 延后

未使用真机。`lume.net.web` 在浏览器里是内存路由表 + 伪请求引擎，不是真实 TCP/HTTP 服务；
token 校验、403/404/欢迎页只验证了 JS 侧语义。真机上的 socket 绑定、WiFi 关联、HTTP 状态码、
并发连接、8 KiB body 上限、app 切换自动 stop、touch/显示/电流等一律留待 board bring-up。
本轮未跑固件构建（`firmware/` 在范围外）。
