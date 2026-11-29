# r245 — `lume.dsp.iir` biquad 二阶节（RBJ 系数 + DF2T，firmware build + host，无真机验收）

基线 HEAD `0bf9107`（fire 时 `origin/main`，r244 已落地的 tip），worktree
`/tmp/lume-r245-wt`，分支 `r245-dsp-iir`。简报撰写时点基线 `2911d46` 已被 fire
时 tip 取代，按简报授权取 fire 时 origin/main 为基线，size 对照取「改前 baseline
vs 改后」。未 push。

## 1. 先实证，再动手

| 探针 | 实测结果 |
|---|---|
| worktree 起点 | `git status` 干净，`HEAD == origin/main == 0bf9107`，分支 `r245-dsp-iir` |
| 基线 `idf.py size` | Flash Code `2,046,484` / Flash Data `853,380` / DIRAM `247,159` / IRAM `16,384 Remain 0` / Total `3,041,119`，见 `artifacts/r245/baseline-size.log` |
| `lume_dsp.c` 现状 | 141 行，已有 `float_view_t` 零拷贝、`number_arg()` 用 `JS_IsNumber` 拒绝数值字符串、`dsp_rms/peak/goertzel` 三例；`lume_dsp_register()` 是唯一注册点。r245 全部追加在本文件内，CMake SRCS 与 `lume_engine.c` 已包含该文件，**零改动** |
| r244 报告 §8 | 明确 IIR 因「截止频率/阶数/系数暴露策略未收敛」单独立项；本刀按授权收敛这三项 |
| 全量测试基线 | 未装 CLI 依赖时 29 FAIL；`npm ci --prefix tools/lume` 后 23 FAIL；全部源于 `lume_dsp.c` 在 r244 落地后被 main 收录、而 23 份 app harness 的静态 allowlist 是在 r244 之前写死的（r244 当时该文件是 untracked，`git diff` 看不到）。这是**基线既有失败**，不是本刀引入；见 §7 |
| spectrum 消费方 | `examples/spectrum/app.js` 的 `specChunk()` 每次回调处理 1024 样本 chunk、取 `specN=512` 子视图做 FFT；`tests/spectrum.js` 11 checks 对 500 Hz 单音的峰频/VU/柱高有紧断言。stateless 20 Hz 高通在每个 chunk 边界重置，实测 residual DC 恒为 `0.000601`（stateful 版在第 3 个 chunk 收敛到 0），不接，见 §6 |

## 2. API 裁决（约束内拍板）

| API | 语义 | 返回与负值码 |
|---|---|---|
| `lume.dsp.iirCoef(type, cutoff, sampleRate, q?)` | RBJ cookbook 二阶节，double 中间精度计算后存 Float32。归一化五槽布局 `[b0,b1,b2,a1,a2]`（a0 隐含为 1，不存储）。`type` = `lowpass` / `highpass` / `bandpass` / `notch`，`q` 缺省 `1/sqrt(2)`（Butterworth） | `Float32Array(5)`；`-1` type 不是 string；`-3` type 名未知，或 cutoff/rate/q 非 number、非有限、`<=0`，或 `cutoff > rate/2` |
| `lume.dsp.iirFilter(coef, buf)` | Direct Form II Transposed **in-place**：`y=b0*x+z1; z1=b1*x-a1*y+z2; z2=b2*x-a2*y`，状态 **每次调用从零开始** | `0` 成功；`-1` 任一参数非 Float32Array；`-2` coef 长度 `!=5`（含显式 a0 的 6 槽布局）或 buf 长度 0；`-3` coef 含非有限值 |

