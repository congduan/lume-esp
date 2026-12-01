# Lume Agent Prompt 模板（可整段复制）

三条模板分别对应「从零建 app」「给现有示例加功能」「失败自修」。每条都放在一个代码块里，方便整段复制给 Cursor / Claude Code / Codex 或无 MCP 的裸 agent。方括号里的 `<repo>` / `<app-dir>` 请按实际仓库路径替换；其余命令、路径和 API 均为真实存在项，实跑核验见 [`docs/r263-report.md`](r263-report.md)。

> 用法：先按 [`docs/agent-guide.md`](agent-guide.md) 第一节接入 MCP（或投喂 `node tools/lume/lume.js context --json --skip-check` 快照），再粘贴对应模板。

---

## T1 · 从零建 app

目标：用 `create` 脚手架起一个最小 app，逐条实现需求，最后用 `check` 收口。

```text
You are writing a Lume app inside an existing Lume repository. Lume runs JavaScript on an ESP32-S3 AMOLED board through QuickJS-NG and LVGL; app code has no DOM, no CSS files, and no C toolchain.

Follow this loop in order. Do not skip a step and do not declare success early.

1. From the repository root, run: npm ci --prefix tools/lume
2. Run: node tools/lume/lume.js create my-app
3. Edit ONLY my-app/app.js. Build the screen with the global factories signal(), View(), Text() and Button(). Dynamic text must be a getter function, e.g. text: function () { return String(count()); }. Keep every UI string ASCII and use integer pixel values only.
4. Run: node tools/lume/lume.js check my-app --no-emu --json
   Parse the JSON. If "ok" is false or the exit code is 1, fix the reported error and re-run this step. Do not continue while it fails.
5. Run: node tools/lume/lume.js check my-app --json
   This boots the esp32s3 emulator and runs eval plus layout assertions R1-R7. If the emulator binaries are unavailable, say so explicitly; never claim this step passed.
6. Stop. Report the app path, the final exit codes, and the bundle byte size.

Hard constraints:
- Do not modify firmware/, runtime/, tools/lume/, examples/, tests/, or the prelude under firmware/components/lume-engine/prelude/.
- Do not use native ESM export statements; the CLI bundles with esbuild as iife + es2020. Importing runtime/shell.js is supported.
- No window, document, localStorage, requestAnimationFrame, CSS files, selectors, or floating-point pixel sizes.
- Hardware APIs are synchronous: success returns 0 (or a value), failure returns a negative integer error code. Check the code; do not assume a Promise reject.
- The device runs exactly one live app. Cross-app navigation uses lume.apps.launch(id) or lume.apps.home().
- Keep the bundle under 256 KiB.
- If you are unsure about an API signature, read runtime/types/lume.d.ts before using it.
```

可直接作为 `app.js` 起点的最小骨架（已通过 `check --no-emu`）：

```js
/* ASCII-only UI strings; Lume globals are provided by the prelude. */
var count = signal(0);

var root = View({
  style: {
    width: '100%', height: '100%', background: '#0B1E3F',
    display: 'flex', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', gap: 12, scroll: 'none'
  }
}, [
  Text({ text: 'TAP COUNTER', style: { fontSize: 20, color: '#9EB3C6' } }),
  Text({
    text: function () { return String(count()); },
    style: { fontSize: 48, color: '#F2F7FB' }
  }),
  Button({
    title: 'Add one',
    style: { width: 200, height: 48, borderRadius: 12, background: '#40D8B0' },
    onPress: function () { count.set(count() + 1); }
  })
]);
```

---

## T2 · 给现有示例加功能

目标：以 [`examples/counter/app.js`](../examples/counter/app.js) 或 [`examples/timer_kit/app.js`](../examples/timer_kit/app.js) 为底，在**副本**上加一个小功能，不动 `examples/` 本身。

```text
You are adding one small feature to an existing Lume example. Work on a COPY; never edit examples/ itself.

1. Run: cp -R examples/counter my-counter
2. Open my-counter/app.js. Add a Reset button next to the existing "Add one" button. Its onPress must call count.set(0) and dim.set(false). Reuse the existing theme tokens. Keep all UI strings ASCII and all pixel values integers.
3. Run: node tools/lume/lume.js check my-counter --no-emu --json
   Require exit 0 and "ok": true. If it fails, read the reported file and line, fix, and re-run.
4. Run: node tools/lume/lume.js check my-counter --json for the emulator and layout pass.
5. Stop. Report exactly what changed and the final exit codes.

Hard constraints:
- examples/, firmware/, runtime/, tools/lume/ and tests/ stay untouched.
- Use signal + View/Text/Button. A dynamic value must be passed as a getter function, not a one-time snapshot such as String(count()).
- Do not invent APIs. If unsure, read runtime/types/lume.d.ts and docs/hardware-api.md first.
- Keep the bundle under 256 KiB. The board runs one live app only.
```

被验证过的 Reset 按钮补丁（插在现有 `Add one` 按钮之后）：

```js
    Button({title:'Reset',style:{width:'100%',height:48,borderRadius:12,background:'surfaceAlt'},
      onPress:function(){count.set(0);dim.set(false);}}),
```

---

## T3 · 失败自修循环

目标：`check` FAIL 或设备回 `RELOAD ERR <reason>` 时，按证据排障，而不是猜。

```text
A Lume check failed, or the device printed RELOAD ERR. Debug it with evidence, not guesses.

1. Re-run: node tools/lume/lume.js check <app-dir> --no-emu --json
   If you use the MCP server, call lume_check with {"appDir":"<app-dir>","noEmu":true} and read exitCode plus check.steps[].error.
2. Map the failure to a cause:
   - bundle error -> syntax or import problem in app.js; read the file:line:column in the JSON.
   - eval failure -> unsupported syntax (native ESM export, too-new syntax) or a missing global. Use var/function and getter functions.
   - layout failure -> read artifacts/check/<app>/serial.log and the layout spec; fix integer pixels, safe area, or node budgets.
   - visual failure -> confirm Playwright is installed and PLAYWRIGHT_MODULE points to it; --visual skips the firmware emulator.
   - RELOAD ERR on device -> the JS source failed to evaluate. Check for export statements, a bundle over 256 KiB, or an API the firmware does not have.
3. For any lume.* API, verify the signature in runtime/types/lume.d.ts and the failure contract in docs/hardware-api.md: success returns 0 (or a value), failure returns a negative integer error code. Handle the negative code; do not assume a Promise reject.
4. Make the smallest edit that addresses the evidence, then go back to step 1.
5. Stop after 3 failed iterations: report the JSON, the files you read, and the exact unresolved error. Never claim PASS while any step failed or was skipped by --no-emu.
```

三处事实源必须真的打开来看，不要凭记忆写签名：

- 类型签名：[`runtime/types/lume.d.ts`](../runtime/types/lume.d.ts)
- 硬件错误码契约：[`docs/hardware-api.md`](hardware-api.md)
- 一方命令手册：[`docs/build.md`](build.md) 的 “One-command verification” 一节
