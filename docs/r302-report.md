# r302 战报：lume.anim 颜色（bg）属性 + mobile_motion 精确混色迁移

基线 `origin/main` `8f2380bd`（r301）。开工 `git fetch origin`，`HEAD..origin/main` 为空、无撞车；全程主仓 `main`，无 429。完成后按逻辑分 commit，**不 push**。

## 总览

| 项 | 实现 | 验证 |
|---|---|---|
| ON 动画 FSM | `LUME_ATTR_BG_COLOR` 走独立逐通道插值路径，沿用既有 Q16 easing / 64 槽表 / completion token | 宿主 C 测：中点逐字节 `mmBlendHex` 一致 + cancel + in-flight 采样 |
| ON 渲染桥 | `apply_animate` 放行 bg；`anim_current_value` 读节点 `bg_hex`；不触发 opacity opt-in | 四锚点 0/230,400；esp32sim 探针 completion token + 终帧色值 |
| OFF/LVGL | 动画槽 5→6，bg 可动画 / 可取消 / token 一致 | 源码对称；默认 SDKCONFIG 为 ON，OFF 未做 on-device 验证 |
| JS/类型 | `lume.anim.Attr` 增加 `'bg'`，0xRRGGBB 整数校验；`lume.d.ts` 同步 | `gen_api_docs.py --check` 绿 |
| mobile_motion | r301 预着色深青层 opacity 近似 → 真实 bg 渐变；涟漪两个 View 加逐帧色值插值 | 改前/后 `lume check` 均 PASS；harness 断言 3 个 bg ANIMATE op |

## 1. 实证结论（动手前）

- `firmware/components/lume-ui-bridge/lume_render_anim.h:18-22`：每槽 `int32_t from/to` 单值，Q16 easing（`lume_render_anim_ease_q16`），`lume_render_anim_eval` 用 `+32768>>16` 取整；`sample()` / `step()` 原本只调标量 eval。
- `lume_render_output.c:1080-1103`（改前）：`apply_animate` attr 白名单只有 x/y/width/height/opacity；`anim_current_value`（`lume_render_output.c:1058`）无 BG 分支；`apply_attr` 的 `continuous` 集合不含 BG，`opacity_render` 只在 `m->attr == LUME_ATTR_OPACITY` 时置位。
- `prelude.js:534-568`（改前）：`__animAttr` 只收 5 个 attr；opacity 走 0..1→255 缩放，`__animTo` 不检查色值位宽。
- `lume_ui_bridge.c:298-381`：OFF/LVGL **确有** anim 面（`ANIM_ATTRS=5` 槽 + LVGL path + token），因此按简报要求对称扩到 6 槽，而不是照搬 r300「ON-only」先例。
- `lume_engine.c:1475-1526`：`js_animate` / `js_animate_cancel` 也有 attr 白名单，必须同步放行 BG，否则 `attr=1` 会被 RangeError 挡在 JS→C 边界。
- `examples/mobile_motion/app.js:115-124`：`mmBlendHex(c0,c1,a)` 为逐通道 `(c1*a + c0*(256-a) + 128) >> 8`，a∈[0,256]。

**插值方案取舍**：anim 表 value 是单个 int32，最省事的做法是把 `0xRRGGBB` 打包后做标量线性插值，但它会跨通道进位——`0xFF0000 → 0x000000` 在 t=0.5 得 `0x7F8000`，而 `mmBlendHex` 得 `0x800000`（R 差 1）。因此选择**保持表布局不变、按 attr 分派逐通道插值**：新增 `lume_render_anim_eval_color`（`lume_render_anim.h:110`）复用同一 Q16 曲线与取整，R/G/B 各自 `(f*(65536-e) + d*e + 32768) >> 16`；线性段在 `e = a*256` 时与 `mmBlendHex` 逐字节恒等。`sample()` / `step()` 改走 `lume_render_anim_eval_attr`（`lume_render_anim.h:128`），numeric attr 行为完全不变。

## 2. 实现面

