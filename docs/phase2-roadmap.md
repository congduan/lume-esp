# Lume Phase 2 路线图（2026-12 规划，用户令：给定时推进轮一个长期目标池，不再「半夜没事做」）

> 本节是 Phase 2 的**战略层规划**。M1-M5 里程碑定义与既有 checkbox 状态不变；本节只回答三个问题：项目终局长什么样、接下来几个季度做哪些主题战役、定时轮没有战略任务时按什么顺序自取活。
> 排序原则：**主题战役（theme campaign）> 散点小刀**。每场战役有明确「完成定义」（Definition of Done），定时轮认领时按 DoD 自查，不产生「为凑轮次而轮次」的修补。

## Phase 0 复盘（2026-11-04 ~ 12-01，现状快照）

- **引擎与基建**：M1-M3 代码完成；QuickJS+LVGL 栈、热更新三通道（USB/WiFi OTA/TF）、signals 声明式 UI、canvas AA/retained paths、MD3 手机伴侣 app（~/lume-app 十刀）、AX 工具链（mcp/context/examples/check）全落地。
- **体量**：r1-r260（+260 轮）、84 examples、playground 79 apps、700 docs 报告、616 commits/周峰值。
- **结构性未完成**（所有「pending board」的共性）：**真机验收从未发生**。视觉/触摸/功耗/WiFi/OTA/音频全部只有宿主与仿真证据。
- **推进方式演化**：定时轮从「主控派单」演进到「多引擎并行+用户真机反馈闭环」，但**战略方向仍靠用户每次临时点名**——这正是本节要解决的。

## Phase 2 北极星（项目终局长什么样）

**一句话**：Lume = 「ESP32 圆屏生态的 JavaScript」——刷一次固件，此后所有 app 热更新分发；手机是它的应用商店+遥控器+传感器扩展坞；AI 语音是它的原生能力。

三个终局支柱（对应三场主题战役）：
1. **Product**（做成品）：语音助手完整闭环、应用商店（发现/安装/管理）、开箱体验
2. **Platform**（做生态）：第二块板子、社区开发者体验（agent 友好+人类友好）、文档站
3. **Proof**（做证据）：真机验收还清全部「pending board」债务，让「已验证」与「已实现」画等号

## 主题战役（按优先级；每场含 DoD 与预估轮数）

### 战役 P：Product voice assistant（语音助手成品化）★ 最高优先
**为什么第一**：唯一能让外人「看见价值」的完整产品故事；基建 A/B/C 已齐（job drain/ws/recordStream 全落地），r253 直连 ASR/LLM/TTS 上游已实现，就差最后一公里。
- **P1**：小智官方协议上游（WS+Opus 复用小智生态角色/记忆——当前是 NOT_IMPLEMENTED 桩）或确认放弃改用直连（用户拍板）
- **P2**：网关联调——gateway 服务在本地跑通真实服务商（ASR/LLM/TTS 三段真实凭证），端到端时延测量（目标 <2s 语音到语音）
- **P3**：voice_assistant app 打磨——VAD 能量条/逐字上屏/打断手感（触摸停）/唤醒方式（点屏 or 按键）定稿
- **P4**：手机 app 联动——LumeBridge 加 `voiceSession()`，手机麦克风/扬声器作为板子的远程语音 I/O（蓝牙或 WiFi 通道），板子没接麦克风也能演示
- **DoD**：手机说一句话 → 板子屏幕逐字显示回答并朗读，全程 <3s；全链路时延数字进 README
- 预估 6-10 轮；**前置依赖：用户拍板 P1 协议方向 + 提供真实服务凭证**

### 战役 Q：Quality board acceptance（真机验收还债）★ 与 P 并行
**为什么**：260 轮积累的全部「pending board」项是项目最大的可信度负债；用户手上有板子（2.16）。
- **Q1**：建「board acceptance 台账」（docs/board-acceptance.md）——把 roadmap 里所有 pending board 项收编成 checklist（视觉色彩/触摸手感/功耗电流/WiFi 稳定性/OTA 端到端/音频输出/TF/录音/ light sleep 电流/IMU 方向），每项标注验证方法与预期值
- **Q2**：台账逐项执行——每项「跑一遍+拍照/录屏+数字记录」，结果写回台账（PASS/FAIL/调参后 PASS）；FAIL 项转化为修复轮
- **Q3**：OTA/USB 从手机 app 推真机板的端到端实测（r236-r238 的手机部署链路真机验证，含 USB ACK 问题复测）
- **Q4**：真机功耗画像——light sleep 电流、WiFi 常开电流、屏幕常亮电流（AXP2101 可测），产出续航估算表
- **DoD**：台账 ≥90% 项有真机数据；「已实现但未真机验证」这类措辞从 README/官网退场
- 预估 4-6 轮（需要板子在用户手里联调）；**无前置依赖，随时可开**

