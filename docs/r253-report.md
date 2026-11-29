# r253 报告：语音网关 direct ASR/LLM/TTS 上游落地（host 侧，零固件改动）

基线 HEAD `b94d5f97adae719c578b5b382c20368bd1832861`（merge r252，origin/main 最新），
worktree `/tmp/lume-r253-wt`，分支 `r253-gateway-direct-upstream`。按 feat / test / docs
拆分留档，**未 push**。本刀把 `tools/gateway/upstream.js` 的 `direct` 桩换成真实现，
xiaozhi 桩保留不动；不动 `firmware/`，因此无 `idf.py build` / `idf.py size` 输出。

## 1. 读码实证结论（先证后写，差异登记）

| 简报假设 | 实证结果 | 处置 |
|---|---|---|
| 配置注入方式 | `cli.js:54-75` 是扁平 `OPENAI_*` env → `upstreamOpts` → `createUpstream(name, opts)`；`server.js:224-231` 只负责工厂与 `start()` | 同型扩展 `DIRECT_ASR_URL` / `DIRECT_LLM_URL` / `DIRECT_TTS_URL` 等扁平 env，不发明嵌套 schema |
| TTS 下行帧格式 | `server.js:162-179` 的 `sendAudio(fmt, pcm)` 要求 4 字节对齐 ≤4608 B 裸 PCM，帧头 8 B（v/type/fmt/rate/ch/bits/seq）；openai 适配器把 24k mono 重采样成 16k stereo | 按简报「返回音频字节直接下行」，direct TTS 响应体**直接视为 16 kHz stereo s16le**，按 3840 B 切帧直发，**不做重采样**；登记为适配性假设 |
| `stop()` 语义 | `upstream-openai.js:25-40,218-251` 三段收口 + 静默定时器兜底；`server.js:104-117,304-308` 在 close / fatal / `end` 三路径调 `stop()` | 逐字同构搬移：end 启动管线，close/fatal 不启动，管线已启动时 abort SSE + TTS + ASR WS、丢弃未开始句子、保留已发音频 |
| 流式 ASR 门数 | openai 是 3 道门（`OPENAI_STREAM_ASR` + URL + caps）；简报对 direct 只写「配了 `asr.streamUrl` 且 caps opt-in」 | **以简报为准采用 2 道门**（URL + caps），无独立配置开关；已在报告与 §8.1.11 登记为差异 |
| `npm test --prefix tools/gateway` | `tools/gateway/package.json` 只有 `main`/`engines`，无 `scripts.test` | 标为「如有」→ N/A；原始输出见 `artifacts/r253/npm-gateway-test.log` |
| 全量回归首次结果 | 8 份 harness 因 `tools/lume/node_modules/esbuild` 缺失而 MODULE_NOT_FOUND（环境前置依赖未装，非本刀改动） | 按 `AGENTS.md` 执行 `npm ci --prefix tools/lume` 后重跑，0 FAIL；见第 4 节 |

## 2. 实现

- 新增 `tools/gateway/upstream-direct.js`（CommonJS，手工代码行非 ASCII 命中 0）：
  `DirectUpstream` 与 `OpenAICompatibleUpstream` 同构，复用 `upstream-openai.js` 导出的
  `pcm16StereoToWav` / `chunkPcm`、`sentence-splitter.js`、`asr-stream.js`；零新 npm 依赖。
  - ASR：上行帧累积 → `stop()` 整段转 44 B 头 mono 16 kHz WAV（L+R 下混）POST 到
    `asrUrl`（multipart `file`，可选 `model` / Bearer key）；若 `asrStreamUrl` 非空且
    设备 `hello.caps.streamTranscript === true`，则在 `sendAudio()` 到达即转发 WS，
    interim → `transcript-delta(final=false)`，commit 后单条 `transcript-delta(final=true)`
    再进 chat；握手失败 / 流中断 / 超时 → 一次性 REST 降级。
  - LLM：`llmUrl` 上 `stream:true` SSE，`choices[0].delta.content` 即时下发并喂切句器；
    `system` + 本会话 history（有则注入）+ user（转写 + 可选设备 text）。
  - TTS：`ttsUrl` 上 POST `{text, model?}`，响应字节按 3840 B 切帧 `sendAudio(FORMAT, frame)`；
    按句串行队列，首句音频早于 chat 收口，`state=speaking` 只在首帧前置位。
  - 错误纪律：每段 30 s `AbortController`；429/5xx/网络/超时单次重试（1 s 间隔）；
    401 等其它 4xx 不重试；失败回 `state=idle` + `error`，fatal 由网关关 1011；
    `stop()` 幂等、不调 `session.close()`、零音频不启动管线、静默兜底定时器 3000 ms。
