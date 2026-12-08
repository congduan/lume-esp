# r380 Report: Playground bundle freshness guard (`stale-check.mjs` + harness + CI gate；纯工具/测试层，零固件改动)

## §0 基线与开场实证（原始命令与输出）

```bash
git rev-parse HEAD && git status --short --untracked-files=no
```

```text
1202ffc26f8c4eaa7fb2d9d514364be795cfc1ce
```

基线 HEAD = `1202ffc2`（r379 已推送，origin/main == 1202ffc2）。磁盘水位见 §3，本轮零固件改动，未跑 `idf.py build`、未跑 esp32sim。

### 背景：为什么需要这道门

r377/r378/r379 连续三轮改 `examples/<app>/app.js` 后都必须手动跑 `node tools/playground/build.mjs` 重建 `website/playground/apps/*.js`，否则线上 playground 仍是旧 bundle，而**没有任何自动门会失败**——`lume check`、`tests/*.js`、`npm test` 全部直接读源码，不读 playground 产物。这是可被机械化消掉的返工风险。

### 现有实证（动手前核过）

- `tools/playground/build.mjs` 的 `manifestApps()` 导出 124 项手写清单，构建体在 `if (process.argv[1] === import.meta.url)` 分支内（无可复用 export 构建函数 → `--fix` 走 `execFileSync` 调 CLI）。
- `git log --oneline -- website/playground/apps | head` 每轮都有 `chore(rNNN): rebuild playground bundles`，证明这是高频人工步骤。

---

## §1 改动内容与算法

### 1.1 `tools/playground/stale-check.mjs`（新文件，commit `feat(r380)`）

纯只读判定脚本（`--fix` 除外）。导出 `checkStale` / `buildExpectedBundle` / `formatReport` / `hasViolations`，CLI 入口是薄壳。

**判定算法（内容为准，非 mtime）**：对每个 manifest app 用 esbuild `write: false` 在内存中构建期望 bundle，与磁盘 `website/playground/apps/<app>.js` **逐字节比较**：

- 产物不存在 → `missing`
- 内容不同 → `stale`
- 清单有、`examples/<app>/app.js` 已不存在 → `orphan`
- `examples/` 有、清单无 → `unlisted`（信息级，永不 fail）

**为何内容比较而非 mtime 预筛**（简报 §A.4 要求实证）：

1. `git checkout` / `rebase` / `stash pop` 刷新源码 mtime 但内容不变 → mtime 判定误报。
2. CI `actions/checkout` 按字典序写路径（`examples/` 先于 `website/`），bundle mtime ≥ 源码 mtime，纯 mtime 判定漏报。
3. 共享 import（`runtime/shell.js`、`examples/games/shared.js`）可改变 bundle 输出而不动 `app.js`。

因此直接做确定性内存构建 + 字节比较，mtime 完全不参与判定。

**输出格式**：
- 默认文本：逐条 `stale:` / `missing:` / `orphan:`，`unlisted (info): ...`，末尾 `<ok> ok, <n> stale, <n> missing, <n> orphan`；有违规 `exit 1`。
- `--json`：`{ total, ok, stale:[], missing:[], orphan:[], unlisted:[] }`，同样有违规 `exit 1`。
- `--fix`：调 `build.mjs` 重建后再判定。
- `--root <dir>`：便于 harness 用临时目录驱动。

### 1.2 `tests/r380_playground_fresh.js`（新 harness，commit `test(r380)`）

standalone CommonJS，18 用例全 PASS（见 §2.4）。全部在 `os.tmpdir()` 的合成仓库上驱动，**绝不写真实 `website/playground/`**。覆盖：exports、全 ok、missing、stale（旧内容不同）、旧 mtime 同内容不误报、CI checkout 序（bundle 更新但内容不同仍报 stale）、orphan、清单外归 unlisted、忽略 `_*`/非目录/无 app.js、共享 import 漂移、sources/ 镜像漂移、语法错误容错、缺失 apps 目录、manifest 缺失源、文本/`--json` 格式、CLI exit code + 只读不变量、`--fix`/`--help`/坏参数。

### 1.3 CI 接线（commit `ci(r380)`）+ 文档

- `.github/workflows/tests.yml`：新增 step `Playground bundle freshness (stale-check)`，`node tools/playground/stale-check.mjs`，`set -euo pipefail` 失败即红；输出 tee 到 `artifacts/ci/playground-freshness.log`。路径触发追加 `tools/playground/**`、`website/playground/**`（push + pull_request 两处）。**CI 不跑 `--fix`。**
- `docs/build.md`：新增 `### Playground bundle freshness guard` 段（命令 + 何时跑 + `--fix` + 内容比较原理）。

### 1.4 B 决策：不接入 `lume check`

按简报默认推荐，**不**把新鲜度检测塞进 `lume check`：`check` 已自带 esbuild bundle 有成本，且产物目录不总存在（`lume create` 的新 app 无 playground 注册），接入会增大耦合面并污染 121 个 CLI 单测语义。改由独立 `stale-check.mjs` + CI step 守护，`docs/build.md` 已写明。

### 1.5 提交拆分（全部本地 `main`，未推送）

