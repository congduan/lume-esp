# 用 AI Agent 写 Lume App：官方指南

> 2026 年前端开发者的真实入口是 AI agent。Lume 相对传统 SDK 的不对称优势在于：agent 可以直接拿到机器可读的仓库快照（`lume context`）、MCP 工具（`lume mcp`）和单命令验证闭环（`lume check`），把「写代码 → 验证 → 修正」压缩成一条可自动执行的回路。

本文基于仓库真实实现编写。所有命令、配置片段、路径与 API 都在 `/tmp/lume-r263-wt` 实跑核验过，原始输出见 [`docs/r263-report.md`](r263-report.md) 与 `artifacts/r263/`。可整段复制的 prompt 模板见 [`docs/agent-prompts.md`](agent-prompts.md)。

> **验证边界**：本指南的命令证据全部来自 Linux 宿主（Node、esbuild、MCP stdio、`check --no-emu`）。真机显示/触摸/推包延迟/射频/功耗仍是 **deferred to board bring-up**，未宣称真机验收；详见 [`docs/KNOWN-SIMPLIFICATIONS.md`](KNOWN-SIMPLIFICATIONS.md)。

---

## 一、5 分钟 agent 接入

### 1.1 安装现状（如实说明，先避免踩坑）

[`tools/lume/package.json`](../tools/lume/package.json) 当前是：

| 字段 | 实际值 |
|---|---|
| `name` | `@lume/cli` |
| `version` | `0.1.0` |
| `private` | `true` |
| `bin` | `{ "lume": "./lume.js" }` |
| `engines.node` | `>=18` |

**它尚未发布到 npm。** 所以不要写 `npm i -g lume` 或 `npm i -g @lume/cli` —— 这两个包都不存在，本机也不会有全局 `lume` 命令。正确做法是 clone 仓库后用 Node 直接跑 CLI：

```bash
git clone https://github.com/congduan/lume-esp.git
cd lume-esp
npm ci --prefix tools/lume
node tools/lume/lume.js --version
```

本文下文一律写 `node tools/lume/lume.js`（假设 cwd = 仓库根）。给 agent 用绝对路径时，把这段前缀替换成 `<repo>/tools/lume/lume.js`；**MCP 客户端的工作目录未必在仓库根，所以 MCP 配置里必须用绝对路径**。

### 1.2 MCP server 的真实协议

[`tools/lume/mcp.js`](../tools/lume/mcp.js) 是零新增依赖的自实现 MCP stdio server：协议走 **换行分隔的 JSON-RPC 2.0（ndjson）**，协议消息只写 stdout，诊断只写 stderr。已知协议版本 `2024-11-05` / `2025-03-26` / `2025-06-18`，`serverInfo = { name: "lume", version: "0.1.0" }`。详细契约见 [`docs/r206-report.md`](r206-report.md)。

| 工具 | 入参 | 是否需要板子 |
|---|---|---|
| `lume_context` | `{ skipCheck?: boolean }`（默认 `true`） | 否 |
| `lume_help` | `{}` | 否 |
| `lume_check` | `{ appDir, noEmu?: boolean（默认 true）, timeout?: number }` | 否（emu 需本地二进制） |
| `lume_bundle` | `{ appDir }` | 否 |
| `lume_manifest` | `{}` | 否 |
| `lume_deploy` | `{ appDir, port? 或 host? + token?, ... }` | 是；无板返回 `isError` + 指引，不挂起 |

agent 的正确起手式是**先 `lume_context` 定位仓库，再 `lume_check` 收口**；`noEmu` 默认 `true`，需要 emulator/layout 时显式传 `false`。

### 1.3 入口 A：Claude Code

`claude mcp add` 已实跑核对过 CLI 语法（`claude mcp add [options] <name> <commandOrUrl> [args...]`，`-s/--scope` 默认 `local`）：

```bash
claude mcp add -s project lume -- node /absolute/path/to/lume/tools/lume/lume.js mcp
claude mcp list
```

