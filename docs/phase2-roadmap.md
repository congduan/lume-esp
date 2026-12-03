# Lume Phase 2 路线图（2026-12 规划，2026-12-02 用户定调修订：战略目标升级）

> **北极星（2026-12-02 用户定调）：Lume 的目标 = 成为「用前端技术开发嵌入式 / ESP32 应用」的最佳选择。**
> 不是「又一个 ESP32 JS 方案」，而是**该领域的 default answer**——开发者想用 JS/TS 写 ESP32 应用时，第一个想到、搜到、推荐的都是 Lume。
> 本节是 Phase 2 的**战略层规划**。M1-M5 里程碑定义与既有 checkbox 状态不变；本节只回答三个问题：项目终局长什么样、接下来几个季度做哪些主题战役、定时轮没有战略任务时按什么顺序自取活。
> 排序原则：**主题战役（theme campaign）> 散点小刀**。每场战役有明确「完成定义」（Definition of Done），定时轮认领时按 DoD 自查，不产生「为凑轮次而轮次」的修补。

## Phase 0 复盘（2026-11-04 ~ 12-01，现状快照）

- **引擎与基建**：M1-M3 代码完成；QuickJS+LVGL 栈、热更新三通道（USB/WiFi OTA/TF）、signals 声明式 UI、canvas AA/retained paths、MD3 手机伴侣 app（~/lume-app 十刀）、AX 工具链（mcp/context/examples/check）全落地。
  - **战役 K 终章注记（r274–r294 实施 / r295 文档化收口）**：可选自研渲染器（`CONFIG_LUME_RENDER_ENGINE=y`）已完成脱 LVGL 链接（r290：总镜像 -528 KB / -17.3%、DIRAM -101 KB / -41.1%）、原生 60 FPS 快照 crossfade（r291）、Y-X 带状非重叠脏区与遮挡剔除（r293）、光栅 ∥ GDMA 交错 + 3 槽异步 SPI2 环形队列与 TE 地基（r294，全屏重叠率 83–92%、Core 0 指令较 LVGL 缩减 1.67–2.28×，无过渡基线 1.94–2.66×、稳态 p95 最高 -90.8%、84 应用审计 65 个 ≥95% 且 15 个 `<90%` 全归因）。默认 OFF/LVGL 构建保留作回退直至四类延后 wire op 补齐；真机视觉/时序/功耗验收仍待接板（不改 M1–M5 checkbox）。详见 `docs/r287–r295-report.md`。
- **体量**：r1-r260（+260 轮）、84 examples、playground 79 apps、700 docs 报告、616 commits/周峰值。
- **结构性未完成**（所有「pending board」的共性）：**真机验收从未发生**。视觉/触摸/功耗/WiFi/OTA/音频全部只有宿主与仿真证据。
- **推进方式演化**：定时轮从「主控派单」演进到「多引擎并行+用户真机反馈闭环」，但**战略方向仍靠用户每次临时点名**——这正是本节要解决的。

## 北极星：成为「前端开发 ESP32 嵌入式」的最佳选择

**「最佳选择」的五个可检验标准**（每季度对照，不达标即调整战役优先级）：

1. **体验最好**：从 `npm i -g lume` 到看到第一个 app 跑在真机上，全程 <5 分钟、零 C 工具链、秒级热更新——竞品做不到的组合（MicroPython：REPL 式无声明 UI/无热更新分发；ESP-IDF：C 门槛；Toit：闭源/非 JS；JerryScript 裸机方案：无 UI 框架/无工具链）。**每个竞品短板 = Lume 的宣传点与测试用例**
2. **文档即教程**：5 分钟上手教程、对照表（「React 开发者 → Lume」概念映射：signal≈useState、View≈div+flex、lume.*≈原生模块）、常见任务食谱——前端开发者不需要任何嵌入式背景知识即可完成第一个项目
3. **生态有引力**：第三方开发者贡献过 app（不以主控轮次计）、app 商店有非主控内容、社区渠道（GitHub Discussions/QQ 群）有真实问答
4. **能力全覆盖**：前端开发者日常需要的硬件能力 100% 有 JS API（显示/触摸/网络/存储/音频/传感器/BLE/摄像头*/电池管理），且都有文档+示例+模拟器支持
5. **可用性被证明**：真机验收台账全绿、性能数字公开（帧率/内存/功耗）、CI 全绿是常态——「最佳」必须可验证不可自称

**反面清单（防止走偏）**：不做通用 JS 运行时（不跟 Node.js/Deno 比）；不做非 ESP32 芯片（RISC-V 移植等接板后再议）；不做 UI 设计器拖拽工具（声明式代码 + agent 生成才是路线）；不为功能数量牺牲帧率与内存红线。

