# r254 报告：ID3v2 APIC 封面（`mp3.apic` 固件绑定 + music_player 真封面消费）

基线 HEAD `0997129`（merge r253，2026-11-30，origin/main）；worktree `/tmp/lume-r254-wt`，
分支 `r254-mp3-apic-cover`。按 feat / test / docs 拆分留档，**未 push**。本刀动了
`firmware/`，因此固件构建与 `idf.py size` 原始输出见 `artifacts/r254/`。

## 1. 先证后写：读码核对

| 简报断言 | 实证（以代码为准） | 处置 |
|---|---|---|
| `id3v2.c` 只扫文本帧 | `firmware/components/mp3_decoder/id3v2.c:59-91` 只把 TIT2/TPE1/TALB 分派到输出，其余帧 fseek 跳过；头部解析、unsync、Latin-1/UTF-16 BOM/UTF-8 解码在 `:6-58` 现成 | 同构新增 `id3v2_apic()`，复用 `sync32`/`be32` 与 unsync 判定位 |
| `mp3_decoder.c:123` 调 `id3v2_parse` | 确认；同文件已有 `card_path()`/`mount_card()` 纪律（路径穿越拒绝、单卡挂载） | 新增 `mp3_decoder_id3v2_apic()` 沿用同一路径/挂载纪律，不另造通道 |
| `lume_engine.c:3208` 是先例、`:3570` 注册点 | 确认（`js_mp3_id3v2`），注册点现为 `:3570` | 紧邻加 `js_mp3_apic` 并在 `mp3` 对象上注册 `apic` |
| `runtime/types/lume.d.ts:1331-1332` 契约 | 确认 `mp3.id3v2`；`ImageProps.src: ArrayBuffer`（PNG/JPEG 字节源）在 `:100` | 新增 `mp3.apic` 声明；API 目录 171 → 172 entries |
| music_player 自绘 vinyl 为兜底 | `examples/music_player/app.js` 的 `drawCoverStage()`（约 `:374`）与 `coverCanvas`/`coverTap`（约 `:500`）确认 | vinyl 绘制与触控逻辑全部保留；真封面只覆盖显示位置 |
| host harness 先例 | `tests/id3v2.c`、`tests/mp3_decoder.c`、`tests/music_player.js` 确认 | 新增 `tests/mp3_apic.c`，扩展 `tests/music_player.js` |
| 「全量 `tests/*.js` 0 FAIL」可直接达成 | **新发现**：23 份 guard harness 用 `R166_ALLOWED` / `R128_FIRMWARE_FILES` / `R129_ALLOWLIST` / `R173_FIRMWARE` 锁定 firmware/runtime 与基线的 diff | 在这 23 份的 allowlist 中登记本轮 4 个 mp3_decoder 文件；不改断言本体，mutation proof 仍有效（全量 0 FAIL） |
| 旧 Image 节点释放方式 | `lume.removeChild()` 原生存在（`lume_engine.c:1513`），但 `.d.ts` 未声明 | 仅用运行时 `typeof` 守卫调用，不动 `.d.ts` 的无关部分 |

## 2. 实现

### 2.1 C 层

- `id3v2.c` 新增 `id3v2_apic(FILE*, char mime[32], uint8_t **data, size_t *len)`：
  遍历 v2.3/v2.4 帧（v2.4 用 synchsafe 尺寸），压缩/加密帧按既有
  `ver==3 ? f[8]&0xc0 : f[9]&0x0c` 纪律跳过；解析 encoding byte、MIME（大小写不敏感，
  `image/jpeg`/`image/jpg`/`jpg` → `image/jpeg`，`image/png`/`png` → `image/png`）、
  picture type byte、按编码跳过 description（0/3 单元终止符 1 B，1/2 为 2 B），
  余下为 picture 字节。返回 1=有封面（malloc 拷贝，调用方 free）、0=无 APIC、
  `-1` 畸形/IO、`-2` 不支持 MIME、`-3` 图片 > 256 KiB、`-4` 分配失败。
- **unsync 取舍（实证驱动）**：只对 APIC 头部字节做 `FF 00` 收缩，picture 数据按原始
  字节保留。若对整个 APIC 帧收缩，真实 JPEG 里的 `FF 00`（JPEG 常见）会被破坏；
  harness 用带 `FF 00` 的 JPEG 与转义过的 UTF-16 description 证明头部可读、图片逐字节一致。
- `mp3_decoder.c` 新增 `mp3_decoder_id3v2_apic()`：把 `id3v2_apic` 的 1/0 映射成家族
  `0=成功 / 1=无封面`，负值原样透传；`mp3_decoder.h` 同步声明。