然后重启会话，对 agent 说：“Use the lume MCP server. Call `lume_context` first, then follow `docs/agent-prompts.md` T1.” 原始终握手输出（initialize + tools/list + tools/call `lume_help`）见 [`artifacts/r263/mcp_handshake.stdout`](../artifacts/r263/mcp_handshake.stdout)。

### 1.4 入口 B：Cursor

在项目根建 `.cursor/mcp.json`（或全局 `~/.cursor/mcp.json`）：

```json
{
  "mcpServers": {
    "lume": {
      "command": "node",
      "args": ["/absolute/path/to/lume/tools/lume/lume.js", "mcp"]
    }
  }
}
```

这与 `lume mcp` 的 stdio 协议完全一致：Cursor 拉起 `node ... mcp`，按行写 JSON-RPC 到 stdin，从 stdout 读响应。不需要环境变量，不需要 `npm i`。

### 1.5 入口 C：无 MCP 的裸 agent（Claude / Codex / 任意 chat agent）

把机器可读快照直接投喂给 agent：

```bash
node tools/lume/lume.js context --json --skip-check
```

快照含 `version` / `repo` / `head` / `branch` / `manifest` / `examples` / `unregistered` / `harnesses` / `api` / `env`（实跑输出见 [`artifacts/r263/context_json.stdout`](../artifacts/r263/context_json.stdout)）。把输出贴进 prompt，再附上 [`docs/agent-prompts.md`](agent-prompts.md) 的模板即可。

如果想手工验证 MCP 协议本身，也可以不用客户端，直接灌 ndjson：

```text
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}
{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lume_help","arguments":{}}}
```

把上面三行喂给 `node tools/lume/lume.js mcp` 的 stdin，stdout 会回三行 JSON-RPC 响应（stdin EOF 后 server 干净退出，exit 0）。

---

## 二、验证回路（agent 的核心工作流）

**铁律：每一级只看 exit code 和 `--json`，不看“看起来没问题”。** `lume check` 的契约是 `0 = 全部通过`、`1 = 任一步失败`；`--json` 输出可直接解析（`{"ok":true,"app":"...","steps":[...],"screenshot":null}`）。`--no-emu` 跳过的步骤在 JSON 里是 `skipped`，**不能算作 PASS**。

四级阶梯，逐级放行：

```bash
# 1) fast loop: seconds-level bundle check, no board, no emulator
node tools/lume/lume.js check my-app --no-emu --json

# 2) full loop: esp32s3 emulator + eval + layout R1-R7 + perf summary
node tools/lume/lume.js check my-app --json --timeout 180

# 3) visual loop: browser frames at 1/3/6s + pixel/draw assertions, needs Playwright
PLAYWRIGHT_MODULE=/path/to/playwright node tools/lume/lume.js check my-app --visual --json

# 4) board loop: needs a board flashed with Lume firmware
node tools/lume/lume.js dev my-app --port /dev/ttyACM0
node tools/lume/lume.js deploy my-app
```

| 级别 | 判据 | 前置条件 | 产出位置 |
|---|---|---|---|
| 1 `--no-emu` | exit 0 且 `ok:true`；`steps[].ok` | Node >= 18 + `npm ci --prefix tools/lume` | 只输出 JSON，不落仓库产物 |
| 2 默认 `check` | exit 0；eval/layout/perf 非 `skipped` | `tools/emu/README.md` 的固件镜像与 `esp32sim` | `artifacts/check/<app>/`（**不是** `artifacts/emu/`） |
| 3 `--visual` | exit 0；`visual.frames` 与 `visual.file` | Playwright，必要时设 `PLAYWRIGHT_MODULE` | `artifacts/check/<app>/visual/` |
| 4 `dev` / `deploy` | 设备回 `RELOAD OK <length>`；`RELOAD ERR <reason>` 即失败 | 已烧录固件的板子；单活 app | 设备运行时 |

补充口径：