## Phase 2 三支柱（对齐北极星）

1. **Product**（做成品）：语音助手完整闭环、应用商店（发现/安装/管理）、开箱体验——「外行 5 分钟感受到价值」
2. **Platform**（做生态）：第二块板子、社区开发者体验（agent 友好+人类友好双轨）、文档站升级为教程站——「同行愿意推荐」
3. **Proof**（做证据）：真机验收还清全部「pending board」债务——「已验证」与「已实现」画等号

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
**为什么**：260 轮积累的全部「pending board」项是项目最大的可信度负债；用户手上有板子（2.16）。「最佳选择」的声誉必须建立在真机证据上。
- **Q1**：建「board acceptance 台账」（docs/board-acceptance.md）——把 roadmap 里所有 pending board 项收编成 checklist（视觉色彩/触摸手感/功耗电流/WiFi 稳定性/OTA 端到端/音频输出/TF/录音/ light sleep 电流/IMU 方向），每项标注验证方法与预期值
  - 台账已建于 r265：`docs/board-acceptance.md`（82 项 / 14 类，含来源、验证方法、预期值/定标说明、状态与留空结果栏）；本行保留战役定义，逐项执行看 Q2
- **Q2**：台账逐项执行——每项「跑一遍+拍照/录屏+数字记录」，结果写回台账（PASS/FAIL/调参后 PASS）；FAIL 项转化为修复轮
- **Q3**：OTA/USB 从手机 app 推真机板的端到端实测（r236-r238 的手机部署链路真机验证，含 USB ACK 问题复测）
- **Q4**：真机功耗画像——light sleep 电流、WiFi 常开电流、屏幕常亮电流（AXP2101 可测），产出续航估算表
- **DoD**：台账 ≥90% 项有真机数据；「已实现但未真机验证」这类措辞从 README/官网退场
- 预估 4-6 轮（需要板子在用户手里联调）；**无前置依赖，随时可开**

### 战役 N：New developer experience（前端开发者上手体验）★ 北极星专属新增
**为什么**：定位是「前端开发者的 ESP32 最佳选择」，那决定性体验就是「一个纯前端开发者第一次接触 Lume」的全链路——这条链路现在没被产品化对待。
- **N1**：`lume create` 脚手架升级——模板带 TypeScript/热更新/模拟器三件套，README 从「项目结构」改写成「第一个 app 十分钟教程」
- **N2**：**React 开发者概念映射文档**（docs/for-react-devs.md）：signal↔useState、View+flex↔JSX+CSS、lume.system.setInterval↔useEffect、组件组合模式——逐条可运行的对照示例
- **N3**：**agent 友好包**（已有 lume mcp/context 基础上产品化）：「用 Cursor/Claude/Codex 写一个 Lume app」的官方 prompt 模板与 demo 视频——2026 年前端开发者的真实入口是 AI agent，这条通道是 Lume 相对传统 SDK 的**不对称优势**
- **N4**： playground 教程化——在线改代码即时看效果（编辑器与分享链接已在 r213/r214 可用），降低「没有板子也想试试」人群的门槛
  - lessons 已建于 r266：`website/playground/lessons.js`（4 课渐进教程 + en/zh 双语任务卡接入 editor tab；verify.mjs 新增逐课编译 check）；本行保留战役定义，逐课内容迭代看后续轮
- **N5**：竞品对照页——「Lume vs MicroPython vs ESP-IDF vs Toit」事实对照表（数据来自各官方文档，每项标来源），放进官网
  - 对照页已建于 r268：`website/compare.html`（6 维度 × 5 方案，19 条逐项来源，en/zh 双语 + 验收边界声明，站内入口已接入 index/faq/sitemap）；本行保留战役定义，内容更新看后续轮
- **DoD**：一个从没碰过嵌入式的前端开发者（或一个 AI agent），照文档 30 分钟内完成「环境装好→模拟器看到 app→真机跑起来」全流程且不求助；对照表与 agent 模板发布
- **DoD 实测 r272**：模拟器口径 2 分 30 秒完成，2 处文档断点已修复；完整 DoD **未达标/未验收**，真机跑起来仍 deferred to board bring-up（无板，未计入实测）。
- 预估 4-6 轮；无前置依赖，随时可开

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
   - 已收于 r269：`tools/lume/scan_specs.json` 的 `grid-bottom` ROI `[84,282,424,290]` → `[84,272,424,280]`（面板下沿从 290 移到 280）；`screenshot --scan 5 examples/dashboard` 5/5 PASS、speedometer 5/5 不回归。详见 `docs/r269-report.md`。
