# r272 — 战役 N 新人路径盲测

## 口径与结论

2026-12-02 08:02:14–08:04:44（Asia/Shanghai），按 README 十分钟教程走完环境、脚手架、宿主检查、模拟器、Playground 编辑器和一次改动。实测 **2 分 30 秒**，低于宿主段 30 分钟预算。现场没有已刷 Lume 固件的开发板；`dev`、真实显示和秒级推送均未执行。完整「真机跑起来」DoD 因此 **未达标/未验收**，不能把宿主通过写成真机 PASS。

盲测阶段只读取 `README.md`、`docs/for-react-devs.md`、`docs/agent-guide.md`、`lume --help` 和 `create` 生成的文件；未读取 `runtime/`、`tools/lume/` 实现或任何 `docs/r*-report.md`。执行 CLI、模拟器及 Playground 后才检查实现并修正文案。原始命令和输出见 [`artifacts/r272/`](../artifacts/r272/)；[`timeline.txt`](../artifacts/r272/timeline.txt) 留下操作时间戳。

## 时间线

| 阶段 | 时段 | 耗时 | 证据 |
|---|---|---:|---|
| 环境与脚手架 | 08:02:14–08:02:33 | 19 秒 | `node_modules` 已存在，跳过 `npm ci`；`create` 成功；`check --no-emu` PASS，402 bytes |
| 模拟器与在线编辑器 | 08:02:33–08:04:42 | 129 秒 | `app.js` 命令未启动；改用脚手架 `app.ts` 后模拟器 DOM 为 `Taps: 0`、`Doubled: 0`；Playground 原样 TS 粘贴报语法错误，移去两处类型标注后的截图显示同一 app |
| 改动后看到效果 | 08:04:42–08:04:44 | 2 秒 | `Taps:` 改为 `Clicks:`；保存后刷新模拟器页面，DOM 为 `Clicks: 0`。改完到看到效果 **2 步**：保存、刷新 |
| 合计 | 08:02:14–08:04:44 | **150 秒** | 宿主段预算 30 分钟，余 27 分 30 秒；真机段未计时 |

Playground 核对截图：[`playground-own-app-js.png`](../artifacts/r272/playground-own-app-js.png)；模拟器初始和改后截图：[`sim-initial.png`](../artifacts/r272/sim-initial.png)、[`sim-after-edit.png`](../artifacts/r272/sim-after-edit.png)。Playground 的页面正文抓取包含默认示例的静态文字，故该路径以截图中的设备画面为证。其现有编辑器断言另见 [`playground-verify.txt`](../artifacts/r272/playground-verify.txt)。

## 断点与修复

| 编号 | 位置与表现 | 缺失信息 / 试错耗时 | 最小修复 | 复验 |
|---|---|---|---|---|
| #1 | React 指南起步命令按 `app.js` 预览新项目，CLI 只打印 usage | 新脚手架入口是 `app.ts`；约 3 秒 | 指南改为 `my-app/app.ts`，说明预期画面；README Quick Start 的 `my-app/app.js` 同步纠正 | `sim.js blind-test-app/app.ts` 启动，浏览器 DOM 和截图显示 app |
| #2 | 将生成的 `app.ts` 原样贴进 Playground Editor，报 `Expected "=>" but found ":"`，仍显示默认示例 | Editor 只接受 JavaScript，教程未说明 TS 转换；约 35 秒（含 UI 定位） | README 教程、React 指南与新建项目 README 写明两处类型标注的转换和 Run 操作 | 转换后的同一 app 显示 `Taps: 0`、`Doubled: 0` 的截图；重新 `create` 检查模板文案 |

两处断点均在 2 分钟内自行定位，但实际命令失败，仍纳入断点台账；无超过 2 分钟的单点卡住。Playground 编辑器的 TypeScript 支持未改动，本轮只修文档/模板文案。

## 回归与边界

- `node tools/lume/lume.js check blind-test-app --no-emu`：`RESULT: PASS`；eval/layout 为 SKIP，不能视为固件验证。
- `NODE_PATH=/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules node tools/playground/verify.mjs`：全 PASS。
- `python3 scripts/check_website.py`、`python3 scripts/gen_api_docs.py --check`：PASS。
- `for t in tests/*.js; do node "$t" || echo "FAIL $t"; done`：`FAIL_COUNT=0`，完整原始输出见 `artifacts/r272/tests-all-js.txt`。
- `npm test --prefix tools/lume`：90/90 PASS，原始输出见 `artifacts/r272/cli-unit-tests.txt`。
- 真机 `dev`/`deploy`、显示与热更新时延：deferred to board bring-up。
