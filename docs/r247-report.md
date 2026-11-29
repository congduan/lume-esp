# r247 简报战报 — `lume.dsp.iir` stateful 流式滤波 + peakingEQ

基线 HEAD：`origin/main = 37552be`（2026-11-29），worktree `/tmp/lume-r247-wt`，
分支 `r247-dsp-iir-stateful`。实施岗，无真机验收。

## 1. 先实证再定案（避免假设）

- **opaque handle 家族形态**：逐个读 `lume_fft.c` / `lume_imgscale.c` /
  `lume_crypto.c` / `lume_dsp.c`。四族**全部**是「借用的 typed-array view +
  负值码」，没有 `JS_NewObjectClass` / `JS_SetOpaque`，没有 C 侧资源注册表与
  生命周期函数。因此 `iirState()` 返回**纯数值 typed array**，不另造 JS 句柄类。
- **句柄尺寸选型**：`Uint8Array(16)` 只有 16 B，装不下 5 系数 + 2 个 double 状态
  + magic。选 `Float64Array(8)`（64 B）：槽位 `[b0,b1,b2,a1,a2,z1,z2,magic]`。
  z1/z2 必须跨 chunk 保持 double——离线对拍显示 Float32 z 在第 5 块仍留
  `~2.4e-6` residual，而 r245 gold 是 double 参照、第 5 块为 0；Float64 状态
  复现 `0.0006025/-0.0006696/0.0000725/-0.0000058/0.0000004`。
- **负值码家族**：沿用 `-1` 类型错 / `-2` 长度或布局错（含 magic 不匹配）/
  `-3` 参数域错（含非有限系数或累加器）。
- **spectrum 现状**：`examples/spectrum/app.js` 在 r244 迁移后**没有** DC 阻断，
  `specChunk` 只读 PCM → `mono` → `fftBuf` → `realfft`。按简报接最小 20 Hz
  stateful 高通阻断；voice_assistant 的 rms 消费方未动。

## 2. 实现

- `lume_dsp.c`（同 r244/r245 模式追加，CMake / `register_bindings` 零改动）：
  - `iirState()` → `Float64Array(8)`，magic 247，z1=z2=0；无指针、无 C 侧注册，
    热重载 runtime reset 后 JS 对象重建即归零（实证家族无生命周期先例，故不引入）。
  - `iirInit(state, coef)`：快照 `Float32Array(5)`（提升为 double），z1=z2=0；
    **重新快照即 reset**，按最小面不另设 `iirReset` API。返回 0/-1/-2。
  - `iirRun(state, buf)`：in-place DF2T，z1/z2 写回 state 跨调用保持；返回
    0/-1/-2/-3。两份 view 全程持有，采样循环内不回调 JS。
  - `iirCoef` 追加第 5 参 `gainDb`，type 增 `'peaking'`。`'peaking'` 时 gainDb
    必填、有限且非 0（0 dB 是恒等滤波器），否则 `-3`；非 peaking 类型传
    gainDb 同样 `-3`（防静默忽略）。RBJ peakingEQ：
    `A=10^(gainDb/40)`，`alpha=sin(w0)/(2Q)`，
    `b=[1+alpha*A, -2cw, 1-alpha*A]`，`a=[1+alpha/A, -2cw, 1-alpha/A]`，
    末尾统一按 a0 归一化，非有限系数也返回 `-3`。
- 三处桩同步：`runtime/types/lume.d.ts`（+3 声明，iirCoef 签名扩到 5 参）、
  `website/playground/runtime.js`、`tests/lib/prelude_runner.js`（语义与 C 对齐：
  Float64 状态、double z、magic 校验、错误码逐条一致）。
- 消费方：`examples/spectrum/app.js` 在 `specChunk` 内 `iirRun(specDcState, mono)`
  后就地滤波再乘窗，VU 仍取原始 PCM 的 rms（保持既有紧断言）。
  重生成产物 `website/playground/sources.js`、`sources/spectrum.js`、
  `apps/spectrum.js` 由 `build.mjs` 产出，非手工新增行。

## 3. 验证（原始输出在 `artifacts/r247/`）