**三处收敛**：
- **截止频率/阶数**：二阶单节，无阶数/级联参数；`cutoff` 是唯一频率参数，合法域 `(0, rate/2]`。`cutoff == rate/2` 合法（Nyquist 边界，lowpass 退化为恒等、highpass 全零），harness 有专门断言。
- **系数暴露**：直接返回 Float32Array(5) 而非不透明句柄；调用方可查看/缓存/自行改系数再喂给 `iirFilter`。a0 归一化由「只接受恰好 5 槽」保证——显式 a0 的 6 槽数组被 `-2` 拒绝；5 槽布局里没有可编码 a0≠1 的位置，因此不存在额外的数值 a0 可校验，报告如实记录。
- **状态**：`iirFilter` 不持有跨调用状态（有界第一刀），stateful 流式滤波登记 follow-up。

**两项微调与理由**：
- **peakingEQ 不做**：RBJ peakingEQ 需要第 5 个增益参数 `gainDb = 10^(dB/40)`，简报给定签名只有 `q?`。为不引入签名外的第六个参数与新的增益域校验，本刀只做四个仅依赖 Q 的类型，peakingEQ 登记 follow-up（符合「可行则补」——bandpass/notch 可行、peakingEQ 在给定签名下不可行）。
- **in-place 而非 out 参数**：① 与 r244 `realfft` 的 in-place 零拷贝先例一致；② 避免第二份 512/1024 样本缓冲区（ESP32-S3 RAM 敏感）；③ 不引入 `magnitude` 那种 overlap 校验与额外 `-2` 分支；④ DF2T 天然就地写回。调用方若要保留输入，JS 层 `new Float32Array(buf)` 即可。`.d.ts` 与函数注释均写明理由。

实现细节：`z1/z2` 累加器用 double，读出的 Float32 系数提升为 double 参与运算，写回时再舍入到 Float32；`coef` 视图在样本循环前释放，循环期间只持有 `buf` 的 backing store，与 r244 一样不回调 JS；无 `calloc`、无 `IRAM_ATTR`，全部落在 flash `.text/.rodata`。

## 3. 实现落点

- `firmware/components/lume-engine/lume_dsp.c`：追加 `iir_kind()` / `dsp_iir_coef()` / `dsp_iir_filter()` 共 116 行，并在 `lume_dsp_register()` 注册 `iirCoef`/`iirFilter`；新增 `#include <string.h>` 供 `strcmp`。
- `CMakeLists.txt` / `lume_engine.c`：**零改动**（`lume_dsp.c` 已在 SRCS 且 `lume_dsp_register()` 已在 register_bindings 中）。

## 4. `.d.ts` / 浏览器桩同步

- `runtime/types/lume.d.ts`：`lume.dsp` namespace 更新头部注释（IIR 已交付、stateful 为 follow-up），新增 `iirCoef` / `iirFilter` 声明，逐条写明负值码、参数域、in-place 理由、peakingEQ 登记。`gen_api_docs.py` 重新生成 `website/api.html`，条目 **165 → 167**（+2 全 ASCII）。
- `website/playground/runtime.js` 与 `tests/lib/prelude_runner.js`：各自 `dspStub()` 追加同款纯 JS 桩（RBJ double → Float32、DF2T、负值码）；跨 realm 类型判定沿用 r244 的 `Object.prototype.toString.call(value) === '[object Float32Array]'`。`prelude_runner` 桩经 `runApp` 对拍：`COEF 0.02995458245…` 与 gold 一致，`FILT 0 <step 样本>` 一致，错误码 `-1,-3,-2,-2,-3` 一致，见 `artifacts/r245/dsp-stub-parity.log`。

## 5. Host harness

`tests/dsp.js` 的 scratch 目录改到 `artifacts/r245`，继续编译**真固件源码**
`lume_dsp.c`；`tests/lib/dsp_cases.js` 追加 IIR 用例（+135 行）：

