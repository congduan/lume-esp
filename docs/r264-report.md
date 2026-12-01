# r264 报告：`lume create` 脚手架升级 + README「第一个 app 十分钟教程」（战役 N1）

> 实施说明：本轮由 CodeBuddy（hy4free）引擎执行，引擎完成全部实施与验证后提前退出，
> `docs/r264-report.md` 未及产出，由主控按 worktree 半成品 + `artifacts/r264/` 原始输出补写。
> 所有验证输出均为引擎实跑留档，非主控复述。

## 交付内容

### 1. `lume create` 脚手架升级（tools/lume/create.js +146 行）

新脚手架从 4 文件（app.js/tsconfig/.gitignore/package.json）升级为 5 文件：

- **`app.ts` 成为默认入口**（决策点落地：esbuild 对 `.ts` 入口零额外配置即可工作，
  故采用单入口 app.ts，不保留 app.js 双入口）。模板从 18 行 counter 升级为
  typed signal 驱动的多组件联动示例（taps → doubled 派生 + 2 按钮 + flex 居中布局，<40 行，纯 ASCII）。
- **脚手架内 `README.md`**：教接下来做什么——check/sim/dev/deploy、类型从哪来
  （repo checkout 的 `runtime/types/lume.d.ts`，经 tsconfig include 引入）。
- **`package.json`**：scripts 补 `check`（指向 repo 的 lume.js check --no-emu），
  `sim` 入口改 `app.ts`，`lume.entry = "app.ts"`；路径动态解析 repoRoot，Windows 反斜杠归一。
- **`tsconfig.json`**：strict + skipLibCheck，include 覆盖 `app.ts` 与 repo 的 `lume.d.ts`。

### 2. README 十分钟教程（README.md +75 行 / README.zh-CN.md +59 行）

两版各新增「Your first app in 10 minutes / 十分钟写出第一个 app」一节，插在 Quick Start 之前：
0-2 分钟装工具 → 2-4 分钟 create + 认识脚手架 → 4-7 分钟 check + sim 浏览器看效果 →
7-10 分钟改一行看热载 → 接下来（deploy / React 映射 / agent 模板 / Playground）。
无板路径为主线，dev/deploy 标注「需要已烧录 Lume 固件的板子」；不宣称真机效果；
引用既有文档（build.md / for-react-devs.md / agent-guide.md / agent-prompts.md）不重复展开。

### 3. 测试锚点同步 + 守卫 allowlist

- `tools/lume/lume.test.js:208` 锚点更新：断言 5 文件清单、entry=app.ts、
  check script、tsconfig include 结构、bundle 含 `Taps:`。
- 16 个 `tests/*.js` 的 R166_ALLOWED 守卫 allowlist 各补 1 条目
  `tools/lume/create.js`（纯 CLI tooling，先例格式）——create.js 是本轮合法改动面，
  不加会被 128 个 harness 的 git-changed 守卫误报。

## 决策点与实证记录

| 决策 | 实证结论 |
|---|---|
| TS 单入口 vs 双入口 | esbuild 直接吃 `.ts` 入口，`check --no-emu` PASS（bundle 402 bytes）→ 单入口 app.ts |
| editor 类型提示 | tsconfig include repo 的 lume.d.ts + skipLibCheck；`tsc --noEmit`（global tsc 6.0.3）EXIT=0 |
| sim 热载行为 | sim.js 监视入口文件，改 `'Taps:'`→`'Clicks:'` 后 generation 1→2 / 4→5，标签更新 |

## 验证（artifacts/r264/ 原始输出）

1. **新脚手架全链路**：`create /tmp/r264-smoke` EXIT=0 → `check --no-emu`
   `[PASS] bundle 402 bytes` → `RESULT: PASS (4 steps, 0 failed; exit 0)`；`npm run check` 同绿
2. **sim 探活**：`npm run sim` 启动，`HTTP_ROOT=200`，`/messages` 返回 27 条 UI 消息，
   热载 generation 1→2、标签 `["Clicks: 0","Doubled: 0"]`
3. **npm test --prefix tools/lume**：90 tests，89 pass / 0 fail / 1 skip（qjsc 环境依赖），EXIT=0
4. **全量回归**：`for t in tests/*.js; do node $t || echo FAIL; done` → `TOTAL=128 FAILS=0`
5. **check_website.py**：PASS（API 176 entries，missing/invented/duplicates 均 none）
6. **教程命令逐条实跑**：`artifacts/r264/tutorial-commands.log`——npm ci → create hello →
   npm run check PASS → sim HTTP 200 + 热载 generation 4→5；dev/deploy 标注 NOT RUN（无板）
7. **零固件改动**：`git diff origin/main --stat -- firmware/ runtime/` 为空（无需 idf.py build）

## 已知边界

- 模拟器热载后浏览器页面需手动刷新（sim.js 现行为，教程如实写「refresh the page」）；
  自动 push-to-browser 属 simulator 增强，本轮不修（简报红线：simulator bug 只记录）。
- 教程中 dev/deploy 路径未在无板环境实跑，文档已如实标注。
- `hello` smoke 目录残留在 worktree（untracked），未入库。
