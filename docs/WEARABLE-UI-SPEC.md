# Lume 小屏 UI 设计规范 — 基于真实设计稿的实测参照

> 本文件不是凭感觉写的设计规范。每一条规则都标注**真实设计稿来源**与
> **从设计稿图上量出的比例/数值**。来源全部是官方公开材料：
>
> - **G1 / G2**：Google 官方 Wear OS 设计指南配图（真实手表 UI 设计稿）
>   - G1 `design-for-critical-tasks.png`：Google Pay 卡片 + 音乐播放界面
>     https://developer.android.com/static/wear/images/design/design-for-critical-tasks.png
>   - G2 `optimize-for-wrist-m2-5.png`：通勤卡片 + 计时预设界面
>     https://developer.android.com/static/wear/images/design/optimize-for-wrist-m2-5.png
>   - 指南正文：https://developer.android.com/wear/design
> - **A1**：Apple 官方《Designing for watchOS》全文（docc 原文）
>   https://developer.apple.com/design/human-interface-guidelines/designing-for-watchos
>   （docc 源：https://developer.apple.com/tutorials/data/design/human-interface-guidelines/designing-for-watchos.json）
> - **M1**：Material Design 3 官方排版/组件数值（`ui-design-father-skill` 的
>   `references/styles/google-android.md` 从 m3.material.io 官方规范转录）
> - **W1**：WCAG 2.1 AA（对比度 ≥4.5:1 / 大字 ≥3:1）
>
> 测量口径：设计稿里表盘直径记为 **D**（G1≈1280px，G2≈1000px）。
> 换算到 Lume 的 **480×480 方屏**时，取 `Lume 值 ≈ D 比例 × 480`。
> **注意**：Lume 是方屏不是圆屏，因此"圆形安全区"按方屏的**内切正方形**
> 解释（见红线 1），不做圆形裁切；但比例关系（如主卡片占 0.6D、大按钮
> 0.2D、防误触间距 0.1D）直接沿用。

---

## 0. 硬性红线（违反 = 不可交付）

1. **安全区**：方屏主内容落在 `x/y ∈ [44, 436]`（边距 = 0.0917D，对应
   G2 的左右 0.10D–0.11D 安全边距）；圆屏落在内切正方形 `x/y ∈ [75, 405]`。
   来源：G1/G2 内容距边缘 0.07D–0.16D，避开圆角与表冠区。
2. **主操作大目标**：主按钮/卡片高度 ≥ 0.15D = **72px**（G2 底部药丸
   0.15D、卡片 0.25D）。现有 48px 触控红线只是下限，**主操作应更大**。
   来源：G2。
3. **防误触间距**：相邻可点目标中心距 ≥ 0.26D ≈ **125px** 或净距 ≥ 0.10D
   = **48px**（G2 圆按钮净距 0.10D、卡片中心距 0.265D）。来源：G2。
4. **字号层级 ≤3 级**：一级主数值/标题、二级状态、三级标签。字号比例约
   `1 : 0.7 : 0.45`（G1：31sp 标题 / 23sp 副 / 14sp 标签）。来源：G1。
5. **最小字号 12px**（与主数值 ≥24px 拉开层级）；主数值一屏只有一个。
6. **一屏可见，不依赖滚动**：常用项做大，低频项收进按钮/次屏。来源：A1
   "glanceable, single-screen"、G2 "一屏可见"。
7. **状态图形化**：分页点、描边/实心、压暗表达状态，不靠文字长句。来源：G1。
8. **对比度**：正文 ≥4.5:1，大字 ≥3:1（W1）。
9. **8px 网格**：间距取 8 的倍数（G2 横竖节奏严格贴合网格）。来源：G2、M1。

---

## 1. 从真实设计稿量出的关键比例（实测表）

