# r244 — `lume.dsp` 原语（路线 #6 与 fft 合并评估）+ 消费方接入（host / firmware build，无真机验收）

基线 HEAD `f1f0aa6`（`origin/main`，2026-11-29，r243 tip），worktree `/tmp/lume-r244-wt`，
分支 `r244-dsp-primitive`。未 push。派发简报中语音助手 A–E 刀全部落地、评估条款到期，
本轮即做「与 `lume.fft` 合并考虑」的实证裁决。

## 1. 先实证，再动手

| 探针 | 实测结果 |
|---|---|
| worktree 起点 | `git status` 干净，`HEAD == origin/main == f1f0aa6`，分支 `r244-dsp-primitive` |
| 基线 `idf.py size`（**不是**简报中 r92 时代的数字） | Flash Code `2,045,024` / Flash Data `853,348` / DIRAM `247,159` / IRAM `16,384 Remain 0` / Total `3,039,627`。见 `artifacts/r244/baseline-size.log` |
| `tests/spectrum.js` 现状 | 10 checks，其中 5 个直接 `require('../examples/spectrum/fft.js')`，测的是纯 JS FFT；harness 未注入 `lume.fft` 调用参数断言 |
| `examples/spectrum/fft.js` 引用面 | `git grep fft.js` 仅命中 `tests/spectrum.js`（本轮改）与 `docs/archive/r72-spectrum-report.md`（历史存档，不动）；playground 的 `sources/` 副本由 `build.mjs` 重建 |
| `examples/voice_assistant/app.js:133` | 「Crude RMS → level」是 3 行纯 JS 求和 + `sqrt`，消费方迁移面实测 6 行（≤10），harness 走 `prelude_runner` 的 `dspStub` 无需改 |
| 简报示例 `rms([3,4])=2.5` | **与简报自己给出的公式 `sqrt(sum(x^2)/n)` 矛盾**：该公式得 `sqrt(12.5)=3.5355339…`；`2.5` 是 `sqrt(sum)/n`。按公式实现，并在 harness 中显式记录口径 |

## 2. 合并裁决：同组件平行文件，不塞进 `lume_fft.c`

路线 #6 原文「与 `lume.fft` 合并考虑，不单独立项」。实证后选择 **同组件
（`firmware/components/lume-engine/`）内新增平行文件 `lume_dsp.c`**，而非把
Goertzel/RMS/peak 堆进 `lume_fft.c`：

- 「合并考虑」的约束是**不另起独立组件**（对比 #3 `lume-crypto`、#4 `lume-compress`
  各有 `firmware/components/lume-<name>/`）；DSP 与 FFT 共享同一组件的 CMake
  SRCS、同一 `register_bindings()` 注入点、同一 `JS_GetTypedArrayBuffer` 零拷贝
  纪律与负值码家族，已满足。
- `lume_fft.c` 已 153 行且自带 packed-output 布局细节；把三个标量/单频原语塞入
  会把「FFT 蝶形」与「逐样本规约」耦合到同一翻译单元，host harness 也无法独立
  链接（现有 `tests/fft.js` 只编译 `lume_fft.c`，保持其不受影响）。
- IIR **不做**：截止频率/阶数/系数暴露策略与设计面未收敛，按简报授权单独立
  follow-up，不硬塞语义含糊的滤波器。

### 契约（`firmware/components/lume-engine/lume_dsp.c`）

| API | 语义 | 返回 |
|---|---|---|
| `lume.dsp.rms(buf)` | `sqrt(sum(x^2)/n)`；累加用 double，输入只读 | number；`-1` 非 Float32Array、`-2` 长度 0 |
| `lume.dsp.peak(buf)` | 最大**绝对**样本值及其（视图相对）下标，首个最大值胜出 | 普通对象 `{peak, index}`；`-1`/`-2` 同上 |
| `lume.dsp.goertzel(buf, freq, sampleRate)` | 标准 Goertzel：`coeff=2cos(2πf/fs)`，返回未窗化、未归一化的 bin 功率与其平方根；调用方自行处理相干增益 | 普通对象 `{power, magnitude}`；`-1`/`-2` 同上，`-3` 表示 freq/rate 非 number、非有限、`<=0`，或 `freq > sampleRate/2`。`freq == sampleRate/2` 合法 |

实现要点：复用 `lume_fft.c` 的 `float_view_t` 模式（`JS_GetTypedArrayBuffer`
零拷贝 + `JS_GetArrayBuffer` 持仓，subarray offset 生效）；持仓期间不触发 JS
回调；无 `calloc`、无 `IRAM_ATTR`，全部落在 flash。`number_arg()` 额外用
`JS_IsNumber` 拒绝数值字符串——`JS_ToFloat64` 会把 `'1000'` 强制转成数字，
而 `.d.ts` 契约是 `number`，必须与浏览器桩的 `typeof !== 'number'` 对齐。

