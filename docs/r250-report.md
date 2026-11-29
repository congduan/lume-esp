# r250 简报战报 — 热更新 DEFLATE 压缩传输：立项前提实证不成立，按「收益为负就不做」收轮

基线 HEAD：`origin/main = 55c7b23`（2026-11-30，r249 tip，已推），worktree
`/tmp/lume-r250-wt`，分支 `r250-bundle-deflate`。实施岗，无真机验收。
**本轮零代码改动**：开工先验压缩比与 256 KiB 约束现状，发现派发前提
「大 app 逼近 256 KiB 上限」不成立，按简报明确的否决条件如实收轮，不接线。

## 1. 先实证再定案（简报「开工先行」条款）

### 1.1 代表性 bundle 压缩比（全部 83 个 examples bundle 用 esbuild 同 CLI 参数打包后实测）

用 `deflateRawSync`（即简报指定的 Node 内建原语，默认压缩级别）压缩。
完整逐 app 表（83 行，level 9）在 `artifacts/r250/compression-ratio.txt`；
用简报原式 `deflateRawSync` 默认级别复测的 10 个最大 bundle 在
`artifacts/r250/gate-evidence.txt`。

| 代表性 bundle（playground 编译产物） | raw | deflateRawSync | 压缩比 |
|---|---:|---:|---:|
| luna | 95,310 | 36,037 | 2.64x |
| settings | 66,374 | 19,602 | 3.39x |
| timer_kit | 47,750 | 15,470 | 3.09x |
| abc123 | 44,073 | 14,444 | 3.05x |
| control_center | 41,594 | 13,604 | 3.06x |
| launcher_grid | 41,452 | 13,454 | 3.08x |
| wordle | 41,876 | 14,054 | 2.98x |
| files | 40,639 | 13,049 | 3.11x |
| fitness | 40,284 | 13,665 | 2.95x |
| dashboard | 37,617 | 12,788 | 2.94x |

全量 83 个 bundle：压缩比 **1.42x – 3.52x**（最小值来自 393 B 的
`typewriter_min`，代表性大 bundle 稳定 2.6x–3.5x）。
**第一个否决条件（压缩收益 <1.5x）不成立**：代表性 bundle 压缩收益充足，
主控制器对压缩比的预期（≥3x 量级）大体正确。

### 1.2 256 KiB 约束现状（第二个否决条件）

`tools/lume/protocol.js:3` 的 `MAX_PAYLOAD = 256 * 1024 = 262,144` 字节，
`bundle.js:21` 与 `protocol.js:44` 据此拒绝超限 bundle。实测：

- 83 个 examples bundle：**0 个 > 200 KiB，0 个 > 256 KiB**；
  最大 `luna` 仅 95,174 B（esbuild 产物）/ 95,310 B（playground 编译产物）。
- 最大值占上限 **36.4%**，头部余量 **166,834 B（~163 KiB）**。
- 79-app playground 的编译产物同样最大 95,310 B（`website/playground/apps/luna.js`），
  并未「逼近 256 KiB 上限」。`sources.js`（1,086,412 B）是官网全量源码拼接，
  不是单次热更新推送的 bundle，不构成论据。

**第二个否决条件成立**：256 KiB 约束不卡任何现存 app。简报立项消费方
「256KiB 上限内装更多」在仓库当前没有落地对象——这正对应 r248 先例
「派发前提过时 → 收益为负就不做 → 写明数据收轮」。

### 1.3 否决结论

简报明确写了否决规则：

> 若实测代表性 bundle 压缩收益 <1.5x **或 256KiB 约束已不卡任何现存 app**，
> 按「收益为负就不做」如实收轮（参照 r248 先例），写明数据即可。

实测结果：条件一不成立（压缩比充足），条件二成立（上限无 app 触及），
OR 规则触发 → **不实施 LUMZ 帧 / CLI `--deflate` / 固件 inflate 接线**。
压缩收益本身为正（~3x），但本刀唯一立项目的「在 256 KiB 内装更多」当前无消费方，
新增帧类型、固件解析分支、zip-bomb 防护与双端契约同步的复杂度没有对应收益。
与 r248「dashboard 静态几何早已迁完」同类：前提被实证推翻，不凑数改代码。

## 2. 本轮改动（仅证据与战报）

- 新增 `artifacts/r250/compression-ratio.txt`：83 个 bundle 的 esbuild 体积与压缩比全表。
- 新增 `artifacts/r250/gate-evidence.txt`：代表性 bundle 默认级别复测 + 上限余量。
- 新增 `docs/r250-report.md`：本文件。
- **未改**：`tools/lume/`、`firmware/`、`docs/build.md`、`runtime/types/lume.d.ts`、
  prelude、vendored、examples、里程碑 checkbox、ui-bridge ABI、任何源码。
- **未 push**；无 feat/test/docs 功能提交。

## 3. 验证范围说明（为何未跑 build/size 与全量 harness）

本轮无 `firmware/` 与 `tools/lume/` 改动，r250 的验证要求第 1 项
「代表性 bundle 压缩比实证表」已注明「开工先行，若否决立项则本轮以此收尾」，
故未执行 `idf.py build`/`size`、全量 `tests/*.js`、`npm test` 与 LUMZ 用例——
这些是针对实施路径的门禁，否决路径不需要也不应虚标数字。
现有基线仍为 `artifacts/r249/build-size.log`：Flash Code 2,051,852、
DIRAM 247,159、IRAM 16,384 Remain 0（硬线），本轮未触碰。

## 4. 取舍与后续

- 若将来出现 >256 KiB 的 bundle（例如 app 内置大资源、或热更新改为一次推多 app），
  可直接凭本报告的压缩比基线重启本刀：LUMZ 帧、`--deflate` opt-in、
  固件流式解压 + `too-large`/`bad-inflate` reason 的设计仍成立，无需重新论证收益。
- 若立项目标改为「加快 OTA 传输」而非「突破 256 KiB 上限」，需主控重新下简报：
  那是另一个价值命题，本报告的数据只覆盖「上限装更多」这一原始立项依据。
- 真机全部 deferred；本报告不构成硬件验收。