- `lume_engine.c` 新增 `js_mp3_apic()`：`JS_NewArrayBufferCopy` 把图片字节拷进 JS
  后立即 `free()` C 侧缓冲；错误码返回 `JS_NewInt32`，无封面返回 `JS_NULL`。

### 2.2 契约与桩

- `.d.ts`：`mp3.apic(path)` → `{mime:'image/jpeg'|'image/png', data:ArrayBuffer} | null | number`，
  注释写清负值语义与不支持面。`website/api.html` 重生成（171 → 172 entries）。
- `tests/lib/prelude_runner.js` 与 `website/playground/runtime.js` 的 mp3 stub 各加一行
  `apic: () => null`，**逐字一致**；选择 `null` 而非内置假封面，与本已存在的
  `id3v2: () => null` 语义一致，使 playground 全部 app 继续走无封面兜底。
  真封面路径由 `tests/music_player.js` 注入 stub 单独覆盖。

### 2.3 消费方

`examples/music_player/app.js`：新增 `musicCoverNode`；`musicSelect()` 成功后调
`musicShowCover(name)`，`musicStop()` 先调 `musicClearCover()`。有封面时用
`__A_Image({src:data, style:{x:170,y:76,width:140,height:140,borderRadius:70}})` 替换
vinyl 的显示位置（按 `ATTR_VISIBLE=5` 隐藏 `coverCanvas`），并用公开的
`lume.gesture.on(node,'tap',…)` 保留「点封面开曲库」；换曲/无封面/错误码时
`lume.removeChild(old)` 释放旧节点并恢复 vinyl。Node 创建失败（`-1/-2/-3`）静默兜底。
该几何沿用 480 画布的 44px 安全区纪律（[44,436]），r22 固件保证 480×480 解码上限。

## 3. 构造媒体与 C harness（原始输出见 `artifacts/r254/c-harness.log`）

`python3 tests/fixtures/make_apic_fixtures.py` 用 Pillow 生成 48×48 JPEG(857 B)/PNG(122 B)，
组装 v2.3 JPEG / v2.4 PNG 两张最小 MP3（ID3 头 + TIT2/TPE1/APIC + 3 个合成 MPEG 帧）。
先对构造字节做十六进制自查：

```
jpeg=857 B png=122 B v23=2192 B v24=1427 B
--- apic-jpeg-v23.mp3 first 144 bytes (hex) ---
0000  49 44 33 03 00 00 00 00 07 23 54 49 54 32 00 00  ID3......#TIT2..
0010  00 0c 00 00 00 43 6f 76 65 72 20 54 72 61 63 6b  .....Cover Track
0020  54 50 45 31 00 00 00 05 00 00 00 4c 75 6d 65 41  TPE1.......LumeA
0030  50 49 43 00 00 03 74 00 00 01 69 6d 61 67 65 2f  PIC...t...image/
0040  6a 70 65 67 00 03 ff fe 66 00 72 00 6f 00 6e 00  jpeg....f.r.o.n.
0050  74 00 00 00 ff d8 ff e0 00 10 4a 46 49 46 00 01  t.........JFIF..
```

（对齐原文：`0030...01`=encoding UTF-16LE，`image/jpeg\0`=MIME，`03`=picture type，
`ff fe 66 00 ...`=带 BOM 的 description，`00 00`=终止符，`ff d8`=JPEG SOI。）

`tests/mp3_apic.c` 编译**真固件** `firmware/components/mp3_decoder/id3v2.c`：

```
cc -Wall -Wextra -Ifirmware/components/mp3_decoder/include \
   tests/mp3_apic.c firmware/components/mp3_decoder/id3v2.c -o /tmp/lume-mp3-apic-test
```

覆盖结果（全 PASS 原始输出在 artifacts）：

```
PASS v2.3 fixture jpeg (rc=1) / mime=image/jpeg len=857 byte-identical
PASS v2.4 fixture png (rc=1) / mime=image/png len=122 byte-identical
PASS no APIC (rc=0) / outputs cleared
PASS unsupported MIME (rc=-2)
PASS picture over 256 KiB (rc=-3)
PASS v2.3 compressed APIC skipped (rc=1, bytes identical)
PASS v2.4 compressed APIC skipped (rc=0)
PASS v2.4 encrypted APIC skipped (rc=0)
PASS v2.3 unsync + UTF-16LE description (rc=1, bytes identical)
PASS v2.4 frame unsync + UTF-16BE empty desc (rc=1, bytes identical)
PASS MIME alias JPG (rc=1, bytes identical)
PASS no ID3 tag (rc=0) / ID3v2.2 not supported (rc=-1) / empty picture data (rc=-1)
ALL MP3 APIC CASES PASS
```

