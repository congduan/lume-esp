# r263 报告：战役 N3 第一刀 — agent 友好包（官方指南 + 可复制 prompt 模板）

基线：brief 给定 `origin/main` `5d94991`（Merge r261）；实测 `5d94991` 是当前 `origin/main` `fb2496c`（`chore(fw-sync): publish latest firmware trio for browser esp32sim`）的祖先，worktree `/tmp/lume-r263-wt` 从 `fb2496c` 新建，分支 `r263-n3-agent-pack`。本刀纯文档与文档站入口范围，**零 firmware / runtime / prelude / tools/lume 代码 / examples / tests 改动**，`git diff origin/main --stat -- firmware/ runtime/` 为空，无需 `idf.py build`，未 push。

---

## 1. 产出清单

1. [`docs/agent-guide.md`](agent-guide.md)：面向 AI agent 的官方指南，包含：
   - **5 分钟 agent 接入**：安装现状审计（`@lume/cli` 未发布 npm）、MCP stdio 协议说明、Claude Code `claude mcp add` 配置、Cursor `mcp.json` 配置、无 MCP 裸 agent 的 `lume context --json --skip-check` 投喂与手工 ndjson 握手；
   - **验证回路**：四级阶梯（`--no-emu` → 含 emu → `--visual` → 真机 `dev`/`deploy`）、exit code `0/1` 契约与 `--json` 判据、`skipped` 不等于 PASS；
   - **官方 prompt 模板索引**：T1/T2/T3；
   - **能力边界**：无 DOM/CSS、整数 px、同步硬件 API + 负错误码、256 KiB bundle、单活 app，引用 `for-react-devs.md` 差异清单不重复展开。
2. [`docs/agent-prompts.md`](agent-prompts.md)：三条可整段复制的 prompt 模板（英文 ASCII，便于 agent 直接执行；中文说明在模板外）：
   - **T1** 从零建 app：`create` → 逐条需求 → 两条 `check` 收口，含最小 `app.js` 骨架；
   - **T2** 给现有示例加功能：以 `examples/counter` 为底在副本上加 Reset 按钮，含补丁片段；
   - **T3** 失败自修：读 `check --json` / MCP `lume_check` → 对照 `runtime/types/lume.d.ts` 与 `docs/hardware-api.md` → 3 次上限如实报告。
3. **官网双语入口**（手写静态站，最小侵入，未重构，未触碰 `website/api.html`）：
   - [`website/guide.html`](../website/guide.html)：页首 intro 新增 agent 指南双语 callout，页脚 Documentation 栏新增入口；
   - [`website/index.html`](../website/index.html)：页脚 Documentation 栏新增同一入口。
4. 本报告与 `artifacts/r263/` 原始输出。

---

## 2. npm 发布现状审计（只审计，未发 npm、未改发布配置）

事实源 [`tools/lume/package.json`](../tools/lume/package.json)：

| 字段 | 实际值 | 对 guide 的影响 |
|---|---|---|
| `name` | `@lume/cli` | 不能写 `npm i -g lume` |
| `version` | `0.1.0` | MCP `serverInfo.version` 也是 `0.1.0`（握手实证） |
| `private` | `true` | 不能写 `npm i -g @lume/cli`（不可发布） |
| `bin` | `{ "lume": "./lume.js" }` | bin 名是 `lume`，但仅仓库内可用，无全局安装 |
| `engines.node` | `>=18` | guide 明示 Node >= 18 |
| dependencies | `esbuild` / `esbuild-wasm` / `serialport` | `npm ci --prefix tools/lume` 安装 |

结论：guide 与模板一律使用 `git clone` + `node tools/lume/lume.js ...` 直跑路径，并显式警告不要用不存在的 `npm i -g lume`。`docs/phase2-roadmap.md` 北极星标准 1 里的 `npm i -g lume` 是**战略目标措辞**，不是当前可执行的安装命令——本刀不修改 roadmap，只如实文档化。

---

## 3. 写进 guide 的每条命令都先实跑（实证表）

