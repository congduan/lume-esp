# r381 Report: Docs-site freshness gate (`gen_api_docs` / `gen_examples_gallery` / `check_website` wired into CI + harness；纯工具/测试/CI 层，零固件改动)

## §0 基线与开场实证（原始命令与输出）

```bash
git rev-parse HEAD && git status --short --untracked-files=no
```

```text
980be418065ee76a00d6877fba90ff883f923ff3
```

基线 HEAD = `980be418`（r380 已推送，origin/main == 980be418，`git rev-list --left-right --count origin/main...HEAD` = `0 0`）。磁盘水位见 §4（93%，3.4G 余量）。本轮零固件改动，未跑 `idf.py build`、未跑 esp32sim。

### 背景：为什么需要这道门

r380 为线上 playground 产物（`website/playground/apps/*.js`）加了 `stale-check` 字节比对门，但它只覆盖 playground bundle。**同一类「源改了、派生产物忘了重建」的漂移还存在于文档站点**——三个已生成的站点产物都有 `--check` 能力却没有任何 CI 门跑它们：

| 产物 | 生成器 | `--check` 是否存在 | r381 前是否被 CI 跑 |
|---|---|---|---|
| `website/api.html` | `scripts/gen_api_docs.py` | 是（exit 1 on stale） | **否** |
| `website/examples.html` | `scripts/gen_examples_gallery.py` | 是（exit 1 on stale） | **否** |
| `website/*.html` 交叉一致性 + API 一致 | `scripts/check_website.py` | 是（exit 1 on any problem） | **否**（`pages.yml` 里可能跑，但宿主回归矩阵 `tests.yml` 不跑） |

即：若有人在 r377-r380 这类改 `examples/` 的轮次里忘了重建 `examples.html`，或改了 `runtime/types/lume.d.ts` 忘了重建 `api.html`，**宿主回归矩阵全绿、页面却是过期的**。这是个可被机械化消掉的返工/上线风险，与 r380 同源。

### 现有实证（动手前核过）

- `scripts/gen_api_docs.py:187` / `gen_examples_gallery.py:172` 均已实现 `--check`：重建产物与磁盘比对，不同则打印 `stale` 并 `sys.exit(1)`。
- `scripts/check_website.py:176` 内部会 `subprocess.run(... gen_examples_gallery.py --check ...)`，本身只要任一检查问题即非零退出。
- `.github/workflows/tests.yml` 的 `host` job 已含 JS harness / CLI 单测 / playground stale-check / C harness，但**无任何 docs freshness 步骤**；`grep -nE "gen_examples_gallery|gen_api_docs|check_website" tests.yml` 在 r381 前为空。
- 三个脚本均以 `Path(__file__).resolve().parents[1]` 硬编码 `ROOT` = 仓库根，无法指向合成临时树——因此 harness 采用「注入 → 断言 exit 1 → 还原」策略在真实树上验证门确实会 fail（不改产物最终内容）。

---

## §1 改动内容

### 1.1 CI 接线（`ci(r381)`，`.github/workflows/tests.yml`）

在 r380 playground freshness 步骤之后新增一个 `host` job 步骤，串行跑三个只读检查；任一非零即由 `set -euo pipefail` 让 job 变红：

```yaml
- name: Docs-site freshness (api.html / examples.html / website links)
  run: |
    set -euo pipefail
    {
      echo '===== gen_api_docs.py --check ====='
      python3 scripts/gen_api_docs.py --check
      echo '===== gen_examples_gallery.py --check ====='
      python3 scripts/gen_examples_gallery.py --check
      echo '===== check_website.py ====='
      python3 scripts/check_website.py
    } 2>&1 | tee artifacts/ci/docs-freshness.log
```

**只读纪律**：三个命令都是 `--check` 语义，**CI 绝不执行「重建并提交」**（与 r380 `--fix` 禁入 CI 同一原则）。产物过期时 CI 变红，由提交者在本地重生成后重新提交。

**路径触发补充**：`push` 与 `pull_request` 的 `paths` 各新增 `scripts/**`、`website/**`（`website/playground/**` 原已列，保留无害）。原因：本门读取 `runtime/types`、`examples`、`tools/playground`、`scripts/gen_*.py` 与 `website/*.html`；若只改了生成脚本或某个站点页面而不动 `tests/`、`examples/`，旧 paths 不会触发本 workflow，门就形同虚设。

### 1.2 Harness（`test(r381)`，`tests/r381_docs_freshness.js`，新文件）

Standalone CommonJS（非 `node --test`），7 断言全 PASS，证明这是**真门而非空转**：

1. `gen_api_docs.py --check` 在干净树上 exit 0；
2. `gen_examples_gallery.py --check` 在干净树上 exit 0；
3. `check_website.py` 在干净树上 exit 0；
4. 向 `website/api.html` 的 `<!-- api-rows:start -->` 重建区域内注入一行假 `<tr data-api="r381probe">` → `gen_api_docs.py --check` **exit 1**（`stale`），还原后回到 exit 0；
5. 向 `website/examples.html` 的 `<!-- examples-gallery:start -->` 重建区域内注入假卡片 → `gen_examples_gallery.py --check` **exit 1**（`stale`），还原后回到 exit 0；
6. 注入 `api.html` 漂移 → `check_website.py` **非零退出**（它内部嵌套了 `gen_api_docs --check`），还原后 exit 0；
7. 全部变异还原后，`git status --porcelain --untracked-files=no -- website/api.html website/examples.html runtime/types/lume.d.ts` 为空（无残留漂移）。

