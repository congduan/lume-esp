# Lume v0.5.0

本版汇集 v0.4.0 之后的圆屏适配、组件与多媒体能力、USB 传输可靠性，以及新手与 AI agent 文档。默认 Release 固件资产适用于 Waveshare ESP32-S3-Touch-AMOLED-2.16；其他板型的 CI 构建产物不作为本次 Release 资产。变更依据为 `v0.4.0..v0.5.0` 提交及下列各轮报告。

## 应用开发者

- **圆屏与设计系统**：Playground 按应用切换方屏/圆屏，圆屏以原生 466×466 运行并显示安全区参考线；29 个原先在 466 审计中崩溃的应用、11 个硬编码中心锚点应用及后续角落裁切问题完成适配。方屏边距与圆屏设计 token 经过批量审计和修正。（r216–r236；`docs/r218-report.md`、`docs/r226-report.md`、`docs/r227-report.md`、`docs/r229-report.md`、`docs/r230-report.md`、`docs/r231-report.md`、`docs/r233-report.md`、`docs/r234-report.md`、`docs/r235-report.md`、`docs/r236-report.md`）
- **组件库**：shell 增加受控 `SegmentedControl`、`Stepper`、`Checkbox`；键盘触控目标、圆屏 `StatusBar` 和滑块默认圆形拇指也得到调整。`Checkbox` 与另两个受控组件一样由调用方持有状态。（r217、r219、r220、r256、r260、r261；`docs/r217-report.md`、`docs/r219-report.md`、`docs/r220-report.md`、`docs/r256-report.md`、`docs/r260-report.md`；提交 `be45d4e`）
- **示例与音乐**：新增 watchface ASTRO 面和 Simon 记忆游戏；`music_player` 接入 ID3v2 APIC 封面、MP3 seek 与断点续播。Playground 目前注册 79 个可运行应用；`examples/` 的另外 5 个目录未列入其应用清单。（`docs/r237-report.md`、`docs/r238-report.md`、`docs/r240-report.md`–`docs/r243-report.md`、`docs/r254-report.md`、`docs/r255-report.md`）

## 设备与工具

- **音频与语音**：新增 `lume.dsp` RMS、peak、Goertzel、IIR biquad、流式状态和级联滤波原语；语音网关支持 direct ASR、LLM SSE 和按句 TTS 上游适配。上述能力有 host 与相关固件构建证据，未完成整机语音验收。（`docs/r244-report.md`、`docs/r245-report.md`、`docs/r247-report.md`、`docs/r249-report.md`、`docs/r253-report.md`）
- **开发与验证**：`lume create` 默认生成 TypeScript `app.ts`、项目 README 和 `check` 脚本；Playground 注册了 `device_monitor`、`ai_chat`、`web_config`、`ws_echo` 并提供相应浏览器 stub。（r240–r243、r264；`docs/r264-report.md`）
- **USB 通道**：热更新接收、ACK/重试和截图回传经过可靠性修正；CLI 新增 `screenshot --scan` 的模拟器逐帧检查；`PAUS` 控制帧在固件端增加 LVGL 渲染暂停窗。（`docs/r222-report.md`、`docs/r223-report.md`、`docs/r258-report.md`、`docs/r259-report.md`）

## 官网与文档

- **入门路径**：新增 React 开发者概念映射、官方 AI agent 指南与可复制 prompt 模板；README 中英文版增加“十分钟写出第一个 app”教程，官网已链接相关指南。（r262–r264；`docs/r262-report.md`、`docs/r263-report.md`、`docs/r264-report.md`）
- **验收台账**：`docs/board-acceptance.md` 整理 14 类、82 项板级验收点，并登记已有的部分实板证据与待测项目。（r265；`docs/r265-report.md`）
- **Playground**：79 个注册应用的生成包、源码镜像和页面清单与当前构建脚本一致；浏览器验证覆盖所有注册应用。`website/wasm/fw/` 的固件镜像与 manifest 由 `fw-sync.yml` 在成功构建后同步。（r226、r229、r240–r243；`.github/workflows/fw-sync.yml`）

## 引擎与可靠性

- **渲染与内存**：Canvas 增加可选 `singleBuffer`；watchface 部分画布迁入单缓冲。应用切换增加受配置控制的旧屏快照 crossfade，PSRAM 峰值与降级路径有单独核算。Text 前景色新增独立 bridge ATTR。（`docs/r221-report.md`、`docs/r225-report.md`、`docs/r251-report.md`、`docs/r252-report.md`、`docs/r257-report.md`）
- **取舍记录**：DEFLATE 热更新压缩评估因现有最大 bundle 未逼近 256 KiB 限额而关闭；dashboard 静态几何经审计已在 retained path 中，无重复迁移。（r248、r250；`docs/r248-report.md`、`docs/r250-report.md`）

## 升级与验证边界

纯 JS 应用和 shell 组件可随新版 `tools/lume` 打包，通过 `lume deploy` 更新；使用新固件绑定或行为（例如 DSP、MP3 seek/APIC、Text 颜色 ATTR、USB 接收改进与 PAUS 渲染窗）需刷入 v0.5.0 固件。Release 的五个扁平资产为 `bootloader.bin`、`partition-table.bin`、`lume.bin`、`flash_args`、`README-flash.txt`。固件构建、host 回归、esp32sim 与浏览器验证不等于真机验收；显示与触摸手感、WiFi/OTA、音频、休眠电流等仍按 `docs/board-acceptance.md` 待实板检查，已有局部实板记录也不代表整机验收。
