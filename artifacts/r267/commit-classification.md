# v0.4.0..a9a293b 提交归类（199 条）

完整逐条原文见 `commits-v0.4.0-to-head.txt`；`commit-count.txt` 为 `git log v0.4.0..HEAD --oneline | wc -l` 原始输出。下表按用户可见主题归类，测试、报告与生成物提交跟随对应功能；一条提交可支撑多个主题。

| Release notes 维度 | 轮次 / 提交主题 | 依据 |
|---|---|---|
| 应用开发者 | r216–r220：圆屏安全区、键盘、StatusBar、Slider、piano | `docs/r216-report.md`–`docs/r220-report.md`，对应 feat/test/docs 提交 |
| 应用开发者 | r224–r238：speedometer、watchface 单缓冲与 466 自适应、方圆屏设计 token、ASTRO、Simon | `docs/r224-report.md`–`docs/r238-report.md` 中存在的轮次报告，`5637390`、`6a2f5e9` 等 |
| 应用开发者 / 官网 | r240–r243：四个应用注册与浏览器 stub | `3fc4cce`、`405979d`、`98a3b03`、`c844a96` 及各轮报告 |
| 应用开发者 | r254–r256、r260–r261：APIC、seek/resume、SegmentedControl、Stepper、Checkbox | `eca7522`、`e8e888a`、`de77eb0`、`037b06a`、`be45d4e` 及各轮报告（r261 由提交记录作证） |
| 设备与工具 | r222–r223、r258–r259：USB CDC、截图扫描、PAUS 渲染暂停 | `bd2b409`、`e8fa504`、`aef691e`、`4c4a047` 及各轮报告 |
| 设备与工具 | r244–r245、r247、r249：DSP 原语、IIR 与流式状态 | `70652d8`、`c8066da`、`3c07a8f`、`f58c05d` 及各轮报告 |
| 设备与工具 | r253、r264：direct upstream 网关；TypeScript 脚手架 | `51fa624`、`b6c1fc1`；`docs/r253-report.md`、`docs/r264-report.md` |
| 官网与文档 | r226、r229：Playground 形状切换与原生 466；r262–r265：React、agent、教程、验收台账 | `e4e424b`、`80e21af`、`9926fcd`、`27db4fe`、`3f4b4d6`、`525560e` 及各轮报告 |
| 引擎与可靠性 | r221、r251–r252、r257：Canvas singleBuffer、快照 crossfade、Text 颜色 ATTR | `551e9f1`、`e4d7a26`、`cca8185`、`7a46c06` 及各轮报告 |
| 引擎与可靠性 | r248、r250：dashboard retained path 核查、DEFLATE 不实施裁决 | `b7223c1`、`fbffd4f`；`docs/r248-report.md`、`docs/r250-report.md` |
| 发布同步 | 多次 `chore(fw-sync)`：同步网站模拟器固件三件套，非新增固件功能 | `fb2496c` 等同主题提交；`.github/workflows/fw-sync.yml` |

`docs/roadmap.md` 未找到 v0.5.0 专属 checkbox；现有 M4/M5 未完成项含真机验收，故未改勾选状态。`website/index.html`、`guide.html`、`faq.html` 没有 v0.4.0 版本号，重建后 `website/` 零差异。84 个 `examples/` 子目录中，Playground 清单注册 79 个；其余为 `games`、`launcher`、`net_check`、`nettest_open`、`typewriter_min`，本次保持现有清单与验证标准。