还原用 `withPerturbed(file, mutate, fn)`：捕获原字节，`try` 内注入并断言，`finally` 无条件写回原字节，保证即便断言失败也不留脏树。

**为何仍用真实树注入而非临时树**：三个脚本硬编码 `parents[1]`，临时树需复制 `scripts/` + `runtime/types/` + `examples/` + `tools/playground/` + `website/` 全闭包，脆弱且慢。注入-还原等价地证明「门会 fail」，且 CI 里 `tests/*.js` 是**串行 for 循环**（见 `tests.yml` JS harnesses 步骤），r381 注入/还原在单个 test 内完成、前后无并发，不会与 `tests/examples_gallery.js`（只读）等冲突。

---

## §2 验证（原始输出）

```bash
# 单个 harness
node tests/r381_docs_freshness.js
```
```text
PASS r381_docs_freshness gen_api_docs --check green on clean tree
PASS r381_docs_freshness gen_examples_gallery --check green on clean tree
PASS r381_docs_freshness check_website.py green on clean tree
PASS r381_docs_freshness gen_api_docs --check catches api.html drift (exit 1)
PASS r381_docs_freshness gen_examples_gallery --check catches examples.html drift (exit 1)
PASS r381_docs_freshness check_website.py catches stale api.html (exit non-zero)
PASS r381_docs_freshness no residual drift after restore (git status clean on tracked docs)
r381_docs_freshness: 7/7 PASS
```

```bash
# 干净树上三个门的当前状态（都绿）
python3 scripts/gen_api_docs.py --check        # api.html is up to date with lume.d.ts (244 entries)  exit=0
python3 scripts/gen_examples_gallery.py --check # examples.html gallery up to date (124 cards)          exit=0
python3 scripts/check_website.py                # API missing/invented/... none                          exit=0
```

```bash
# 既有门不回归
node tools/playground/stale-check.mjs          # 124 ok, 0 stale, 0 missing, 0 orphan
```

```bash
# 全量 JS host sweep（含 r381）——后台跑完
SWEEP_DONE ran=202 fail=0
```

```bash
# CLI 单测
npm test --prefix tools/lume 2>&1 | tail -6
```
```text
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

```bash
# 契约
node tools/lume/lume.js contract 2>&1 | tail -2
```
```text
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
```

```bash
# 零固件 / 零 runtime 改动
git diff --stat -- firmware/ sdkconfig* runtime/
# （空）
```

```bash
# YAML 合法性
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/tests.yml'))"   # OK, jobs: ['host']
```

---

## §3 取舍与已知简化

- **不新增「重建并提交」机器人**：CI 只做只读 `--check`，过期就红，由人类/提交者在本地 `python3 scripts/gen_api_docs.py` / `gen_examples_gallery.py` 重生成。理由：自动提交会引入 CI 写权限与提交噪声，且 r380 已确立「CI 绝不 `--fix`」的纪律。
- **harness 在真实树做注入-还原**（非临时树），见 §1.2 理由；串行 CI 下无并发风险。本地若手动**并行**跑 r381 harness 与其他触碰 `api.html` 的进程可能撞车（本轮一次误操作复现过，手动 `git checkout -- website/api.html` 即恢复）——这不是 CI 路径，CI 串行无此问题。
- **未把 `check_website.py` 的 `pages.yml` 行为纳入本轮**：本门落在宿主回归矩阵（`tests.yml`），与 r380 同侧；部署侧 `pages.yml` 的既有检查不动。

## §4 未验项

- **CI 步骤的实际 fire 未在 GitHub Actions 上观察到**（本轮仅本地跑通等价命令 + YAML 解析通过）；首次 push 后的真实 Actions run 留待推送后确认（与 r380 stale-check 步骤同一 deferred 状态）。
- **无真机/模拟器验收**：纯宿主 + `--no-emu` 验证，未跑 `idf.py build` 或 esp32sim（磁盘 93%、3.4G 余量）。
- 磁盘水位：`/dev/vda2 50G 44G 3.4G 93% /`，与开场一致。

## §5 完成定义对照

- [x] `tests.yml` host job 新增 docs freshness 步骤（三检查串行、只读、`set -euo pipefail`）
- [x] `push`/`pull_request` paths 补 `scripts/**`、`website/**`
- [x] `tests/r381_docs_freshness.js` 7/7 PASS，含 api.html/examples.html/check_website 三个 fail 路径 + 无残留漂移断言
- [x] 全量 `tests/*.js` 202/202（0 FAIL），`npm test` 121/121，`lume contract` 0 problems
- [x] `git diff --stat -- firmware/ sdkconfig* runtime/` 为空
- [x] 报告 + roadmap result 段 + known-simplifications 条目