- `feat(r380): add playground stale-check freshness guard`
- `test(r380): host harness for playground stale-check`
- `ci(r380): wire stale-check into host regression matrix`
- `docs(r380): build.md freshness guard note, report, roadmap, known-simplifications`

---

## §2 验证原始输出（纯宿主 + `--no-emu`，无真机验收）

### 1. `node tools/playground/stale-check.mjs`（干净态）

```text
unlisted (info): launcher, net_check, nettest_open, typewriter_min
124 ok, 0 stale, 0 missing, 0 orphan
exit=0
```

### 2. 误报实证（`touch examples/counter/app.js`，不改内容）

```text
unlisted (info): launcher, net_check, nettest_open, typewriter_min
124 ok, 0 stale, 0 missing, 0 orphan
exit=0
```

源码 mtime 刷新、内容不变 → **不误报**。

### 3. 能报出 stale 实证（真改 `examples/counter/app.js`，随后 `git checkout --` 还原）

```text
stale: counter
unlisted (info): launcher, net_check, nettest_open, typewriter_min
123 ok, 1 stale, 0 missing, 0 orphan
REAL exit=1
```

```text
---restore---
clean exit=0
```

内容真变 → 报 stale 且 `exit=1`；还原后 `exit=0`。

### 4. `node tests/r380_playground_fresh.js`

```text
PASS r380_playground_fresh 1 exports checkStale, buildExpectedBundle, formatReport, hasViolations
PASS r380_playground_fresh 2 reports all ok with 0 violations on a clean fake repo
PASS r380_playground_fresh 3 reports missing bundle when website/playground/apps/<app>.js is absent
PASS r380_playground_fresh 4 detects stale bundle when artifact is older and content differs
PASS r380_playground_fresh 5 does not false-positive when source mtime is newer but content is identical
PASS r380_playground_fresh 6 still detects stale bundle even when bundle mtime is newer than source (CI checkout order)
PASS r380_playground_fresh 7 detects orphan bundle when examples/<app>/app.js does not exist
PASS r380_playground_fresh 8 marks bundle outside explicit manifest as orphan and its example as unlisted
PASS r380_playground_fresh 9 reports examples outside manifest as unlisted without failing
PASS r380_playground_fresh 10 ignores examples/_*, non-directory files, and directories without app.js
PASS r380_playground_fresh 11 catches stale bundle when an imported helper changes without touching app.js
PASS r380_playground_fresh 12 checks website/playground/sources/<app>.js when sources dir exists
PASS r380_playground_fresh 13 handles esbuild syntax error gracefully as stale without aborting other apps
PASS r380_playground_fresh 14 marks all manifest apps missing when website/playground/apps dir does not exist
PASS r380_playground_fresh 15 classifies manifest entries whose source is deleted as orphan or missing
PASS r380_playground_fresh 16 formatReport emits exact summary line in text mode and full schema in --json mode
PASS r380_playground_fresh 17 CLI exits 0 on clean, exits 1 on drift in text and --json, and never writes files
PASS r380_playground_fresh 18 CLI --fix invokes root tools/playground/build.mjs and re-checks; --help=0, bad flag=2
PASS r380_playground_fresh 18/18 cases
```

### 5. `--fix` 幂等

```text
PASS prelude 102632 bytes; 124 apps
unlisted (info): launcher, net_check, nettest_open, typewriter_min
124 ok, 0 stale, 0 missing, 0 orphan
exit=0
```

### 6. 全量 `tests/*.js` sweep

```text
RESULT: PASS=201 FAIL=0
```

（201 个 JS harness，0 FAIL；C host harnesses 由 CI `tests.yml` 的独立 step 覆盖，本轮未改固件，无影响。）

### 7. `npm test --prefix tools/lume`

```text
# tests 121
# pass 121
# fail 0
```

### 8. 契约 / 组合 / 审计 / 零固件 / playground 幂等

```text
composition: 0 problem(s) across 124 apps
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
node tests/wearable-spec-audit.js --check -> exit 0
git diff --stat -- firmware/ sdkconfig*  -> (empty)
playground build 2x -> git status --short --untracked-files=no 仅显示本轮改动文件（网站产物无漂移）
```

---

## §3 未验项与边界说明

- **无真机 / 无 simulator 验收**：纯宿主 + playground 快照验证；未跑 `idf.py build`、未跑 esp32sim（磁盘水位紧），playground 在真浏览器中的渲染未复验（产物字节不变，页面渲染不变）。
- **CI 未实跑**：`tests.yml` 的新 step 逻辑本地以同命令验证通过（`node tools/playground/stale-check.mjs` exit 0），但 GitHub Actions 上的实际触发/路径过滤留待推送后由 CI 实证。
- **内容比较成本**：每次 `stale-check` 对 124 个 app 各做一次内存 esbuild（`write: false`）。本地实测耗时秒级；若未来 app 数显著增长可考虑增量缓存，当前不做。
- **esbuild 确定性**：依赖 esbuild 对同一输入的确定性输出（无 sourcemap / 时间戳）。若未来 build.mjs 引入非确定性输出，需改为规范化比较——已在 `docs/build.md` 与 harness 中注明边界。