- **数值对拍**：两组 gold 都是离线用 double RBJ + double DF2T 递推算出、再 `Math.fround` 到 Float32 的字面量，与 C 实现独立：
  - 系数 gold：`lowpass/highpass` (1000 Hz @16 kHz，默认 Q)、`bandpass/notch` (1000 Hz，Q=2)、`lowpass` Nyquist 边界共 5 组；
  - 滤波 gold：默认 Q 的 1000 Hz lowpass 对 16 点阶跃与 16 点冲激的 DF2T 输出；
  - JS oracle sweep：4 类型 × 5 截止频率（含 8000 Hz Nyquist）× 3 个 Q（默认/0.5/2）共 60 组，覆盖参数空间。
- **容差口径**：`1e-7 + 1e-6*|expected|`。`1e-7` ≈ 1.0 附近约 1 个 Float32 ULP，覆盖 host 上 C libm 与 JS `Math.sin/cos` 末位差异；`1e-6` 相对项保证小系数（如 bandpass b0≈0.087）仍有约 1 ppm 余量。DF2T 输出用同一口径。
- **状态/视图/负值码**：第二次调用零状态重启逐点严格相等；coef 与 buf 均为 `subarray`，哨兵字节不变；`-1`（非字符串 type、非 Float32Array 的 coef/buf）、`-2`（coef 长 4/6、buf 空）、`-3`（未知 type、cutoff/rate/q 各自 `0/-1/NaN/Infinity/字符串/null`、`cutoff>rate/2`、coef 含 `NaN/Infinity`）逐个负向用例。
- **性能对照**：1024 点 `iirFilter` 2000 次均值 JS `0.2095 ms` vs native `0.0055 ms`（与 rms 行同标注 `host single sample; not ESP32-S3`）。

## 6. 消费方评估：不接 spectrum

`examples/spectrum` 的「FFT 前 20 Hz 高通 DC 阻断」是天然候选，但实证后**不接**，理由与证据：

1. 本刀 `iirFilter` 明确无状态，每次调用 `z1=z2=0`；`specChunk` 是 1024 样本/回调的流式路径，stateless 高通在每个 chunk 边界重新收敛，不是真正的 DC 阻断。离线对拍（20 Hz、默认 Q、16 kHz、512 点/块、输入 DC=0.1）测得每块输出均值恒为 `0.000601`，而 stateful 版依次为 `0.000601, -0.000668, 0.000072, -0.000006, 0`——stateless 版永远收敛不到零。
2. 即使强行接入，`tests/spectrum.js` 对 500 Hz 单音的峰频（`±31.25 Hz`）、VU（`0.5..0.62`）、柱高（`>0.8`）都是紧断言；chunk 开头的瞬态需要重定基准，改动面不再干净。
3. 按简报「只在改动面干净、harness 可同步断言时做，否则不接、不接不算缺口」，本刀不接，登记 follow-up：**stateful/biquad 流式滤波落地后再评估 spectrum DC 阻断**。

## 7. 验证证据（原始输出见 `artifacts/r245/`）

| 项 | 结果 |
|---|---|
| `idf.py build`（隔离 env，`env -u VIRTUAL_ENV` + py3.12） | exit 0，`build.log` |
| `idf.py size` | IRAM `16384 / Remain 0` 不变，见下表，`size.log` / `baseline-size.log` |
| `node tests/dsp.js` | exit 0，10 PASS + 2 PERF + `ALL IIR CASES PASSED` + `ALL DSP CASES PASSED`，`dsp.log` |
| `for t in tests/*.js` | **0 FAIL**（120 份，1637 条 `PASS ` 行），`regression.log` |
| `npm test --prefix tools/lume` | `# tests 87 / pass 86 / fail 0 / skipped 1`，`npm-test.log` |
| `node tools/playground/build.mjs` | exit 0，`PASS esbuild-wasm assets and 79 editable sources` / `PASS prelude 68299 bytes; 79 apps`，`build-playground.log` |
| `NODE_PATH=… node tools/playground/verify.mjs` | exit 0，**18 PASS / 0 FAIL**，含 `PASS all 79 examples load at native 466 without runtime errors`，`verify.log` |
| `python3 scripts/gen_api_docs.py --check` | `api.html is up to date with lume.d.ts (167 entries)`，`gen-api-docs.log` |
| `python3 scripts/check_website.py` | 79 cards；`API missing/invented/duplicates/signatures not found: none`，`check-website.log` |
| 手工改动新增行 `grep -P '[^\x00-\x7F]'` | **0 命中**（docs 中文散文不计入） |