注册：`lume_dsp.c:133`（`lume_dsp_register`），`CMakeLists.txt` SRCS，
`lume_engine.c:3263` extern + `:3272` 调用，照抄 r78/r79 先例。

## 3. `.d.ts` / 浏览器桩同步

- `runtime/types/lume.d.ts:1386-1400` 新增 `declare namespace lume.dsp`，逐条写明
  返回值、负值码与 `-3` 参数域；注释明确 IIR 不在本刀范围。
- `website/playground/runtime.js` 新增 `dspStub()`（rms/peak/goertzel 的纯 JS
  等价实现，类型判定用 `Object.prototype.toString` 跨 realm），挂到 `lume.dsp`。
- `tests/lib/prelude_runner.js` 同步同款桩，供所有 host app harness 使用。
- `python3 scripts/gen_api_docs.py` 由 `.d.ts` 重新生成 `website/api.html`
  （+3 行，全部 ASCII），`--check` 绿；`check_website.py` 四类 `none`。
  `website/api.html` 是 `--check` 门禁的必然生成物，已列入 §7 改动面清单。

## 4. 消费方接入

### `examples/spectrum/app.js`（主接入）

- 删除 `require('./fft.js')` 与整个 `examples/spectrum/fft.js`；改走
  `lume.fft.realfft(fftBuf)` + `lume.fft.magnitude(magBuf, fftBuf)`，与
  `examples/spectrum_music/app.js:45` 同款先例。
- 预生成 256/512 两套 Hann 窗与相干增益和；按当前 `specN` 取
  `specFft.subarray(0,n)`（in-place，无第二份拷贝）。柱状图/分组边界函数
  `specGroupBounds`/`specBarsFor` 留在 app 层（纯 JS 编排），归一化系数
  `2/sumWindow` 与原 `fft.js` 一致。
- **删除 512→256 自动降级**：`specLastAnalysisMs` 与 `>15ms` 分支整个移除，
  它是纯 JS FFT 的性能兜底；native 路径下 512 是常态，256/512 仍可手动 swipe
  切换。harness 断言 `specN` 在 chunk 后仍为 512、调用参数为 `[512,null]` /
  `[256,512,null]`，并注入桩返回 `-1` 验证错误路径不污染上一帧。
- 不声称 ESP32-S3 实测毫秒数；只验证调用参数与降级分支不再触发。

### `examples/voice_assistant/app.js`（条件接入，实测 6 行）

`vaRecordOnce()` 改为把交织立体声 int16 解到 `Float32Array`，再调
`lume.dsp.rms(samples)`；`lume.dsp` 缺失或返回负码时保留原 level（graceful
fallback），`n===0` 显式回到 0.1。改动 6 行（≤10），`tests/voice_assistant.js`
零改动即全绿（桩在 `prelude_runner`）。双声道相同 PCM 下旧式 `L/32768` 与
新式 `(L+R)/65536` 数值一致，harness 的零缓冲仍得 0.1。

## 5. Host harness

`tests/dsp.js` 照 `tests/fft.js` 先例：编译 `tests/dsp_host.c` + **真固件源码**
`lume_dsp.c` + vendored QuickJS，运行 `tests/lib/dsp_cases.js`：

- 解析解对拍：`rms([3,4])=sqrt(12.5)`、常值、`0.8` 正弦 `=0.8/sqrt(2)`；
  `peak` 绝对值/argmax/首个并列；Goertzel 冲激功率 `=1`、1024 点正弦 bin 64
  与直接 DFT 功率一致、`magnitude=sqrt(power)`、单音功率集中 >100×、Nyquist 边界。
- 契约码：`-1` 三类非 Float32Array（含 plain array / Float64 / Uint8）与
  `-2` 空视图在三个 API 全覆盖；`-3` 覆盖 freq `0/-1/8001/NaN/Infinity/字符串/null`
  与 rate `0/-16000/NaN/Infinity/字符串`。
- 带偏移视图：`subarray(2,5)` 的 rms/peak/相对 index/Goertzel，哨兵字节不变。
- 性能对照：host 单样本 1024 点 rms，JS `0.0735 ms` vs native `0.0015 ms`
  （标注 `host single sample; not ESP32-S3`，不代表真机）。
- 输出全部 ASCII。

`tests/spectrum.js` 重写为 11 checks（原 10），保留 tap/dirty-rect/日志/stop
四组原断言，新增原生调用参数、512 不降级、解析峰/VU/柱高、双音分离、错误码
路径与无 `fft.js` 依赖的 bundle 断言。

## 6. 验证证据（原始输出见 `artifacts/r244/`）

