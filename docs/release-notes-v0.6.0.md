# Lume firmware v0.6.0

自研渲染引擎全面替代 LVGL 后的首个公开发布。v0.5.0 之后的 183 个 commit 集中在三条主线：**渲染性能与保真收官**、**手机端固件烧录（OTA-FW）**、**触摸与手势手感**。

## 亮点

### 1. 自研渲染引擎替代 LVGL（战役 K 收官）

- **性能**：Core 0 UI 线程指令数对 LVGL **1.7–2.7×**；帧时延 p95 最高 **-90.8%**；dashboard 稳态帧 **1.01ms**（对比早期 13.7ms）
- **体积**：固件 **-528 KB（-17.3%）**；DIRAM **-41%**；总镜像 2.59 MB
- **保真**：84 个 app 的 OFF/ON 像素 A/B 重审，`<90%` 差异从 15 个降到 **4 个**（全部归因为已知语义缺口）；平均 exact **88.45% → 96.94%**；四个锚点 app（counter / dashboard / launcher_grid / watchface）逐像素 **100.00%、0 diff**
- **管线现代化**：多矩形 damage、Y-X 带状脏区、异步乒乓 QSPI DMA、GDMA 重叠率 **84–92%**、静态层烘焙、逐命令 scissor 裁剪、glyph 位图 LRU（吞吐 **1.94×**）
- **语义补齐**：`lume.anim` 原生接线（含背景色动画 / 扩展 easing / `sequence()` / `stagger()`）、parent overflow 裁剪、border stroke、button drop shadow、圆角 feathering、RGB565 blend 8-bit rounding

引擎已独立开源为 [lume-render](https://github.com/congduan/lume-render)（MIT），Lume 以子模块消费。

### 2. 手机端固件烧录（新）

- **双槽分区表**：`factory` 3 MB 回退地板 + `ota_0` / `ota_1` 各 3 MB + `otadata`，LittleFS 扩到 ~6.8 MB
- **OTA-FW 协议**：`BEGIN(size, sha256)` → `DATA` 分块 → `END` 校验并切槽，走已认证的 WiFi OTA 端口
- **防变砖**：factory 槽永不作为 OTA 目标、sha256 双重校验、`esp_ota` 回滚确认；host 侧 12 项安全用例全部覆盖
- **Android 伴侣 App**：`LumeOtaFwClient` 支持选镜像、分块推送、进度显示

> ⚠️ 本版改了分区表布局：**已刷旧固件的板子需要先用 USB + esptool 重刷一次**，之后才可用 WiFi 升级固件。首次给空板刷 Lume 也仍然需要 USB。

### 3. 触摸与手势手感

- 触摸采样从 33 ms 轮询改为 **CST9220 INT 中断驱动**，按住时 8 ms 采样（原 33 ms），pan 位移阶梯跳变从 8 px 降到 2 px
- 手势时基统一：playground 不再用墙钟导致 swipe / longpress 误判（迟到事件 dt 钳制）

### 4. 工具链

- `lume check <app>` 一站式验证（bundle + emu + 布局 + 性能）
- 浏览器 playground：81 个可编辑示例、真实固件 esp32sim 模式
- 官方 esp32sim 仿真支持 QSPI 时序、内存/缓存近似与总线竞争建模

## 资产

每个板型一个目录，内含扁平化的 `bootloader.bin` / `partition-table.bin` / `lume.bin` / `flash_args` / `README-flash.txt`（2.16 板额外含 `ota_data_initial.bin`）：

- `lume-firmware-*-2_16`：Waveshare ESP32-S3-Touch-AMOLED-2.16（480×480 CO5300，双槽 OTA）
- `lume-firmware-*-1_8`：同系列 1.8 寸
- `lume-firmware-*-1_75c`：圆形 1.75 寸

## 刷写

```bash
esptool.py --chip esp32s3 -b 460800 --before default_reset \
  --after hard_reset write_flash @flash_args
```

或用 [esptool-js](https://espressif.github.io/esptool-js/) 按 `flash_args` 里的偏移手选文件。

## 诚实边界

- **真机验收仍未完成**：视觉观感、触摸手感、睡眠电流、射频共存、TE 同步抖动、OTA 端到端（真板推固件重启换槽）均待接板验证。所有性能与保真数字来自 esp32sim / host 测量，未在实体硬件上复核。
- 已知语义缺口（已登记在 `docs/KNOWN-SIMPLIFICATIONS.md`）：少量 app 的边框/阴影细节、圆角 feathering 的极值场景、Canvas 逐帧绘制的动画插值。
- LVGL 源码仍保留在仓库内作为回退与对照，但 ON 构建已完全不链接它。
