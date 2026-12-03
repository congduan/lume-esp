# r299 报告：真机卡顿三因素预优化——SRAM 行条带 ring / QSPI 窗口合并 / 80MHz 审计 / TE 同步地基

> **状态：实现完成，主数据已采集；引擎在最后的 60Hz 伪 TE emu 验证段被外部中断（`error: interrupted`），主控接管补齐 bit-exact 复验与本报告。TE 超时路径单测未跑（目录为空），登记为接板前待办。**

## 1. 交付（对照简报三因素）

### 1.1 因素 ①（QSPI 传输带宽）
- **QSPI 窗口合并（window coalescing）**：多 band 合并为大窗口传输，减少 CASET/RASET 轮询气泡。
- **80MHz 超频档审计**：Kconfig `LUME_LCD_PCLK_MHZ` range 20-80 核对完成（CO5300 datasheet 20ns 写周期 = 50MHz 上限；80 为超频，esp_lcd clock source 分频约束已核）。默认 40MHz 不变，80 档风险与回退路径已记录，**接板先验 40 再拉 80**。

### 1.2 因素 ②（PSRAM 竞争）
- **20 行 SRAM stripe ring**（19.2 KiB 内部 SRAM，自动降级链 20→8→4 行保 ≥48KiB headroom）：光栅化目标改内部 SRAM，批量顺序写回 PSRAM，绕开 PSRAM 随机写劣势。
- **zero-PSRAM-framebuffer SRAM-stripe-to-DMA streaming** 变体也已实现并重测。

### 1.3 因素 ③（TE 撕裂）
- **TE 同步接线**：`CONFIG_LUME_LCD_TE_SYNC`（默认 n）+ `CONFIG_LUME_LCD_TE_TIMEOUT_MS`（25ms 兜底）+ GPIO ISR + `lume_display_te_wait()` 框架完成。
- **60Hz 伪 TE emu 验证**：normal 路径已跑（te-emu/normal/ 有 build/serial/tft 产物）；**timeout 路径单测未跑**（被中断），登记接板前待办。
- Waveshare 2.16 TE 引脚是否物理引出：**未查证**（原理图不可得），接板时核对；未引出则 TE 物理不可用，回退定时窗口估算方案。

## 2. 主数据

### 2.1 GDMA 重叠率（`--spi2-timing`，对照 r294 基线 50-60%）

| 场景 | 重叠率 min 口径 |
|---|---|
| 全屏首帧（4 基准） | **84-92%** |
| dashboard 稳态 | **80%** |
| speedometer 稳态 | 32%（脏区小，基数效应） |

数据：`artifacts/r299/spi2-timing-r299.csv`（12 行 × 14 列全量）。

### 2.2 dashboard 稳态帧（叠加 r293 Y-X 带状收益）

p50 **1,014µs** / p95 2,515µs（r289 时代 13.7ms → **13.5×**）。

### 2.3 bit-exact 门禁（主控接管复验）

四锚点（counter/dashboard/launcher_grid/watchface）r299 vs r298 ON：**全部 100.0000%（0 diff px）**——`artifacts/r299/bit-exact-4anchors.csv`。引擎中断前的日志亦自述「All four anchor apps verified 100.0000% bit-exact (0 / 230,400 diff px) against r298」，与接管复验一致。

## 3. 诚实边界

- **无真机验收**。esp32sim 三层近似（`--spi2-timing` 时序 / `--approximate-memory+cache` 内存 / `--memory-contention` 竞争）已覆盖传输与竞争，但未建模：CO5300 面板自刷新相位、TE 真实时序、AMOLED 响应、RF 干扰、80MHz 信号完整性。
- SRAM ring 的真机收益必须在真机 PSRAM 竞争场景下复测（esp32sim 的竞争是近似模型）。
- TE 真实效果（撕裂消除）需物理面板。
- timeout 路径单测待补（逻辑代码已实现，被中断于验证段）。
- Tier 3（`--memory-contention` 竞争对比）**未跑**（引擎中止于该步骤前）——登记为下轮补测项：六 app × contention 开/关对比 SRAM ring 收益。

## 4. 真机接板首日 checklist（本刀贡献项）

1. 开 `CONFIG_LUME_LCD_TE_SYNC` → 验证撕裂消失、帧节奏稳定；
2. `LUME_LCD_PCLK_MHZ` 40→80 逐级拉 → 每级跑像素基准 + 稳定性观察（30 分钟烤机）；
3. 量测 SRAM ring 的真实 flush_us（预期显著低于 r294 emu 口径）；
4. TE 引脚物理核对（原理图）。