全量测试的 29 → 23 → 1 → 0 FAIL 轨迹与处置：

- 29 FAIL：`tools/lume/node_modules/esbuild` 缺失，按仓库先例 `npm ci --prefix tools/lume`，6 项立即转绿；
- 23 FAIL：全部是 app harness 的「firmware/runtime 与历史 commit 只允许已知文件不同」静态守卫。根因是 r244 在 worktree 中新增 `lume_dsp.c` 时该文件尚未被 git 跟踪，`git diff` 看不到，因此 r244 当轮 0 FAIL；r244 合入 main 后文件被跟踪，23 份守卫同时失效。**这是基线既有失败**，本刀把 `firmware/components/lume-engine/lume_dsp.c` 加入这 23 份 harness 的 allowlist（`R166_ALLOWED` ×20、`R129_ALLOWLIST` ×1、`R128_FIRMWARE_FILES` ×2），每份仅 1 行；
- 1 FAIL：`tests/controls_demo.js` 还有第二份 `R173_FIRMWARE` 守卫，同样补 1 行；
- 最终 0 FAIL。所有 allowlist 只新增这一个已落地文件名，未删任何守卫、未放宽 mutation 证明。

### size 增量（隔离基线，fire 时 origin/main）

| 指标 | 基线 `0bf9107` | r245 | Δ |
|---|---|---|---|
| Flash Code | 2,046,484 | 2,048,968 | +2,484 |
| Flash Data | 853,380 | 853,444 | +64 |
| DIRAM | 247,159 | 247,159 | 0 |
| IRAM | 16,384 (Remain 0) | 16,384 (Remain 0) | 0 |
| Total | 3,041,119 | 3,043,667 | +2,548 |

全部增量在 flash `.text/.rodata`；IRAM 16384 Remain 0 硬线未突破。

## 8. 改动面清单

手工改动：`firmware/components/lume-engine/lume_dsp.c`、`runtime/types/lume.d.ts`、
`website/playground/runtime.js`、`website/api.html`（`gen_api_docs.py` 生成物）、
`tests/dsp.js`、`tests/lib/dsp_cases.js`、`tests/lib/prelude_runner.js`、
23 份 app harness 的静态 allowlist（见 §7）、`artifacts/r245/`、
`docs/r245-report.md`、`docs/KNOWN-SIMPLIFICATIONS.md`、`docs/roadmap.md`。

未动 vendored（quickjs-ng/lvgl、无 VENDOR.md 变更）、watchface、spectrum_music、
`tools/gateway/`、其他 examples；`examples/spectrum/` 零改动；CMakeLists.txt /
`lume_engine.c` 零改动；未改 `docs/roadmap.md` 里程碑 checkbox；未 push。
79 apps 计数不变，无新 app 注册。

## 9. 待验收 / follow-up

- **真机全部 deferred**：系数与 DF2T 只在 QuickJS host 对拍；16 kHz 音频路径、CPU 帧时、touch、sleep current、radio 等未验证。host ms 数与 host 数值对拍不是 ESP32-S3 实测，不构成硬件验收。
- **stateful 流式滤波**：本刀刻意零状态；跨 chunk 的 biquad/DC 阻断（含 `examples/spectrum` 的 20 Hz highpass 候选）待 stateful 形态落地后评估。
- **peakingEQ**：需要签名外的 `gainDb` 参数，本刀未做；与高阶/级联一并留作后续。
- **goertzel 仍无 app 消费方**：延续 r244 登记，不为接入而接入。
