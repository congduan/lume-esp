# r255 报告：MP3 seek/resume（`music.last` 断点续播 + 进度环拖拽定位）

基线 HEAD `c1bdcfe`（含 merge r254，2026-11-30，origin/main）；worktree
`/tmp/lume-r255-wt`，分支 `r255-mp3-seek-resume`。按 feat / test / docs 拆分留档，
**未 push**。本刀动了 `firmware/`，固件构建与 `idf.py size` 原始输出见
`artifacts/r255/firmware-build-final.log`。

## 1. 先证后写：读码核对

| 简报断言 | 实证（以代码为准） | 处置 |
|---|---|---|
| minimp3 有 reset API | `vendor/minimp3.h:1708` 只有 `mp3dec_init`（清 `header[0]`）；无 `mp3dec_reset`。`mp3dec_decode_frame` 在 `pcm=NULL` 时于 `:1748` 提前返回，但 `info.frame_bytes/frame_offset/bitrate_kbps` 已在 `:1741-1746` 填好 | 用 `mp3dec_init` 重置；用 `pcm=NULL` 做纯同步扫描，不合成 PCM |
| `mp3_decoder_decode` 缓冲区状态 | `mp3_decoder.c:18-24` 结构体含 `available/offset/eof`；`:157-184` 逐帧填 `byte_offset` | `mp3_decoder_seek` 同时清三个字段并 `mp3dec_init`，否则旧窗字节会被当成新位置数据 |
| 绑定先例 | `lume_engine.c:3130` `js_mp3_open` / `:3141` `js_mp3_decode`，模块级单例 `s_mp3`；注册点 `:3584` 起 | 紧邻新增 `js_mp3_seek_ms`，作用于 `s_mp3`；无句柄返回家族 `-3`；注册 `seekMs` |
| QuickJS 数值转换 | `JS_ToInt32(ctx,int32_t*,val)`（`quickjs.h:880`），仓库内绑定均用 `int` 变量 | 实测固件编译报 pointer-type 不兼容，改用 `int32_t ms`（已修） |
| `music.last` 只存 `{file,positionMs}` | `examples/music_player/app.js:195` 确认；`:359-361` 恢复时只选曲 | 不改 KV 结构；`musicScan` 把 `saved.positionMs` 传入 `musicSelect(index, resumeMs)` |
| 进度环只有展示 | `drawCoverStage()` r=62 与 knob 点、`coverTap` 的 `onPress` 确认 | 在 `coverTap`（及真 APIC Image 节点）上挂 `panstart/pan/panend`，复用现有 knob 几何 |
| 23 份 guard harness 锁定 firmware/runtime | `R166_ALLOWED` 已含 `mp3_decoder.c/.h`、`lume_engine.c`、`lume.d.ts`；`board_abi.js` 排除整个 `mp3_decoder` 与 `lume-engine`、`runtime/` | 无需改 allowlist；提交后复跑全量仍 0 FAIL |
| `mp3_decoder.c` 依赖 ESP-IDF 头，host 不能直接编译（r254 实证） | `mp3_decoder.c:6-10` 引 SDMMC/VFS 头 | `tests/host/idf/` 放 5 个空桩头；无 `LUME_PIN_SD_*` 时 SDMMC 块被 `#if` 排除，`tests/mp3_seek.c` 直接 `#include` 真 `.c`，用本地 FILE* 构造句柄 |

## 2. 实现

### 2.1 C 层

- `mp3_decoder_seek(h, byte_offset)`：`fseek` 到目标（>size 时 clamp 到 EOF），
  `available/offset/eof` 全部清零，`mp3dec_init(&h->decoder)` 重置 MA 状态。
  返回 0 / `-1`（空句柄）/ `-2`（fseek 失败）。
- `mp3_decoder_seek_ms(h, ms, byte_hint)`：`byte_hint>0` 时直接精确跳；否则先用
  `mp3_probe_bitrate()` 在开头 4 KiB 内用 `pcm=NULL` 扫描帧头，得到**按字节加权**
  的平均比特率（比单帧头更能容忍 VBR），估算 `byte = ms * kbps / 8`，再在 3 帧窗
  内向前找帧边界并取不越过目标的最后一个边界。实测 minimp3 在同步失败时会把
  剩余窗口当作 `frame_bytes` 返回且 bitrate=0，两处扫描都加了 `bitrate_kbps>0`
  守卫，否则平均值会被污染（实测 128 kbps 被算成 117）。
- `mp3_decoder.h` 同步声明与返回码注释。

### 2.2 绑定、契约与桩

- `lume_engine.c` 新增 `js_mp3_seek_ms(ms, byteOffset?)`：`JS_ToInt32` 取 ms，可选
  `JS_ToInt64` 取 byte hint，调 `mp3_decoder_seek_ms` 返回 int 码；注册为
  `mp3.seekMs`。
- `.d.ts` 新增 `seekMs(ms: number, byteOffset?: number): number`；`website/api.html`
  重生成，entries 172 → 173，`gen_api_docs.py --check` 与 `check_website.py` 四类 none。
- `tests/lib/prelude_runner.js` 与 `website/playground/runtime.js` 的 mp3 stub 各加
  一行逐字一致的 `seekMs: () => 0`；真实负值路径由 `tests/music_player.js` 注入覆盖。

### 2.3 消费方

`examples/music_player/app.js`：

- 位置改为 `musicPosition() = musicBaseMs + min(musicDecodedMs, elapsed)`。
  `musicSelect(index, resumeMs)` 在 `open` 成功后把 resume 目标 clamp 到已知估算时长，
  调 `seekMs(target)`；负值码静默回退到 0（不改变 `musicStatus`）。`musicScan` 传入
  `saved.positionMs`；切歌/停止重置 `musicBaseMs`。
