# r300 战报：搭建期提交抑制、ON 动画、调度、字形缓存与可选插值

> 基线：`origin/main` 的 r299 `e2d6be6`（开工 `git fetch origin`；main 工作树干净）。本轮均为主机/esp32sim 验证；未上真机。原始输出在 `artifacts/r300/`。

## 实现与实测

| 项 | 实现 | 验证结果 |
|---|---|---|
| P0 | RESET 到 FIRSTFRAME 抑制光栅提交，队列照常 drain；2ms 排水，2s 超时兜底。ON 的 FIRSTFRAME 在过渡开关关闭时仍发送。 | 120 节点搭建探针 120/120 色块完整，`ui queue full` 0；状态机宿主测通过。r299 同配置启动时延对照见下。 |
| P1 | ON 消费 ANIMATE/CANCEL；64 槽无 malloc 动画表、四条 easing、当前值采样、completion token；x/y/width/height/opacity 逐帧更新。opacity 光栅在显式动画后启用。 | 曲线、取消、重入和 token 宿主测通过；esp32sim 探针两条 onComplete 均触发，终帧目标红色像素正确。静态 `style.opacity` 默认仍保持旧 ON 输出。 |
| P3 | 队列通知按 0→1 边沿合并；ON 渲染任务绑 core0，JS 已确认绑 core1。 | 宿主突发 470 post→12 wake（-97.4%）；四锚点 bit-exact。时延对照见下。 |
| P4 | 64 槽、16 KiB 静态 decoded glyph 覆盖率 LRU；字体切换清空，>256px glyph 直解。 | 宿主逐字节一致，38,000 次 blit 中 37,981 hit / 19 miss；同机直解 1,493.3→缓存 2,892.8 glyphs/ms（1.94×）；四锚点 bit-exact。 |
| P2 | `lume.render.interpolation(ms)` 显式启用，RESET 后默认 0；连续数值 attr 由当前渲染值插到目标；16ms 渲染周期，选用 app 的 JS poll 缩到 5ms。 | 400ms x 探针：同一时刻默认 x=200，opt-in x=167，稍后 x=200。84 app `--no-emu` 84/84；四锚点默认路径 bit-exact。 |

### P2 invaders 帧间隔：未满足“无周期顿挫”

| 20ms tick 副本 | 稳态 M3 帧数 | 平均间隔 | 方差 | p95 |
|---|---:|---:|---:|---:|
| 默认 33ms 渲染 | 143 | 33.335ms | 0.066ms² | 33.488ms |
| opt-in 16ms 渲染 + 5ms JS poll | 178 | 20.145ms | 45.526ms² | 33.338ms |

采样窗口为模拟时间 ≥3.4s、排除过渡帧；原始日志与计算结果在 `artifacts/r300/invaders_20ms/`、`artifacts/r300/invaders-jitter.csv`。opt-in 让平均间隔缩短，但帧在约 16.7/33.3ms 间交替，方差变大。invaders 是单 Canvas 逐帧绘制，数值 node attr 插值无法补出中间游戏画面；本项留待 Canvas/游戏专门方案，不能宣称已经丝滑。

## bit-exact 与回归

`artifacts/r300/bit-exact-anchors.csv`：P0 counter + P1/P3/P4/P2 四锚点，共 17 行，均为 0/230,400 像素差异（r299 ON 对照）。P1 早期将静态 opacity 全面生效时，launcher_grid 有 3,206 个文字像素变化；改为显式动画 opt-in 后复验 0 差异。

- C sweep：13/13 rc=0（主控复跑，`scripts/r290_c_sweep.sh`）。
- JS host sweep：141/141，0 FAIL（主控复跑）。
- CLI npm：90/90。
- `lume check` ×2：counter/dashboard 均 PASS（主控复跑）。
- OFF 基线：主控 sha256 复核与 r296 基线一致（接管收口时 OFF 未被改动）。

## ON size（`idf.py size`）

| Flash Code | Flash Data | DIRAM | IRAM | RTC FAST | Image |
|---:|---:|---:|---:|---:|---:|
| 1,804,696 B | 613,908 B | 172,379 B | 16,384 B | 72 B | 2,559,735 B |

原始输出：`artifacts/r300/regression/size-on.txt`。最终补丁的数值如变化，以最终构建为准。

## 与 r299 协调、未完成验收

开工时 r299 已在 `origin/main` 提交 `e2d6be6`，主仓没有未提交 M 文件；`pgrep` 的命中是转发脚本与本任务命令行。未覆盖 r299 未提交源码；独立 r299 基线 worktree 仅用于只读对照构建。本轮按 P0/P1/P3/P4/P2 分别提交，子模块两个相应提交先于主仓 gitlink。

`mobile_motion` 的按压/涟漪/缩放仍使用 Canvas 与 signal+timer；本轮原生动画验证的是 retained node 探针，未完成该 Canvas 场景的等价迁移。aligned text 的 `line_width` 也未缓存（需布局失效协议）。屏幕观感、首帧实际触摸感受、TE、睡眠电流与真机时延均待接板。