- `lume_bundle` MCP 工具可在不落产物的情况下查 bundle 字节数；**256 KiB 上限在开串口前就拦截**。
- `lume check --visual` **跳过固件 emulator**，走浏览器模拟器；本轮实跑在没有 Playwright 的环境下如实 `FAIL` 并提示 `Playwright unavailable; set PLAYWRIGHT_MODULE ...`（原始输出见 `artifacts/r263/check_visual_probe.stdout`）。这是环境前置条件，不是 app 的 bug。
- MCP 的 `lume_check` 默认 `noEmu:true`；要让 agent 跑完 emulator/layout，传 `{"appDir":"...","noEmu":false}`。
- `lume dev` 的交互键：`p` 暂停、`r` 恢复、`b` 返回、`Ctrl+C` 退出。设备同时只跑一个 app——这是单活应用模型，不是浏览器多标签。

---

## 三、官方 prompt 模板

三条模板放在 [`docs/agent-prompts.md`](agent-prompts.md)，每条都可整段复制给 Cursor / Claude Code / Codex / 裸 agent：

| 模板 | 场景 | 收口判据 |
|---|---|---|
| **T1** | 从零建 app：`create` → 逐条需求 → `check` | `check --no-emu --json` 与 `check --json` 均 exit 0 |
| **T2** | 给现有示例加功能（以 `examples/counter` / `examples/timer_kit` 为底） | 在副本上改动，两条 `check` 均 exit 0 |
| **T3** | 失败自修：`check` FAIL / `RELOAD ERR` 时的排障循环 | 按证据定位，3 次仍失败则如实报告 |

模板内每条命令、路径、API 都已实跑；T1 的起始 `app.js` 与 T2 的 Reset 按钮补丁分别通过了 `check --no-emu`（原始输出见 `artifacts/r263/prompt_t1_check.stdout`、`artifacts/r263/prompt_t2_check.stdout`）。

---

## 四、能力边界（不重复展开）

agent 最容易把 Web 直觉带进 Lume。以下边界在 [`docs/for-react-devs.md`](for-react-devs.md) 第三节“差异与陷阱清单”逐条展开，完整契约见 [`docs/hardware-api.md`](hardware-api.md)，这里只列约束：

- **无 DOM / CSS 文件**：节点是整数 ID；样式全写在内联 `style` 对象里；主题色走 `lume.theme.set()`。
- **整数 px**：宽高、`x`/`y`、`padding`、`gap`、`borderRadius` 要求非负整数；字号对齐到固件内置字号；`Text` 上限 256 UTF-8 字节。
- **同步硬件 API + 负错误码**：`lume.net.httpGet`、`lume.audio.play` 等同步阻塞单线程引擎；成功返回 `0`/值，失败返回负整数（如 `-1`/`-2`/`-3`），不是 Promise reject。
- **256 KiB bundle 上限**：超出在开串口前被 CLI 拦截；`Canvas` 共享 PSRAM 池另有预算。
- **单活 app**：`lume.apps.launch(id)` / `home()` 会 teardown 当前运行时；没有 `react-router` 式多页路由栈。
- **模块语法**：设备直接 `JS_Eval` 全局脚本，不支持原生 ESM `export`；CLI 用 esbuild 打包成 `iife + es2020`，因此 `import '../../runtime/shell.js'` 可用。

---

## 五、参考与诚实口径

- 心智模型与逐条对照：[`docs/for-react-devs.md`](for-react-devs.md)
- 硬件 API 契约：[`docs/hardware-api.md`](hardware-api.md)；类型事实源：[`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts)
- 构建 / 一键校验 / 帧协议交叉表：[`docs/build.md`](build.md)
- MCP 六工具契约：[`docs/r206-report.md`](r206-report.md)；仓库快照：[`docs/r199-report.md`](r199-report.md)
- 最小示例：[`examples/counter/app.js`](../examples/counter/app.js)、[`examples/timer_kit/app.js`](../examples/timer_kit/app.js)
- 北极星与战役 N：[`docs/phase2-roadmap.md`](phase2-roadmap.md)
- 本轮全部原始证据：[`docs/r263-report.md`](r263-report.md) 与 `artifacts/r263/`

本指南只证明「agent 能按这条回路在宿主侧写出并验证 app」。**没有板子就没有真机验收**；把 `--no-emu` 的 SKIP 当成 PASS、把仿真截图当成 CO5300 实拍，都是不诚实的。