| # | 命令 / 配置 | 实测结果 | 原始输出 |
|---|---|---|---|
| 1 | `npm ci --prefix tools/lume` | exit 0，`added 30 packages`，0 vulnerabilities；仅生成 gitignored `node_modules/` | 会话输出 |
| 2 | `node tools/lume/lume.js --version` / `--help` | exit 0；usage 含 `check [--json] [--no-emu] [--visual] [--timeout]`、`context [--json] [--skip-check] [--strict]`、`mcp` | `artifacts/r263/lume_help.stdout` |
| 3 | `claude mcp add --help` | 确认语法 `claude mcp add [options] <name> <commandOrUrl> [args...]`，`-s/--scope` 默认 `local`，stdio 用 `--` 分隔 | 会话输出 |
| 4 | MCP 握手：initialize + tools/list + tools/call `lume_help` | exit 0；stdout 恰好 3 行 JSON-RPC，stderr 0 行；六工具全量 schema，`serverInfo` 为 `lume@0.1.0` | `artifacts/r263/mcp_handshake.{stdout,stderr,exit}` |
| 5 | `node tools/lume/lume.js context --json --skip-check` | exit 0；compact 单行 4829 B，含 version/repo/head/branch/manifest/examples/harnesses/api/env | `artifacts/r263/context_json.stdout` |
| 6 | `node tools/lume/lume.js check examples/counter --no-emu` | exit 0，`RESULT: PASS (4 steps, 0 failed; exit 0)`，bundle 2249 B | `artifacts/r263/check_counter.stdout` |
| 7 | `node tools/lume/lume.js check examples/counter --no-emu --json` | exit 0，`{"ok":true,...,"steps":[...]}` | `artifacts/r263/check_counter_json.stdout` |
| 8 | `node tools/lume/lume.js create /tmp/r263-smoke-app` | exit 0；生成 `app.js`/`package.json`/`tsconfig.json`/`.gitignore` | `artifacts/r263/create_smoke.stdout` |
| 9 | T1 骨架 `check /tmp/r263-smoke-app --no-emu` | exit 0，PASS | `artifacts/r263/prompt_t1_check.stdout` |
| 10 | `cp -R examples/counter /tmp/r263-t2-app` + Reset 补丁 + `check ... --no-emu` | exit 0，PASS | `artifacts/r263/prompt_t2_check.stdout` |
| 11 | `node tools/lume/lume.js check examples/counter --visual` | exit 1，如实报 `Playwright unavailable; set PLAYWRIGHT_MODULE ...`（本机未装 Playwright）；guide 未宣称 PASS | `artifacts/r263/check_visual_probe.stdout` |
| 12 | `node tools/lume/lume.js examples counter --json` | exit 0；路径与示例名真实 | `artifacts/r263/examples_counter_json.stdout` |
| 13 | `node tools/lume/lume.js` 的 `dev` / `deploy` | 需要已烧录固件的板子，本轮**未跑**（不伪造真机证据）；guide 明确标注为需板回路 | — |

MCP 配置片段与 `tools/lume/mcp.js` 实际协议一致性：传输为 ndjson JSON-RPC 2.0、协议版本集合 `2024-11-05/2025-03-26/2025-06-18`、`capabilities.tools = {}`、`serverInfo = {name:"lume",version:"0.1.0"}`、六工具入参 schema 与 `TOOLS` 数组逐字段一致（见下方原始响应）；Claude Code 与 Cursor 只是把 `node <abs>/tools/lume/lume.js mcp` 作为 stdio 子进程拉起，不引入额外协议层。

---

## 4. 验证汇总（原始输出全在 `artifacts/r263/`）

| 检查项 | 命令 | 结果 | 原始日志 |
|---|---|---|---|
| MCP 握手 | 三行 JSON-RPC 灌入 `node tools/lume/lume.js mcp` | **PASS**（3 行 stdout / 0 行 stderr / exit 0） | `artifacts/r263/mcp_handshake.stdout` |
| 仓库快照 | `node tools/lume/lume.js context --json --skip-check` | **PASS**（exit 0，单行 4829 B） | `artifacts/r263/context_json.stdout` |
| counter 快校验 | `node tools/lume/lume.js check examples/counter --no-emu` | **PASS**（exit 0） | `artifacts/r263/check_counter.stdout` |
| 文档链接 + 代码块 ASCII | Python 扫描两份新文档 | **PASS**（29 本地链接 missing=0；11 个代码块非 ASCII 块 0） | `artifacts/r263/link_and_ascii_audit.log` |
| 官网静态一致性 | `python3 scripts/check_website.py` | **PASS**（7 pages，176 API entries，0 errors） | `artifacts/r263/check_website.log` |
| CLI 单测 | `npm test --prefix tools/lume` | **PASS**（`# tests 90 / # pass 89 / # fail 0 / # skipped 1`，mcp.test.js / context.test.js 在内） | `artifacts/r263/npm_test.log` |
| 固件/运行时零改动 | `git diff origin/main --stat -- firmware/ runtime/` | **PASS**（0 字节） | `artifacts/r263/git_diff_firmware_runtime.log` |