- `lume_render_anim.h`：新增 `eval_color` / `eval_attr`、本地 wire 常量 `LUME_RENDER_ANIM_ATTR_BG_COLOR=1`（宿主测 `_Static_assert` 对齐 `LUME_ATTR_BG_COLOR`）。
- `lume_render_output.c:74,862-864,1074,1086`：`out_node_t` 增加 `uint32_t bg_hex` 记录精确 24 位值（RGB565 `o->bg` 会丢低位，不适合做插值起点）；BG case 写入；`anim_current_value` 读它；`apply_animate` 放行。**没有**把 BG 加进 `continuous`/opt-in 集合，也没有置 `opacity_render`。
- `lume_ui_bridge.c:300-380,579`：OFF 槽扩到 6；`anim_exec` case 5 写 `lv_obj_set_style_bg_color` + `bg_opa=COVER`；`from` 缺省取 `lv_color_to_u32(lv_obj_get_style_bg_color(...)) & 0xFFFFFF`。
- `lume_engine.c:1487-1499,1514-1522`：两个 native 门控放行 BG 并校验 0..0xFFFFFF。
- `prelude.js:534-561`：新增 `bg` attr；`__animColor` 校验非整数/负数/≥2^24 全 throw；`from=0` 保持为合法显式起点（null 才代表缺省）。
- `runtime/types/lume.d.ts:588-601`：`Attr` 联合类型加 `'bg'`，注释说明 0xRRGGBB 与插值口径。
- `tests/lib/prelude_runner.js:34-40`：历史 app guard 的 prelude sha256 按 r186/r204/r221/r257 先例 re-pin 到新值（`9131e656…`）。

## 3. mobile_motion 迁移

- `examples/mobile_motion/app.js:843-848`：新增常量，`MM_PRESS_BG = mmBlendHex(0x40D8B0, 0x117B69, 141) = 0x26A589`，即 r301 那个 0.55 深青层近似的精确目标。
- `app.js:894,923`：按压改为 `nativeBtn` 的 bg 动画 `0x40D8B0 → 0x26A589`（120ms ease-out）；释放时 bg 回到基色并把 release token 挂在该动画上。删除 `nativeBtnDeep` View 与它的两条 opacity 动画；`pressCancelAll` 的 attr 列表加 `'bg'`。
- `app.js:904-914`：涟漪外环 `0xF2F7FB → 0xFFD78E`（320ms）、内环 `0xFFD78E → 0xFFB347`（280ms）逐帧色值插值，半径/透明度动画保持；双环同心结构保留。
- `tests/mobile_motion.js:170-181`：断言 PRESS 恰好发出 3 个 `attr=1` 的 bg ANIMATE op，并逐端点断言 0xRRGGBB 值；PRESS animate 总数 16→18。
- 镜像级联：`node tools/playground/build.mjs` 重生成 `website/playground/{apps,sources}/mobile_motion.js`、`sources/mobile_motion.js`、`prelude.js`（原始输出 `artifacts/r302/playground-build.txt`）。

### 改前 / 改后 `lume check`（原始输出）

改前 `artifacts/r302/check-mobile-motion-before.txt`：bundle 16,849 B；`[PASS] eval 2x`；perf fps 12 / render avg 11.0 ms / max 17.1 ms / eval avg 37.8 ms；`RESULT: PASS (4 steps, 0 failed; exit 0)`。

改后 `artifacts/r302/check-mobile-motion-after.txt`：bundle 17,026 B（+177 B）；`[PASS] eval 2x`；perf fps 12 / render avg 11.0 ms / max 17.0 ms / eval avg 38.5 ms；`RESULT: PASS (4 steps, 0 failed; exit 0)`。

## 4. 验证证据（全部原始输出在 `artifacts/r302/`）