- `tools/gateway/upstream.js:95-108` 删除 `DirectStackUpstream` 桩，`case 'direct'` 返回
  `DirectUpstream`；`XiaozhiUpstream` 桩原样保留。`tools/gateway/index.js` 导出新类。
- `tools/gateway/cli.js`：`--upstream direct` 分支注入三段 `DIRECT_*` env；三个 URL 必填，
  key 全可选（本地服务场景）；缺 URL 清晰报错并 `exit 2`。
- 测试：`tests/gateway_upstream.js` +14 case（本地假 HTTP 三端点 + 假转写 WS）；
  `tests/gateway.js` +1 case（真 gateway server + 同 device-sim 协议的 WS client +
  假 ASR WS / chat SSE / TTS REST 全链路）。
- 文档：`docs/voice-gateway-protocol.md` §8.1.11 登记适配假设与配置表；
  `docs/KNOWN-SIMPLIFICATIONS.md` 更正 r107 快照并新增 r253 节；`docs/roadmap.md` P2
  「按住说话语音伴侣」缺口收敛为 xiaozhi 单桩。

## 3. 新增/扩展测试逐条原始输出

`node tests/gateway_upstream.js`（退出 0，52 case = 38 基线 + 14 direct）：

```
PASS wiring: direct resolves to DirectUpstream; xiaozhi stub retained
PASS direct: one-shot WAV downmix + ASR/LLM/TTS independent endpoints
PASS direct: independent credentials per segment + optional model fields
PASS direct: OpenAI-compatible chat SSE body + device text
PASS direct: SSE deltas + sentence TTS + raw PCM downlink + clean close
PASS direct negative: ASR 401 -> no retry + non-fatal error
PASS direct retry: ASR 429 -> success on second attempt
PASS direct negative: chat 5xx -> 1 retry cap + fatal error
PASS direct negative: chat timeout -> 1 retry + idle + upstream_closed
PASS direct: zero-audio stop -> idle, no HTTP, idempotent
PASS direct stop: aborts active SSE read, keeps prior deltas, no error
PASS direct stop: aborts in-flight TTS + drops queue + keeps sent audio
PASS direct asr: interim/final deltas + single final before chat
PASS direct asr fallback: no caps -> one-shot REST
PASS direct asr: stream error -> REST fallback + one final
ALL GATEWAY UPSTREAM CASES PASSED (52 cases)
```
（完整原始输出：`artifacts/r253/gateway_upstream.log`）

`node tests/gateway.js`（退出 0，24 case = 23 基线 + 1 direct e2e）：

```
PASS r253: direct full chain transcript -> text deltas -> audio frames
ALL GATEWAY HARNESS CASES PASSED (24 cases)
```
（完整原始输出：`artifacts/r253/gateway.log`）

真 `cli.js --upstream direct` + `device-sim.js` + 本地假三端点 smoke（完整原始输出
`artifacts/r253/direct-cli-smoke.log`，关键逐帧行）：

```
[gw ] [gateway 05:29:51.282] hello sessionId=s1 device={"model":"lume","fw":"r117"} streamTranscript=true
[dev] [device  05:29:51.283] send.uplink frames=5 bytesEach=3840 totalBytes=19200
[dev] [device  05:29:51.295] recv.transcript-delta seq=0 chars=6 final=false all="SMOKE "
[dev] [device  05:29:51.296] recv.transcript-delta seq=1 chars=3 final=false all="SMOKE ASR"
[dev] [device  05:29:51.297] recv.transcript-delta seq=2 chars=9 final=true all="SMOKE ASR"
[dev] [device  05:29:51.350] recv.text-delta seq=0 chars=6 final=false
[device  05:29:51.350] recv.text-delta seq=1 chars=7 final=false
[dev] [device  05:29:51.353] recv.text-delta seq=2 chars=0 final=true
[dev] [device  05:29:51.359] recv.state state=speaking
[dev] [device  05:29:51.359] recv.audio seq=0 bytes=3848 version=1 type=1 format=1 rate=16000 channels=2 bits=16
[device  05:29:51.359] recv.audio seq=1 bytes=3848 version=1 type=1 format=1 rate=16000 channels=2 bits=16
[dev] [device  05:29:51.360] close ack=true uplink=5 deltas=3 audioFrames=2 text="SMOKE DIRECT." txDeltas=3 txText="SMOKE ASR" legacy=false auth=off
SMOKESUMMARY device_exit=0 asr_frames=5 rest_asr=0 chat=1 tts=1
SMOKE OK
```