2. **layout_expectations.json 同步 r233/r235 后几何**（layout spec 停留在 c49eb96，10 个注册 app 中 9 个失效）
   - 已收于 r270：10 个注册 app 的 `lume check` layout R1-R7 全 PASS；counter/dashboard `EXIT=0`；CI scan 两条不回归；`check_layout.py` 无 bug 未改。详见 `docs/r270-report.md`。
3. Rendering backlog 剩余项评估（#4 大 draw buffer 被内存卡着——写「明确不做」结论）
   - 已收于 r271：正式结论 + 量化重启条件（逐途径可行/不可行/需实测）写入
     `docs/KNOWN-SIMPLIFICATIONS.md` r271 条，`roadmap.md` #4 加交叉引用；零固件改动。详见 `docs/r271-report.md`。
4. 84 examples 的 harness 覆盖缺口（r227 后新增 app 的断言补齐检查）
   - 已收于 r271：28 个无同名 harness 的 example 逐个读源码后分类（A=9 / B=19），
     新增 9 份真实行为断言 harness + 全量回归 0 FAIL；分类表与原始输出见 `docs/r271-report.md`、`artifacts/r271/`。
5. KNOWN-SIMPLIFICATIONS 周期性复审（过期登记清理）
   - 已收于 r281：全文 164 个 `##` 条目逐条实证分类（A=149 / B=11 / C=3 / D=1），B/C/D 逐条追加证据注记或修正、文件头加「r281 周期复审摘要」；C 类 1 条已触发并立项为下方散点池第 8 项（只立项不实施）。零代码改动。详见 `docs/r281-report.md`、`artifacts/r281/`。
6. website API 文档与 lume.d.ts 同步校验（例行）
7. playground 新 app 内容补位（复刻生态 P1 未落地项：流体粒子 SPH 正式版、全屏卷轴完整版——需先 spike）
8. 镜像零 diff 守卫 allowlist 收敛评估（r206 重启条件已触发，只立项不实施）
   - 来源：`docs/KNOWN-SIMPLIFICATIONS.md` r206 条「若再现第三次应评估把 14 份镜像收敛成共享模块（会改动 14 份 harness 结构，超出本轮授权面）」。r281 复审确认触发：r207/r245/r251/r252/r254/r257/r259/r264 已反复机械追加路径，当前 `grep -rl R166_ALLOWED tests/*.js` 为 20 份。
   - 待做（另起专刀）：评估把这 20 份 harness 复制的 `R166_ALLOWED` 收敛为共享模块；须改 harness 结构、跑全量回归并保持「零 diff / allowlist 语义不放宽」。本轮不动任何 harness。
   - 已收于 r284：20 份镜像收敛为 `tests/lib/r166_guard.js`（并集 58 条去重、逐条保留注释归属；BASE 逐文件保留不重钉）；实测 0 文件判定域被放宽、谓词逐字节等价，5 份漂移文件自动补齐且判定结果不变；全量 `tests/*.js` 0 FAIL / 1858 PASS（基线 1851 + 新自测 7），`npm test --prefix tools/lume` 90 pass，两例 `lume check --no-emu` 双 PASS，固件/工具/示例/网站零 diff。摸底表、取舍与原始输出见 `docs/r284-report.md`、`artifacts/r284/`。

## 节奏建议

- **战役优先序（对齐北极星）**：Q（证据地基）与 N（开发者体验）无前置依赖立即并行开跑；P 等用户拍板协议+凭证；R 跟在 Q3 后；S 等购板；T 跟在 Q 后
- **每轮开工前**：定时轮先查「当前战役」的下一项；战役间隙按散点池自取
- **用户输入点**：战役 P 需拍板协议方向+凭证；战役 S 需买板；其余可全自动
- **每季度对照北极星五标准**：逐条自评达标度，不达标项自动升为下一季度最高优先战役
- **Phase 2 完成定义**：三支柱 Product/Platform/Proof 各有至少一场战役 DoD 达成，且北极星五标准 ≥4 条达标 → 进入 Phase 3（商业化/社区运营/硬件量产评估）另议

## 与既有 roadmap 节的关系

- 本节**不修改** M1-M5 checkbox 与 Rendering backlog（那些的事实源地位不变）
- 战役与既有节的关系：P ⊂ 语音助手路线（执行其 D/E 刀）；Q ⊃ 全部 pending board 项（收编成台账）；N = 新增战役（北极星专属，README Mission 段的执行化）；S = M5 Board abstraction；T = M4 收官；R 是新增
- 冲突时以本节战役优先级为准（本节是 Phase 2 的执行序）；任何轮次产出若与北极星五标准无关，须自问「这刀该不该开」