1. **宿主 harness**：`tests/r302_anim_bg.js` 编译并运行 C FSM harness + prelude 门控断言；中点逐字节 `0x808080 / 0x5F81A3 / 0x800000`、三种 easing、取消、in-flight from、非法值 throw、from=0、opacity 缩放回归全绿。全量 `for t in tests/*.js; do node $t || echo "FAIL $t"; done`：142 个文件、**0 FAIL**（`js-sweep.txt`，1885 行 PASS）。中途 5 个级联 FAIL（`animation_mapping.js` 的「bg 必须 throw」旧契约；4 个历史 app 的 prelude hash guard）已按新契约 re-pin 后归零。
2. **CLI 单测**：`npm test --prefix tools/lume` → 90/90 pass，0 fail（`npm-test.txt`）。
3. **esp32sim 探针**：`artifacts/r302/anim_probe/`（`app.js` + `emu/`）。`serial.log` 原始行：`I (5908) lume-engine: js: R302 PROBE bg start ...` → `I (6712) ... R302 PROBE bg COMPLETE token fired`，证明帧真实推进；`emu/pixel-assert.txt`：终帧中心像素 `(32,165,139)`，目标 `0x26A589` 经固件 `rgb565()` 截断为 `0x2531`，565→888 期望 `(32,164,136)`，量化容差 ±4 内 PASS（且非起始黑）。
4. **四锚点 bit-exact**：`bit-exact-anchors.csv` / `bit-exact-output.txt`，counter / dashboard / watchface / launcher_grid 各 **0 / 230,400**。bg 是显式动画，静态路径零影响。
5. **固件构建 / size**：钦定 wrapper `idf.py build` EXIT=0（`build.txt`）；`idf.py size`（`size.txt`）：Flash Code **1,805,956 B**（r301 1,804,740，+1,216）、Flash Data 614,356 B（+400）、DIRAM 172,379 B（±0）、IRAM **16,384 / 16,384 Remain 0**（硬线未破，同 r301）、RTC FAST 72 B、Total image **2,561,443 B**（r301 2,559,827，+1,616）。增量与改动面相称，未借此宣称任何性能收益。
6. **API 文档**：`python3 scripts/gen_api_docs.py` 写回后 `python3 scripts/gen_api_docs.py --check` → `api.html is up to date with lume.d.ts (177 entries)`；`scripts/check_website.py` 全绿（`gen-api-docs.txt`）。

## 未达成 / 缺口（登记后续）

1. **OFF/LVGL 的插值口径不同**：OFF 路径用 LVGL 原生标量动画打包 `0xRRGGBB`，中间帧可能有通道进位；逐通道 `mmBlendHex` 精确等价是 ON 路径保证（宿主 C 测 + esp32sim 探针）。默认 SDKCONFIG 为 ON，OFF 路径未做 on-device 验证。
2. **涟漪径向渐变不可完全表达**：`bg` 是节点级属性，同心双环的「空间上白外环→黄内环」不能用单个 View 的色值动画表达。本轮让两个环各自做逐帧色值漂移并保持双环结构；真正的径向渐变仍 defer（需 gradient/shader attr）。
3. 显式 `setAttr(bg)` 发生在 bg 动画进行中时不会取消该动画（沿用 r300 对非 continuous attr 的语义）；当前 app 不触发此路径。
4. `gen_api_docs.py` 只索引 namespace 函数，`lume.anim.Attr` 联合类型新增 `'bg'` 不产生 `website/api.html` diff；类型契约在 `lume.d.ts`，--check 绿。
5. 真机验收（面板色彩、触摸、电流、RF）仍未进行；esp32sim 仅建模时序/内存/竞争，PNG 色值受 RGB565 量化（±4/255）影响。

## 证据索引

- `artifacts/r302/check-mobile-motion-before.txt`、`check-mobile-motion-after.txt`
- `artifacts/r302/js-sweep.txt`、`npm-test.txt`、`playground-build.txt`
- `artifacts/r302/anim_probe/`（`app.js`、`emu/serial.log`、`emu/tft.png`、`emu/pixel-assert.txt`、`emu/run.log`）
- `artifacts/r302/anchors/`、`bit-exact-anchors.csv`、`bit-exact-output.txt`、`anchors-capture.txt`
- `artifacts/r302/build.txt`、`size.txt`、`gen-api-docs.txt`