- 进度环：`coverTap`（以及真 APIC Image 节点，因它在 coverTap 之上）挂 pan 手势。
  `panstart` 记录当前 frac、静音（不改变 `musicPaused`）；`pan` 用绝对屏幕坐标算
  环上角度、做 12 点接缝展开后 `musicFrac.set()` 触发高亮预览；`musicTick` 在
  `musicScrubbing` 时直接 return（冻结解码/位置）；`panend` 计算
  `target = round(frac * duration)` 后 `seekMs(target)`，成功则重置 base/decoded/
  started 并写 KV，失败则恢复展示原位置。480 设计几何经 `__A_SX/__A_SY` 适配，
  140px disc 仍在 [170,310]×[76,216]，knob 放大环不越界，draw calls 24/240。

## 3. 构造媒体与 C harness

`python3 tests/fixtures/make_apic_fixtures.py` 扩展：取 `silence-44100.mp3` 第一个
自包含帧（417 B / 1152 samples / 128 kbps / main_data_begin=0）作模板，复制造
`seek-cbr128.mp3`；改 bitrate nibble 并补零造 313 B 的 `seek-cbr96.mp3` 与 626 B 的
192 kbps 变体，交替拼 `seek-vbr.mp3`；各留 4 个尾帧满足 minimp3 的 next-frame 同步
检查。原 APIC 产物字节未变（git status 只有生成器与新增 seek 文件）。

```bash
cc -Wall -Wextra -Itests/host/idf \
   -Ifirmware/components/mp3_decoder/include \
   -Ifirmware/components/mp3_decoder/vendor \
   tests/mp3_seek.c firmware/components/mp3_decoder/id3v2.c \
   -o /tmp/lume-mp3-seek-test -lm && /tmp/lume-mp3-seek-test
```

原始输出（`artifacts/r255/mp3-seek.log`，61 行全 PASS，摘录）：

```
PASS seek(0) (rc=0)
PASS seek(0) stream byte-identical
PASS seek known frame boundary (rc=0)
PASS frame at boundary is byte-identical
PASS probe mean bitrate (rc=0)
PASS seek_ms no-hint (rc=0)
PASS first frame after seek_ms is valid
  land=15846 target=16000 diff=154 tol=834
PASS seek_ms landing within 2-frame bound
  land=17313 target=17500 diff=187 tol=834
PASS seek_ms landing within 2-frame bound
  land=34417 target=35000 diff=583 tol=1252
PASS seek_ms landing within 2-frame bound
PASS seek_ms byte hint (rc=0)
PASS byte hint lands exactly
PASS seek NULL handle (rc=-1)
PASS seek_ms NULL handle (rc=-1)
PASS seek past EOF clamps (rc=0)
PASS clamped EOF decodes no frame
PASS byte hint past EOF clamps (rc=0)
PASS clamped hint decodes no frame
PASS negative ms clamps to zero
PASS negative ms starts at first frame
PASS seek A (rc=0)
PASS seek B (rc=0)
PASS seek A again (rc=0)
PASS repeated seek returns identical frame
PASS byte_offset monotonic after seek
ALL MP3 SEEK CASES PASS
```

`tests/music_player.js` 新增三组断言的原始输出：

```
Resume: seekMs saved position, first decode 12001ms PASS
Scrub: pan preview + panend seekMs 9375ms PASS
Seek failure: silent fallback for resume and drag PASS
```

## 4. host / CLI / playground / 网站门禁

```
# 全量回归（1805 PASS_LINES）
FAIL_LINES=0   PASS_LINES=1805

# npm test --prefix tools/lume
# tests 87 / pass 86 / fail 0 / cancelled 0 / skipped 1 / todo 0

# node tools/lume/lume.js check examples/music_player --no-emu
[PASS] bundle   16743 bytes (32 ms)
RESULT: PASS (4 steps, 0 failed; exit 0)

# node tools/playground/build.mjs
PASS esbuild-wasm assets and 79 editable sources
PASS prelude 68299 bytes; 79 apps

# playground verify
PASS all 79 examples load at native 466 without runtime errors

# python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (173 entries)

# python3 scripts/check_website.py
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

新增手工代码行非 ASCII 命中：**0**（`git diff -U0` 新增行扫描，排除
`website/api.html` 与 playground 生成物）。

## 5. 固件构建与门禁

```bash
cd /opt/esp/esp-idf && env -u VIRTUAL_ENV \
  IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env \
  bash -c '. ./export.sh >/dev/null 2>&1; \
  cd /tmp/lume-r255-wt/firmware && idf.py build && idf.py size'
```

首次构建在 harness 600 s 上限处停在 94 %（见 `artifacts/r255/firmware-build.log`），
增量重跑完成，`artifacts/r255/firmware-build-final.log` 中 `BUILD_RC=0`、`error:` 0。

```
Flash Code            2,055,152   (r254 基线 2,054,292, +860)
Flash Data              854,116   (基线 854,084, +32)
DIRAM                   247,191   (±0)
IRAM                     16,384   Remain 0   <-- 硬线未破
Total image size      3,050,523   (基线 3,049,631, +892)
```

## 6. 未做真机验收 / 边界

TF 卡真实 seek 延迟、拖拽手感、长曲启动卡顿感、音频排空、帧时与功耗均未接板；
host 与编译证据只覆盖代码链路。`seekMs` 的字节估算仍是近似（VBR 落点误差界取
2 帧），显式 byte hint 可规避估算；没有独立进度回调，位置仍由逐帧 decode 累积。
未动 vendored（quickjs-ng / lvgl / minimp3）、prelude、ui-bridge、gateway、其他
examples；未改里程碑 checkbox；未 push。