### 战役 R：Repository store（应用商店闭环）
**为什么**：79 个 app 只活在 playground 和 APK assets 里；「装新 app」目前是开发者行为不是用户行为。
- **R1**：app registry 格式定稿（manifest v2：id/版本/图标/截图/描述/兼容板型/签名 hash）
- **R2**：固件端 app manager 升级——列表/安装/卸载/启动/默认 app 设置（现有 launcher_grid 基础上补商店语义）
- **R3**：手机 app 变商店——浏览 registry、一键 OTA 推到板子（r236 链路复用）、安装进度与管理
- **R4**：registry 托管——GitHub Pages 静态 JSON（零服务器），或仓库 Releases
- **DoD**：手机上刷一个新 app 到板子，全程 <30s 不接电脑
- 预估 5-8 轮；依赖 Q3（OTA 真机验证）

### 战役 S：Second board（第二板型，Platform 支柱）
**为什么**：Board abstraction 是 M5 唯一未启动项；1.75C 板评估已完成（references/board-175c 备妥），r227-r231 已做 466 适配。「支持第二块板」是生态宣言。
- **S1**：1.75C profile（466×466/引脚表/32MB flash 分区）+ 板级驱动接入（CO5300 同驱动低风险；CST9217 触摸从 CST9220 派生）
- **S2**：CI 多板矩阵 + 双板固件 Release
- **S3**：84 examples 在 466 板上的回归（r227-r231 适配的真机验证）
- **DoD**：同一份 app 源码在 2.16 与 1.75C 上都能跑，CI 双板绿
- 预估 4-6 轮；**前置依赖：购入 1.75C 板（~100 元）**

### 战役 T：Tooling finish（M4 收官）
- **T1**：`lume dev` 手机替代——手机 app 已能 deploy，补「手机看板子串口日志」（OTA 通道或 USB CDC，r258 USB CDC 加固已打基础）→ 手机成为完整开发终端
- **T2**：`lume screenshot` 手机版（r258 device --scan 已有 CLI 能力）
- **T3**：WiFi OTA 端到端真机验收后勾掉 M4 该项；Host simulator（SDL backend）评估后明确做/不做并写结论
- **DoD**：M4 三项 checkbox 有明确勾/关状态
- 预估 3-5 轮；依赖 Q（真机）

### 战役 U：Content（内容与传播，穿插进行）
- **U1**：公众号稿——「Lume 手机部署终端」实战篇（r235-r245 战役素材已足）
- **U2**：语音助手成品演示视频（P 完成后）
- **U3**：awesome-esp32 社区提交（Q 完成后可信度足）

## 散点活池（定时轮无战役可认领时按序自取）

优先级从高到低（此清单由主控维护，做完划掉）：
1. **CI scan 门禁 dashboard ROI 重标定**（r233 改布局后失效，一次性小刀）
2. Rendering backlog 剩余项评估（#4 大 draw buffer 被内存卡着——写「明确不做」结论）
3. 84 examples 的 harness 覆盖缺口（r227 后新增 app 的断言补齐检查）
4. KNOWN-SIMPLIFICATIONS 周期性复审（过期登记清理）
5. website API 文档与 lume.d.ts 同步校验（例行）
6. playground 新 app 内容补位（复刻生态 P1 未落地项：流体粒子 SPH 正式版、全屏卷轴完整版——需先 spike）

## 节奏建议

- **每轮开工前**：定时轮先查「当前战役」的下一项；战役间隙按散点池自取
- **用户输入点**：战役 P 需拍板协议方向+凭证；战役 S 需买板；其余可全自动
- **Phase 2 完成定义**：三支柱 Product/Platform/Proof 各有至少一场战役 DoD 达成 → 进入 Phase 3（商业化/社区运营/硬件量产评估）另议

## 与既有 roadmap 节的关系

- 本节**不修改** M1-M5 checkbox 与 Rendering backlog（那些的事实源地位不变）
- 战役与既有节的关系：P ⊂ 语音助手路线（执行其 D/E 刀）；Q ⊃ 全部 pending board 项（收编成台账）；S = M5 Board abstraction；T = M4 收官；R 是新增
- 冲突时以本节战役优先级为准（本节是 Phase 2 的执行序）