| 项 | 结果 |
|---|---|
| `idf.py build`（隔离 env） | exit 0，`build.log` |
| `idf.py size` | IRAM `16384 / Remain 0` 不变；见下表，`size.log` |
| `node tests/dsp.js` | exit 0，5 PASS + PERF + `ALL DSP CASES PASSED`，`dsp.log` |
| `node tests/spectrum.js` | exit 0，11 PASS，`spectrum.log` |
| `for t in tests/*.js` | **0 FAIL**（120 份，1632 条 `PASS ` 行），`regression.log` |
| `npm test --prefix tools/lume` | `# tests 87 / pass 86 / fail 0 / skipped 1`，`npm-test.log` |
| `node tools/playground/build.mjs` | exit 0，`PASS esbuild-wasm assets and 79 editable sources` / `PASS prelude 68299 bytes; 79 apps`，`build-playground.log` |
| `NODE_PATH=… node tools/playground/verify.mjs` | exit 0，**18 PASS / 0 FAIL**，含 `PASS all 79 examples load at native 466 without runtime errors`，`verify.log` |
| `python3 scripts/gen_api_docs.py --check` | `api.html is up to date … (165 entries)`，`gen-api-docs.log` |
| `python3 scripts/check_website.py` | examples gallery 79 cards；`API missing/invented/duplicates/signatures not found: none`，`check-website.log` |
| `node tests/voice_assistant.js` | exit 0，`ALL VOICE ASSISTANT HARNESS CASES PASSED`（零 harness 改动） |

`playground_manifest.js` 首轮 FAIL 是 **generated sources 陈旧**（app.js 编辑后
未重建），跑 `build.mjs` 后全量回归 0 FAIL；不是代码回归。

### size 增量（隔离基线，非简报 r92 数字）

| 指标 | 基线 | r244 | Δ |
|---|---|---|---|
| Flash Code | 2,045,024 | 2,046,484 | +1,460 |
| Flash Data | 853,348 | 853,380 | +32 |
| DIRAM | 247,159 | 247,159 | 0 |
| IRAM | 16,384 (Remain 0) | 16,384 (Remain 0) | 0 |
| Total | 3,039,627 | 3,041,119 | +1,492 |

全部增量在 flash `.text/.rodata`；IRAM Remain 0 硬线未突破。

## 7. 改动面清单

手工改动：`firmware/components/lume-engine/lume_dsp.c`（新）、`CMakeLists.txt`、
`lume_engine.c`、`runtime/types/lume.d.ts`、`website/playground/runtime.js`、
`tests/lib/prelude_runner.js`、`tests/dsp.js`（新）、`tests/dsp_host.c`（新）、
`tests/lib/dsp_cases.js`（新）、`tests/spectrum.js`、`examples/spectrum/app.js`、
删除 `examples/spectrum/fft.js`、`examples/voice_assistant/app.js`、
`artifacts/r244/`、`docs/r244-report.md`。

`git diff origin/main -- website/ tools/ DESIGN-TOKENS.md` 的 website 侧 7 个文件：
`runtime.js`（手写 stub，+43）、`api.html`（`gen_api_docs.py` 从 `.d.ts` 生成，+3 行）、
`playground/apps/spectrum.js`、`apps/voice_assistant.js`、`sources.js`、
`sources/spectrum.js`、`sources/voice_assistant.js`（均由 `build.mjs` 从 app 源
重建）。`tools/` 与 `DESIGN-TOKENS.md` **零改动**。无意外文件。
79 apps 计数不变，无新 app 注册、无计数级联。

未动 vendored（quickjs-ng / lvgl，无 VENDOR.md 变更）；未动 watchface /
spectrum_music；未改 `docs/roadmap.md` 里程碑定义，仅给原语路线 #6 标注已落地。
代码/字面量侧手工改动文件的新增行 `grep -P '[^\x00-\x7F]'` **0 命中**（docs 中文
散文沿用仓库既有文风，不计入字面量纪律）；生成的 `api.html` 三行新行亦为 ASCII
（其文件内其他 3 行非 ASCII 为历史内容）。

## 8. 待验收 / follow-up

- **真机全部 deferred**：DSP 数值只在 QuickJS host 对拍；Goertzel/RMS/peak 的
  16 kHz 音频路径、spectrum 的 512 点帧时与音频听感、touch、sleep current、
  radio 等需要在板上验收。host ms 数不是 ESP32-S3 实测。
- **IIR 未实现**：截止频率/阶数/系数暴露策略未定，单独立项，不随本刀交付。
- **FFT 单频检测的实际消费**：`goertzel` 当前只有 harness 对拍，尚无 app 调用；
  与 `lume.fft.magnitude` 的取舍由具体消费方（如 VAD/DTMF）拉动时再评估，不为
  接入而接入。