- **build / size**（隔离 env `env -u VIRTUAL_ENV` +
  `IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env`，
  原始输出 `artifacts/r247/build-size.log`）。`idf.py build` exit 0，`idf.py size`：

  | 指标 | r245 基线 | r247 | 增量 |
  |---|---|---|---|
  | Flash Code | 2,048,968 | 2,051,092 | +2,124 |
  | Flash Data | 853,444 | 853,476 | +32 |
  | DIRAM | 247,159 | 247,159 | +0 |
  | IRAM | 16,384 Remain 0 | 16,384 Remain 0 | 0（硬线未破） |
  | Total | 3,043,667 | 3,045,823 | +2,156 |

  `lume.bin` = `0x2e7a40`；全部增量在 flash `.text/.rodata`，IRAM/DIRAM 不动。
- **`tests/dsp.js`**（编译真固件 `lume_dsp.c`，`artifacts/r247/dsp.log`）：
  新增 peakingEQ double 字面 gold（+6 dB / −12 dB）、3×3×3 参数 sweep、
  peaking 负值码矩阵、stateful 跨 chunk 流对拍 double oracle、stateful == stateless
  逐样本相等、DC 收敛 gold 序列 `0.000601, -0.000668, 0.000072, -0.000006, 0`、
  stateful 负值码矩阵；既有 stateless 用例全回归绿。最终
  `ALL IIR CASES PASSED` / `ALL DSP CASES PASSED`。
- **`tests/spectrum.js`**（`artifacts/r247/spectrum.log`）：12 checks PASS，
  新增「stateful DC blocker converges across chunks」——5 个 DC=0.1 chunk 的
  `specMono` 块均值按 gold `5e-6` 容差收敛，末块 residual < `5e-6`。
  容差口径：r245 gold 用 double 系数，生产路径快照 `iirCoef` 的 Float32 系数，
  差值 ~1.1e-6，再加 int16 PCM 量化。
- **全量 `for t in tests/*.js; do node $t || echo "FAIL $t"; done`**
  （`artifacts/r247/full-regression.log`）：120 份，**0 FAIL**，1704 条 PASS。
  首次跑因 `website/playground/sources/spectrum.js` 生成副本过期而有 1 FAIL
  （`playground_manifest.js`），跑 `build.mjs` 重生成后归零；非代码问题。
- **`npm test --prefix tools/lume`**（`artifacts/r247/npm-test.log`）：
  87 tests / 86 pass / 0 fail / 1 skipped。
- **`node tools/playground/build.mjs`**（`artifacts/r247/playground-build.log`）：
  `PASS esbuild-wasm assets and 79 editable sources`；
  `NODE_PATH=... node tools/playground/verify.mjs`
  （`artifacts/r247/playground-verify.log`）：79 apps 全载、
  `PASS all 79 examples load at native 466 without runtime errors`。
- **`python3 scripts/gen_api_docs.py --check`**（`artifacts/r247/api-docs-check.log`）：
  `170 entries`；r245 为 167，增量 +3（iirState/iirInit/iirRun）。
  `python3 scripts/check_website.py`（`artifacts/r247/website-check.log`）：
  gallery 79 cards，API missing/invented/duplicates/signatures 四类均 none。
- **ASCII 纪律**：手工新增行非 ASCII 命中 0；中文只进报告 / KNOWN-SIMPLIFICATIONS
  等文档正文。

## 4. 取舍与未尽事项

- `iirInit` 兼作 reset，不另设 `iirReset`；状态 magic = 247 仅用于识别合法 state
  布局（长度 8 且带 magic），实现最小面。
- 状态持有 double 系数（由 Float32 提升），与 `iirFilter` 的数值路径一致；
  跨 chunk 累加器不量化到 Float32，这是与 r245 double gold 对拍的前提。
- **真机全部 deferred**：host 数值对拍与 host ms 数不是 ESP32-S3 实测；
  16 kHz 音频路径、帧时、touch、sleep current、radio 留待 board bring-up。
- 未动 vendored（quickjs-ng/lvgl）、prelude、watchface、spectrum_music、
  其他 examples、`tools/gateway/`；未改 `docs/roadmap.md` 里程碑 checkbox；
  未 push。79 apps 计数不变。