语法 / ASCII / diff 卫生（原始输出 `artifacts/r253/final-verify-excerpts.log`）：

```
=== node --check modified/new JS ===
OK tools/gateway/upstream-direct.js
OK tools/gateway/upstream.js
OK tools/gateway/cli.js
OK tools/gateway/index.js
OK tests/gateway.js
OK tests/gateway_upstream.js
=== git diff --check ===
OK diff-check
=== ascii ===
=== grep -Pn non-ASCII on new file ===
grep_exit=1 (1 = no matches)
```

CLI 缺 URL 的负面守卫（原始命令输出）：

```
$ env -u DIRECT_ASR_URL -u DIRECT_LLM_URL -u DIRECT_TTS_URL node tools/gateway/cli.js --upstream direct
[gateway] --upstream direct requires DIRECT_ASR_URL env (no endpoint configured; refusing to start).
cli exit=2
```

## 4. 全量回归

首次跑 `for t in tests/*.js; do node "$t" || echo "FAIL $t"; done` 的 8 份 FAIL 全部是
`Cannot find module '../tools/lume/node_modules/esbuild'`（环境未装 CLI 依赖）：

```
SUMMARY scripts=121 fail_scripts=8 pass_lines=1734 fail_lines=8
FAIL-SCRIPT tests/color_demo.js
FAIL-SCRIPT tests/confirm_sweep.js
FAIL-SCRIPT tests/files_dialog.js
FAIL-SCRIPT tests/lume_context.js
FAIL-SCRIPT tests/luna.js
FAIL-SCRIPT tests/playground_manifest.js
FAIL-SCRIPT tests/settings_dialog.js
FAIL-SCRIPT tests/spectrum.js
```

按 `AGENTS.md` 装依赖后（`npm ci --prefix tools/lume` 原始输出）：

```
added 30 packages, and audited 31 packages in 2s

14 packages are looking for funding
  run `npm fund` for details

found 0 vulnerabilities
```

重跑同一命令的尾部统计（`artifacts/r253/regression.log`）：

```
SUMMARY scripts=121 fail_scripts=0 pass_lines=1849 fail_lines=0
```

`npm test --prefix tools/lume`（退出 0，`artifacts/r253/npm-lume-test.log` 尾部）：

```
1..87
# tests 87
# suites 0
# pass 86
# fail 0
# cancelled 0
# skipped 1
# todo 0
# duration_ms 5449.818141
```

`npm test --prefix tools/gateway` —— 该包无 `scripts.test`，简报「如有」判为 N/A
（`artifacts/r253/npm-gateway-test.log` 原始输出）：

```
=== npm test --prefix tools/gateway ===
npm error Missing script: "test"
npm error
npm error To see a list of scripts, run:
npm error   npm run
npm error A complete log of this run can be found in: /home/ubuntu/.npm/_logs/2026-11-29T21_29_24_549Z-debug-0.log
EXIT=1
```

`node tools/lume/lume.js check examples/counter --no-emu`（退出 0，证明宿主链路未被网关改动波及，
`artifacts/r253/lume-check-counter-noemu.log`）：

```
lume check examples/counter

[PASS] bundle   2249 bytes (18 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

## 5. 诚实口径

- 全部证据来自本地 `node:http` / 假转写 WS + host harness + 真 CLI/device-sim 进程；
  **无出网、无真实 API key、无真实服务商线协议验证、无真机**。
- 不动 `firmware/`，无 `idf.py build` / `idf.py size`；真机音频听感、链路时延、
  barge-in 手感、WiFi / 持久化 / bundle 推送均 deferred to board bring-up。
- xiaozhi WS+Opus 桩保留 `NOT_IMPLEMENTED`，P2 语音伴侣剩余真项收敛为该单桩。
- 未 push，未改 milestone checkbox，未跑 codex review（主控轮收口）。

## 6. artifacts

`artifacts/r253/`：`gateway_upstream.log`、`gateway.log`、`regression.log`、
`npm-lume-test.log`、`npm-gateway-test.log`、`lume-check-counter-noemu.log`、
`ascii-check.log`、`direct-cli-smoke.log`、`final-verify-excerpts.log`。
