# r352 — 小屏 UI 规范：基于官方真实设计稿，而非文字猜测

## Why this slice

用户明确要求：参考**有真实设计稿/UI 设计图**的现成规范，而不是文字版规范
或凭自己猜测。本轮不再从"原则文字"推导数值，而是下载官方设计稿配图、
用 vision 从图上量出具体比例，再写规范。

## 一手来源（全部是官方真实设计稿图片，非文字规范）

| 编号 | 来源 | URL | 形态 |
|---|---|---|---|
| G1 | Google 官方 Wear OS《design for critical tasks》设计稿 | https://developer.android.com/static/wear/images/design/design-for-critical-tasks.png | 两张真实手表界面（Google Pay 卡片 / 音乐播放） |
| G2 | Google 官方 Wear OS《optimize for wrist》设计稿 | https://developer.android.com/static/wear/images/design/optimize-for-wrist-m2-5.png | 两张真实手表界面（通勤卡片 / 计时预设） |
| A1 | Apple 官方《Designing for watchOS》docc 全文 | https://developer.apple.com/tutorials/data/design/human-interface-guidelines/designing-for-watchos.json | 官方原文（原则层） |
| M1 | Material Design 3 数值表（m3.material.io 官方规范转录） | `ui-design-father-skill/references/styles/google-android.md` | dp/sp 数值表 |
| W1 | WCAG 2.1 AA | — | 对比度 ≥4.5:1 / 大字 ≥3:1 |

G1/G2 配图已存 `docs/assets/wearos-*.png`（随仓库保留，设计稿可复验）。

## 从真实设计稿量出的关键比例（vision 实测，相对表盘直径 D）

| 规则 | 设计稿实测 | Lume 480 换算 | 来源 |
|---|---:|---:|---|
| 主卡片 | 0.59D×0.47D（G1）/ 0.78D×0.25D（G2） | 283×226 / 374×120 | G1/G2 |
| 大按钮 / 底部药丸 | 圆按钮 0.20D、药丸 0.25D×0.15D | 96 圆 / 120×72 | G2 |
| 主标题 / 副文字 / 标签 | 31sp / 23sp / 14sp ≈ 0.069/0.050/0.031D | 32–36 / 24 / 14 | G1 |
| 内容安全边距 | 0.07D–0.16D | 34–77（方屏取 44） | G1/G2 |
| 拇指操作区 | 0.75D–0.90D | 底部 20% | G2 |
| 防误触净距 | 0.10D | 48 | G2 |
| 字号层级 | 2–3 级 | ≤3（密集型可放宽，但需语义清晰） | G1 |
| 网格 | 8dp | 8 的倍数 | G2/M1 |
| 状态表达 | 分页点/描边实心/压暗，图形化 | 不用文字长句 | G1 |

完整规范：`docs/WEARABLE-UI-SPEC.md`。

## 可信审计基线（重要：纠正一次误报）

初版 `wearable-spec-audit.js` 用 `runApp` 的节点树统计，报出 28/101 app
字号层级 >3。**这是误报**——node tree 混入了 shell 组件（StatusBar /
Keyboard 等内部字号），例如 settings 源码只声明 12/16/20 三级，却被报 8 级。

修正为**源码级审计**（只数 app 自己写的 `fontSize:`），真实基线：

```
Wearable-UI-SPEC audit: 111 apps
  font-size levels > 3 (G1):      2 apps   (watchface 4 级 14/20/32/48,
                                            text_field_demo 4 级 14/16/18/24)
  padding < 8px (G1/G2 grid):     1 app
```

两个 4 级 app 都是合理场景（表盘/表单），不构成违规。
**结论：现有 app 在可量化的尺寸/字号维度已基本符合官方规范。**

## vision 对照揭示的真正问题：语义层，不是尺寸层

用官方设计稿（G1/G2：一眼可读、状态图形化、少文字、结论先行）对照
`adc_meter` 真实渲染截图（`artifacts/r302/anchors/adc_meter`，vision 实测），
发现的问题全部是**语义/信息架构**层，无法用数值门禁捕捉：

- 错误信息 `err -3` 重复三次，主值用白色、胶囊用红色，语义自相矛盾
- 错误状态下仍显示单位 `mV`、量程、高饱和绿色"有效"趋势线 → 误导
- 字号层级按空间分配而非语义重要性分配（`mV` 与页面标题同大）
- 次级文字/网格对比度不足（户外手表屏不可读）
- 按钮 `PIN`/`ATTEN` 与页脚 `GPIO 3 ATT 0` 语义归属不清

这解释了为什么"统一优化"不能靠改数字 token 完成：现有 token 已经够用，
真正需要的是**逐 app 的设计审查**（状态机驱动、结论先行、状态图形化）。

## 交付物

- `docs/WEARABLE-UI-SPEC.md` — 带真实设计稿出处的规范（每条标注 G1/G2/A1/M1/W1）
- `docs/assets/wearos-design-critical-tasks.png` / `wearos-optimize-wrist.png` — 设计稿留档
- `tests/wearable-spec-audit.js` — 源码级门禁，可重跑（exit 0，全绿）
- 本报告

## 下一步（需用户拍板）

"全部 app 统一优化"在可量化维度已无大规模违规可改；继续全量套用数值规则
反而会破坏 watchface/settings 等合理设计。建议方向：

1. **逐 app 语义审查**：按 DESIGN-TOKENS.md §3.1「状态机驱动按钮」+ 本规范
   G1「状态图形化、结论先行」，优先修 adc_meter 这类语义混乱的 app；
2. **vision 批量巡检**：对 101 app 逐张真实渲染截图做六维 + 三问审查，
   产出问题清单，再按优先级逐轮修；
3. 若用户要的是视觉风格彻底统一（而非语义质量），需先定义统一的视觉
   语言（配色/圆角/字体角色），这是一次性架构决策，不应逐 app 试错。

On-device acceptance 仍 deferred（真机视觉/触控未验收）。
