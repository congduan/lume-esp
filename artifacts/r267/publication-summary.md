# r267 发布证据

- 基线 `a9a293b`；`v0.4.0..HEAD` 基线 199 条提交。中文发布说明提交 `d9133bb`，发布前验证证据提交 `61f5b11`；annotated tag `v0.5.0` 指向 `61f5b11`。
- 发布前门禁：`regression-summary.txt` 为 `TOTAL_JS=128`、`FAIL_JS=0`；Playground 79/79 注册应用浏览器验证通过；API 文档与网站链接检查通过。84 个 examples 子目录含 5 个未注册目录，见 `commit-classification.md`。
- 固件工作流 [46667981538](https://github.com/congduan/lume-esp/actions/runs/46667981538) 成功，三个板型 job 全绿；默认 2.16 Release 五件资产齐全，见 `firmware-run-view.txt` 与 `release-view-cli.txt`。
- `fw-sync.yml` 的 `workflow_run` 只接 `main` 分支，而 tag 固件构建的 head branch 为 `v0.5.0`，故本次手动调度 [46669009695](https://github.com/congduan/lume-esp/actions/runs/46669009695)；成功后自动提交 `6ec48fd` 更新 `website/wasm/fw/`。manifest `_note` 为 `Build firmware run 97, base commit 61f5b11`，未手改。
- `fw-sync` 由 GitHub Actions token 推送后没有自动触发 Pages，故在同步提交 `6ec48fd` 上手动调度 [46669152064](https://github.com/congduan/lume-esp/actions/runs/46669152064)，`completed success`，见 `pages-run-view.txt`、`pages-run-list.txt`。
- 发布边界：构建、host 与浏览器绿灯均非本次真机验收；详见 `docs/board-acceptance.md`。