既有回归同 log：`tests/id3v2.c` 4 例 PASS，`tests/mp3_decoder.c` 11 帧 PASS。
说明：`mp3_decoder.c` 依赖 ESP-IDF/SDMMC 头，无法在纯净 host 直接编译；其 wrapper
由固件构建实际编译链接，C harness 覆盖的是同一组件的真 APIC 解析源。

## 4. host / CLI / playground / 网站门禁

```
# 全量回归（121 份 tests/*.js）
FAIL_LINES=0   PASS_LINES=1728   SCRIPT_EXIT=0

# npm test --prefix tools/lume
1..87 / # pass 86 / # fail 0 / # cancelled 0 / # skipped 1

# node tools/lume/lume.js check examples/music_player --no-emu
[PASS] bundle   15729 bytes (24 ms)
RESULT: PASS (4 steps, 0 failed; exit 0)

# node tools/playground/build.mjs
PASS esbuild-wasm assets and 79 editable sources
PASS prelude 68299 bytes; 79 apps

# NODE_PATH=... node tools/playground/verify.mjs
PASS all 79 examples load at native 466 without runtime errors

# python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (172 entries)

# python3 scripts/check_website.py
API: 172 catalog entries, 172 type declarations, 35 function namespaces
API missing: none / API invented: none / API duplicates: none
API signatures not found in lume.d.ts: none
```

`tests/music_player.js` 新增段打印 `APIC cover: Image src, node swap, fallback PASS`，
断言 Image 节点创建、src 路径为 `/music/…`、切歌时旧节点收到 `remove`、无封面/负值码走兜底。

新增手工代码行非 ASCII 命中：**0**（`git diff -U0` 新增行扫描，排除生成物）。

提交后复验：首次全量回归（未提交状态）0 FAIL；三个提交落地后再跑一遍发现
`tests/board_abi.js` 的 zero-diff guard 只比较 `git diff BASE HEAD`（不看工作树），
因此在 feat 提交后转红。已在 `f699fdc` 把 `firmware/components/mp3_decoder` 加入其
排除集，复跑全量 121 份仍为 **0 FAIL**，工作树干净。`artifacts/r254/all-js.log`
保留的是提交后最终一轮原始输出。

## 5. 固件构建（本刀动了 `firmware/`）

构建命令按简报模板（`env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=…` 隔离环境）。
首次尝试在 harness 600 s 上限处被终止（94%，非编译错误，尾部留在
`artifacts/r254/firmware-build-attempt1-tail.log`），增量重跑完成：

```
BUILD_SIZE_EXIT=0
[100%] Built target lume.elf
Successfully created esp32s3 image.
Project build complete.
error: 计数 0
```

`idf.py size` 原始表（`artifacts/r254/firmware-build.log`）：

| 指标 | r253 基线 | r254 | 增量 |
|---|---:|---:|---:|
| Flash Code | 2,052,604 | 2,054,292 | +1,688 |
| Flash Data | 853,988 | 854,084 | +96 |
| DIRAM | 247,191 (72.33%, Remain 94,569) | 247,191 (72.33%, Remain 94,569) | 0 |
| IRAM | 16,384 (100%, Remain 0) | 16,384 (100%, Remain 0) | 0（硬线未破） |
| Total image size | 3,047,847 | 3,049,631 | +1,784 |

基线口径说明：简报给的 `Flash Code 2,048,968 附近` 是较早 r249 时代数值；以实际
r253 后基线自查，`docs/r252-report.md:74` 记录 r252 的 2,052,604（r253 零固件改动），
故采用该数为基线。

## 6. 边界与待验收

- 本轮只收口 APIC；ID3v2.2 `PIC`、压缩/加密 APIC 帧（跳过而非解码）、GBK LRC、
  逐字歌词仍未实现。非 JPEG/PNG MIME 明确返回 `-2`；picture 超过 256 KiB 返回 `-3`。
- tag-level unsync 只作用于 APIC 头部；已加 unsync 的二进制 picture 按原始字节保留，
  避免破坏真实 JPEG（此取舍经 harness 验证，但与「整帧去同步」的实现不同）。
- 同时只保留一个封面 Image 节点；PSRAM 峰值取决于 r22 解码器（PNG 临时 RGBA 等），
  本轮未新增聚合上限。
- **无真机验收**：TF 卡真实 APIC 读取、JPEG/PNG 板上解码渲染、圆屏观感、tap 手感、
  PSRAM 峰值、音频与帧时全部 deferred to board bring-up。host/编译证据只覆盖代码链路，
  不构成硬件验收。
- 未动 vendored（quickjs-ng/lvgl）、prelude、ui-bridge、gateway、其他 examples；
  未改 `docs/roadmap.md` 里程碑 checkbox；未 push。
