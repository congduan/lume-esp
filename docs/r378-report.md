# r378 — app 列表分类隔离：Apps / Components / Developer

## Why this slice

r377 审计发现 125 个 app 里约 50 个是桌面/大屏控件范式（多列表格、面包屑、
标签栏、工具栏、下拉菜单、密集表单、QWERTY 键盘、调试面板）。用户拍板
**「隔离」**：不删除、不立即重设计，先把它们从默认 app 网格里分出去，避免
「打开手表看到 File 菜单/表格」的荒谬感。

## 改动（playground 侧，最小侵入）

- `website/playground/page.js`：
  - 新增 `CATEGORY` 映射（components 41 个 / developer 16 个），未列出的
    默认进 apps（68 个）。
  - `renderList()` 按 `GROUP_ORDER = [apps, components, developer]` 渲染，
    每组前插入 `.app-group-head` 分组标题（中英双语：应用/组件演示/开发者工具）。
- `website/playground/playground.css`：新增 `.app-group-head` 样式——青色
  左边框（4px `var(--accent)`）+ 淡青渐变底 + 大写小标题，grid 跨全列。
- 不影响 `catalogNames()`/`meta()`/sourcePicker/编辑器下拉（它们仍拿全量
  列表，只是渲染时分组）。

## 分类结果

| 分类 | 数量 | 说明 |
|---|---:|---|
| **Apps** | 68 | 小屏原生或待重设计的真实 app |
| **Components** | 41 | 组件演示：table/tabs/toolbar/menu/breadcrumb/accordion/list-*/表单/图表/gallery 等 |
| **Developer** | 16 | 调试工具：adc_meter/crypto_check/frame_budget/perf_jsstats/imu_poll/device_monitor/web_config/ws_echo 等 |

## 验证

- 本地预览（从 `website/` 根起 http server，确保 `../assets/style.css` 加载）：
  列表出现 APPS / COMPONENTS / DEVELOPER 三个分组标题，青边框 + 渐变视觉确认。
- computed style 实测：`border-left: 4px solid rgb(46,230,214)`、渐变生效、
  文字色 `rgb(240,246,250)`。
- 全部门禁绿：`design_token_audit`(125/0)、`wearable-spec-audit`、
  `playground_css`、`r365_line_chart`、`ws_echo`（manifest 计数 124→125 同步）、
  `lume check` PASS。

## 踩坑记录

- **本地预览根目录陷阱**：playground 页面用 `../assets/style.css`，若从
  `website/playground/` 起 http server 则该路径 404，**主题变量全失效**，页面
  裸样式——会误判为「CSS 没生效」。正确姿势：从 `website/` 根起服务、访问
  `/playground/index.html`。
- **新增 app 要同步三处清单**：`tools/playground/build.mjs` apps 数组、
  `website/playground/index.html` 的硬编码 `<script>` 列表、
  `tests/*.js` 的 manifest 计数断言（design_token_audit 124、ws_echo 124）。
  漏 index.html 会导致 app 在列表可见但点开不切换（bundle 没被加载）。

## 未做（留待后续）

- 不做子分组的折叠/搜索（component 41 个仍平铺，可后续加筛选）。
- B 类「本该是 app 但用大屏范式」的 app 仍在 Apps 分组内，重设计是下一阶段
  （contacts_card 是第一个样板）。
- 未推送；等主控验收。

On-device 真机验收仍 deferred。
