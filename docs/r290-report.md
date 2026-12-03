# r290 / K7 终章：ON 固件退出 LVGL 链接

> 证据口径：`origin/main` 基线 `39513c1`；Linux ESP-IDF v5.5.5、Waveshare
> ESP32-S3-Touch-AMOLED-2.16 配置；指令、截图和 M3 时延来自 `esp32sim`
> 8.000 s 仿真窗口。**无真机验收**，不把模拟器时延当作屏幕、触摸或 DMA
> 的实测值。

## 方案判定

采用 **A：ON 固件零 LVGL 链接，OFF 默认回退仍可构建**。r287 的 84-app
审计对 15 个 `<90%` 的 app 给出归因，其中 7 个 app 缺四类 wire op：
`RAYCAST_RENDER` (`raycast`)、`CANVAS_SPRITE_DEFINE/DRAW`
(`scroller`、`minesweeper`、`sokoban`)、`IMAGE_SOURCE` (`luna`、`abc123`)、
`CANVAS_PATH_DEFINE/DRAW` (`lcd_dual`)。r288/r289 仍未在
`lume_render_output.c` 接线这些 op；它们在 ON 下可运行但内容缺失，故不能
物理删除 `components/lvgl/`。r287 另有父容器溢出裁剪两例
(`keyboard_demo`、`wordle`)；r288/r289 的脏区裁剪解决的是不同边界。

`CONFIG_LUME_RENDER_ENGINE` 保持 `default n`，从而保住默认固件行为；
Kconfig、README 与官网将 ON 列为推荐构建。OFF 的 LVGL 源码和装配保持完整。

## 实施与链接证明

- CMake 依据所选 `sdkconfig` 的 `CONFIG_LUME_RENDER_ENGINE` 在依赖收集
  阶段切换组件，解决 ESP-IDF 脚本阶段原先仍保留 LVGL `REQUIRES` 的问题。
- ON 使用独立 `lume_display_render.c`、`lume_touch_render.c` 和
  `lume_ui_bridge_render.c`；OFF 继续编译原显示、触摸、桥接单元。
- ON 图像解码使用带许可证的独立 LodePNG/TJpgDec 组件；PNG 返回标准
  RGBA 缓冲，JPEG 格式保持原样，OFF 继续使用原 LVGL vendored 解码器。
- ON 与 OFF 共用零平台依赖的 `lume_render_pause.h` 状态机。PAUS 设置
  `frame_paused`，RESM 以幂等转换释放；面板睡眠仍独立拥有暂停位。
  PAUS 中的 SHOT 在 ON 下复制已完成的 RGB565 帧并给出信号，OFF
  继续以 `LV_EVENT_REFR_READY` 完成等待；常态 ON 在消费队列后处理 SHOT。

链接审计原始输出见 `artifacts/r290/lvgl-link-audit.txt`：

```text
lume-board type=LIBRARY sources=5 lvgl_reqs=0
lume-engine type=LIBRARY sources=12 lvgl_reqs=0
lume-ui-bridge type=LIBRARY sources=2 lvgl_reqs=0
lvgl type=CONFIG_ONLY sources=0 lvgl_reqs=0
lume-image-codecs type=LIBRARY sources=2 lvgl_reqs=0
link_map_liblvgl_occurrences= 0
global_lv_symbols= 0
sdkconfig_LV_USE_entries= 0
```

## 五维总账：体积与内存

`idf.py size` 原始输出：`artifacts/r290/build-on.txt`；r289 对照：
`artifacts/r289/build-{off,on}.txt`。镜像总量为 ELF 中实际镜像大小，
`.bin` 可能因对齐稍大。独立 codec 仍计入 ON；下表减少量是完整后端切换的
固件净收益，不能全部解释成 LVGL 单一库的大小。

| 维度 (B) | r289 OFF (LVGL) | r289 ON (Lume+LVGL) | r290 ON (Lume) | vs r289 ON | vs OFF |
|---|---:|---:|---:|---:|---:|
| Flash Code | 2,055,728 | 2,066,100 | **1,771,264** | **−294,836 (−14.3%)** | **−284,464 (−13.8%)** |
| Flash Data | 855,204 | 900,228 | **611,220** | **−289,008 (−32.1%)** | **−243,984 (−28.5%)** |
| DIRAM | 247,191 | 212,463 | **145,671** | **−66,792 (−31.4%)** | **−101,520 (−41.1%)** |
| IRAM | 16,384 | 16,384 | **16,384** | **0** | **0** |
| 总镜像 | 3,052,187 | 3,107,567 | **2,523,643** | **−583,924 (−18.8%)** | **−528,544 (−17.3%)** |

ON `.bin` 为 2,523,760 B；应用分区尚余 61%。这次兑现了 LVGL 退出固件
链接后的体积收益。`lume-image-codecs` 等 ON 专属代码仍在上述净额中。