### 4.1 MCP 握手 stdout 原始响应

```json
{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{}},"serverInfo":{"name":"lume","version":"0.1.0"}}}
{"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"lume_check","description":"Verify a Lume app: bundle it, (optionally) boot it under the esp32s3 emulator, run layout assertions and print a machine-readable result. exitCode 0 = all pass. Fast path: noEmu=true.","inputSchema":{"type":"object","properties":{"appDir":{"type":"string","description":"App directory, relative to the repo root (e.g. \"examples/counter\")"},"noEmu":{"type":"boolean","description":"Skip the emulator step (fast bundle-only check). Default true"},"timeout":{"type":"number","description":"Emulator step limit in seconds (default 120)"}},"required":["appDir"]}},{"name":"lume_bundle","description":"Bundle a Lume app with esbuild exactly like `lume check` step 1 and report the byte size. Use it to sanity-check syntax and size before deploying. Nothing is written to the repo.","inputSchema":{"type":"object","properties":{"appDir":{"type":"string","description":"App directory, relative to the repo root"}},"required":["appDir"]}},{"name":"lume_manifest","description":"List every app registered in the playground manifest and the on-device firmware app list. Read-only, no board needed.","inputSchema":{"type":"object","properties":{}}},{"name":"lume_context","description":"One-shot machine-readable repo snapshot (r199): version, head, branch, manifest, examples, unregistered apps, harnesses, API catalog, env. Use this FIRST to orient before touching the repo.","inputSchema":{"type":"object","properties":{"skipCheck":{"type":"boolean","description":"Skip the sentinel app check (fast). Default true"}}}},{"name":"lume_help","description":"Full `lume` CLI usage text. Zero-exploration reference for agent authors.","inputSchema":{"type":"object","properties":{}}},{"name":"lume_deploy","description":"Install and launch a Lume app on a board over USB serial (--port) or WiFi OTA (--host + --token). WITHOUT a board it returns an isError result explaining how to connect one; it never hangs.","inputSchema":{"type":"object","properties":{"appDir":{"type":"string","description":"App directory, relative to the repo root"},"port":{"type":"string","description":"USB serial device path (e.g. /dev/ttyACM0)"},"host":{"type":"string","description":"Board IP for WiFi OTA push"},"token":{"type":"string","description":"32-hex OTA token (required with host)"},"otaPort":{"type":"number","description":"OTA TCP port (default 8765)"},"id":{"type":"string","description":"Explicit app id (default derived from the directory name)"},"ephemeral":{"type":"boolean","description":"Push without installing (hot-reload slot)"}},"required":["appDir"]}}]}}
{"jsonrpc":"2.0","id":3,"result":{"content":[{"type":"text","text":"lume 0.1.0\nUsage:\n  lume create <name>\n  lume dev <dir> [--port <path>] [--id <app-id>] [--ephemeral] [--source]\n  lume deploy <dir> [--port <path>] [--id <app-id>] [--ephemeral] [--source]\n  lume deploy <dir> --host <ip> --token <t> [--ota-port <n>] [--id <app-id>] [--source]\n  lume apps list|launch <id>|remove <id>|home [--port <path>]\n  lume fput <local> <sd:/path|fs:/path> [--port <path>]\n  lume fls <sd:/dir|fs:/dir> [--port <path>]\n  lume fdel <sd:/path|fs:/path> [--port <path>]\n  lume repl [--port <path>] [--eval \"expr\"] [--host <ip> --token <t>]\n  lume screenshot [file.bmp] [--port <path>] | --ota <ip> --token <t>\n  lume screenshot --scan <N> <app-dir> [--json]\n  lume screenshot --scan <N> (--port <path> | --host <ip> --token <t>) [app-dir|spec] [--json]\n  lume check <app-dir> [--json] [--no-emu] [--visual] [--timeout <s>]\n  lume context [--json] [--skip-check] [--strict]\n  lume examples [name] [--json]\n  lume mcp   (MCP stdio server for MCP clients; see docs/r206-report.md)\n  lume token <32hex> [--port <path>]\n  lume --help | --version\n\nNode >=18. dev: p=pause, r=resume, b=back, Ctrl+C=exit.\n  check bundles the app, boots it under the esp32s3 emulator, verifies eval,\n  runs layout assertions (R1-R7) and prints a perf summary in one shot.\n  --json emits machine-readable output; exit 0 = all pass, 1 = any fail.\n  --visual captures browser frames at 1/3/6s and checks pixels/draws; it\n  skips the firmware emulator and needs Playwright.\n  --no-emu skips the emulator (fast bundle-only check); --timeout sets the\n  emulator step limit in seconds (default 120).\n  context prints a machine-readable repo snapshot (version, repo, head,\n  branch, manifest, examples, unregistered, harnesses, api, check, env).\n  --json emits one compact line; --skip-check skips the sentinel check;\n  --strict exits 1 when any snapshot block failed.\n  deploy/dev install the app on the device (LittleFS) and start it; the device\n  keeps exactly one app running. --ephemeral pushes without installing.\n  --host pushes over WiFi TCP (default port 8765); the board\n  must be connected to WiFi and its token is printed in the serial log.\n  --ota is a legacy alias for --host.\n  deploy/dev compile with vendored qjsc by default; the first run builds\n  qjsc locally. --source sends JS for older firmware.\n  screenshot captures the running app's frame over the same channel and\n  writes a 24-bit BMP (default: screenshot.bmp in the current directory).\n  screenshot --scan N boots the app under esp32sim at N successive instants\n  (no board needed) and checks every frame for the expected layer set and\n  out-of-bounds changed pixels; exit 0 = all frames pass, 1 = any fail.\n  repl evaluates one JS expression per line on the device's CURRENT app ctx\n  (so app globals/signals are visible). --eval sends one expression and exits;\n  without it, type expressions interactively (Ctrl+C or \"exit\" to quit).\n  Output is bounded to 2048 bytes per result; longer replies are truncated.\n"}]}}
```