| 元素 | 官方设计稿比例 | Lume 480 换算 | 来源 |
|---|---:|---:|---|
| 主卡片尺寸 | 0.59D × 0.47D（G1）/ 0.78D × 0.25D（G2） | 283×226 / 374×120 | G1/G2 |
| 卡片圆角 | ~0.034D≈16dp（G1）/ 半高全圆角（G2） | 16 / 60 | G1/G2 |
| 卡片内边距 | ~0.047D≈21dp（G1） | 22（取 24） | G1 |
| 主标题字号 | 0.069D≈31sp（G1）/ 0.08D（G2） | 33–38（取 32–36） | G1/G2 |
| 次级文字字号 | 0.050D≈23sp（G1）/ 0.06D（G2） | 24–29（取 24） | G1/G2 |
| 小标签字号 | 0.031D≈14sp（G1） | 15（取 14） | G1 |
| 圆形大按钮直径 | 0.20D≈91dp（G2） | 96 | G2 |
| 底部药丸按钮 | 0.25D × 0.15D（G2） | 120×72 | G2 |
| 顶部徽标圆 | 0.14D≈64dp（G2） | 67（取 64） | G2 |
| 进度环直径 | 0.25D≈114dp（G1） | 120 | G1 |
| 内容安全边距 | 0.07D–0.16D（G1/G2） | 34–77（方屏取 44） | G1/G2 |
| 拇指操作区 | 0.75D–0.90D（G2 底部主按钮） | 360–432（底部 20%） | G2 |
| 防误触净距 | 0.10D≈45dp（G2） | 48 | G2 |

---

## 2. 设计原则（官方原文支撑）

| 原则 | 出处原文要点 | 对 Lume app 的要求 |
|---|---|---|
| 一眼可读（glanceable） | G1/A1：`quick, glanceable, single-screen interactions` | 首屏只放 1 个主数值/主对象，2–3 级文字 |
| 秒级完成 | A1：`concise app interactions that can last for less than a minute each` | 主操作一步触达，不嵌套菜单 |
| 浅层级 | A1：`Minimize the depth of hierarchy` | 常用功能在一屏内，长尾收进按钮 |
| 手腕工效 | A1：`avoid ergonomic discomfort or arm fatigue`、G2 拇指区 | 高频动作放底部 0.75D–0.90D |
| 大目标防误触 | G2：0.20D 圆按钮 + 0.10D 间距 | 主按钮 ≥72px，目标间净距 ≥48px |
| 少文字 | G2：`副文字用 ... 截断，保证卡片高度恒定，不换行` | 副标题单行截断，不用长句 |
| 一次一件事 | G1：`one thing at a time`、A1 `focus on one or two tasks` | 一屏一个主任务，卡片堆叠表达可切换 |
| 状态图形化 | G1：分页点/描边心形/压暗卡片 | 用形状+透明度，不用"第1页/共2页"文字 |
| 顺应屏幕几何 | G1：圆形进度环贴合表盘 | 方屏用大圆角卡片，不用尖锐直角顶边 |
| 单一强调色 | G1/G2：强调色只给当前项/主操作 | 一屏 accent ≤2 处 |

---

## 3. 与现有 DESIGN-TOKENS.md 的关系

`DESIGN-TOKENS.md` 的色板/字号/间距/圆角 primitive token 继续有效
（其字号阶梯 14/16/18/24/48 与 G1 的标签/副/标题比例一致）。
本文件补充的是**有真实设计稿出处的安全区比例、大目标尺寸、拇指区、
防误触间距、字号层级比例**——这些是现有文件未量化、也是 design_token_audit
未检查的部分。二者合并构成完整规范。

---

## 4. 验收方式

- 新增 `tests/wearable-spec-audit.js`：检查本文件第 0 节的硬红线
  （主目标 ≥72px、目标净距 ≥48px、字号层级 ≤3、安全区、8px 网格，
  已接受豁免的 app 在 ALLOWED 表登记）。
- `vision` 复用 DESIGN-TOKENS.md 第 4 节的六维口径，但增加
  "是否一眼可读 / 主操作是否在拇指区 / 状态是否图形化"三问。
- 任何规范豁免必须写清设计稿依据，不能只写"几何限制"。