### 4.2 `context --json --skip-check` stdout 原始响应（compact 单行，即全部 1 行）

```json
{"version":"0.1.0","repo":"/tmp/lume-r263-wt","head":"fb2496c","branch":"r263-n3-agent-pack","manifest":["counter","clock","clock_round","dashboard_round","games_snake","games_2048","games_breakout","games_tetris","mario","game_of_life","pet","calculator","weather","music_player","dashboard","gravity_ball","typewriter","heart_curve","speedometer","power_demo","luna","watchface","async_demo","piano","compass","invaders","frogger","abc123","sokoban","lcd_dual","memory","minesweeper","golf","scroller","raycast","fishtank","particles","voice_assistant","spectrum_music","plasma","skyfire","skycombat","aurora_clock","flapdot","wordring","image_gallery","files","adc_meter","crypto_check","archive_view","img_view","vec_demo","settings","hr_monitor","keyboard_demo","wordle","controls_demo","timer_kit","control_center","launcher_grid","minigolf","ipod_music","color_demo","ble_uart","spectrum","svg_icon","gestures","storybook","mochi","shell_demo","sparkline_demo","app_manager","imu_poll","fitness","simon","device_monitor","ai_chat","web_config","ws_echo"],"examples":["abc123","adc_meter","ai_chat","app_manager","archive_view","async_demo","aurora_clock","ble_uart","calculator","clock","clock_round","color_demo","compass","control_center","controls_demo","counter","crypto_check","dashboard","dashboard_round","device_monitor","files","fishtank","fitness","flapdot","frogger","game_of_life","games","games_2048","games_breakout","games_snake","games_tetris","gestures","golf","gravity_ball","heart_curve","hr_monitor","image_gallery","img_view","imu_poll","invaders","ipod_music","keyboard_demo","launcher","launcher_grid","lcd_dual","luna","mario","memory","minesweeper","minigolf","mochi","music_player","net_check","nettest_open","particles","pet","piano","plasma","power_demo","raycast","scroller","settings","shell_demo","simon","skycombat","skyfire","sokoban","sparkline_demo","spectrum","spectrum_music","speedometer","storybook","svg_icon","timer_kit","typewriter","typewriter_min","vec_demo","voice_assistant","watchface","weather","web_config","wordle","wordring","ws_echo"],"unregistered":["games","launcher","net_check","nettest_open","typewriter_min"],"harnesses":["abc123.js","adc_meter.js","ai.js","ai_chat.js","alloc_inject.js","animation_mapping.js","apps.js","archive_view.js","async_jobs.js","aurora_clock.js","ble.js","board_abi.js","board_id.js","canvas_mapping.js","canvas_prims.js","clickwheel.js","clock_round.js","color_demo.js","colorpicker.js","compass.js","compress.js","confirm_sweep.js","control_center.js","controls_demo.js","create_failure.js","crypto.js","crypto_check.js","dashboard_round.js","decode.js","design_token_audit.js","device_monitor.js","dsp.js","examples_gallery.js","fft.js","files_dialog.js","fishtank.js","fitness.js","flapdot.js","frogger.js","game_of_life.js","games.js","gateway.js","gateway_e2e_auth.js","gateway_handshake_auth.js","gateway_upstream.js","gesture_queue.js","gestures.js","golf.js","gravity_ball.js","hr_monitor.js","image_mapping.js","img_view.js","imgscale.js","invaders.js","ipod_music.js","keyboard_demo.js","keyboard_states.js","launcher_grid.js","lcd_dual.js","lifecycle.js","list_virtualization.js","lume_context.js","luna.js","memory.js","minesweeper.js","minigolf.js","music_player.js","ota_auth.js","ota_consumers.js","particles.js","pet.js","piano.js","plasma.js","playground_manifest.js","power.js","r248_dashboard_geometry.js","r259_paus_window.js","raycast_game.js","reboot_consumers.js","reload_staging.js","repl_protocol.js","round_corner_audit.js","safearea.js","scroller.js","sd_files.js","sd_gallery.js","sdcard.js","settings_dialog.js","shell_checkbox.js","shell_components.js","shell_demo.js","shell_keyboard.js","shell_segmented.js","shell_slider.js","shell_sparkline.js","shell_stepper.js","shot_tx.js","simon.js","skycombat.js","skyfire.js","sntp.js","sntp_consumers.js","sntp_consumers2.js","sokoban.js","spectrum.js","spectrum_music.js","statusbar_round.js","storybook.js","style_mapping.js","svg_cache.js","tetris_dirty.js","text_color_attr.js","text_payload.js","theme_mapping.js","timer_kit.js","usb_reliability.js","va_ws.js","vec_demo.js","voice_assistant.js","watchface.js","weather.js","weather_sntp.js","web_config.js","webserver.js","wordle.js","wordring.js","ws.js","ws_echo.js"],"api":["lume.ui","lume.ui.shell","lume.image","lume.anim","lume.theme","lume.system","lume.power","lume.app","lume.gpio","lume.adc","lume.pmic","lume.imu","lume.storage.kv","lume.storage.Fs","lume.storage.Sd","lume.apps","lume.net","lume.ota","lume.ai","lume.ble","lume.audio","lume.gesture","lume.math","lume.fft","lume.dsp","lume.imgscale","lume.crypto","lume.compress","lume.raycast","lume"],"check":{"run":false,"skipReason":"user requested"},"env":{"node":"v22.23.1","platform":"linux","qjsc":false,"esp32sim":false},"errors":{}}
```

### 4.3 `check examples/counter --no-emu` 原始输出

```text
lume check examples/counter

[PASS] bundle   2249 bytes (20 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

---

## 5. 真机验收边界

本轮全部验证在 Linux 宿主侧完成（Node / esbuild / MCP stdio / `check --no-emu` / `check_website.py` / `npm test`）。`check --visual` 因本机无 Playwright 如实 FAIL，已在 guide 与本报告标注为前置条件，未把该失败包装成通过。文档中涉及的板级显示、CO5300 对比度、触摸手感、USB/WiFi 推包延迟、射频与功耗均保持 **deferred to board bring-up**；`lume dev` / `lume deploy` 未在无板环境执行，未宣称真机验收。
