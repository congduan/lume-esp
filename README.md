<div align="center">

# Lume

**English** | [简体中文](README.zh-CN.md)

The Android app can flash a complete `lume.bin` over authenticated WiFi OTA on the dual-slot Waveshare board; existing boards need one USB partition-table migration first ([guide](docs/ota-fw.md)).

**Write your entire ESP32-S3 AMOLED app in JavaScript. No C, no rebuild, no heavyweight framework on the developer's side.**

*Declarative UI · Signals reactivity · Flex layout · Canvas · Animations · Gestures · Themes · Hot reload · Full hardware access — powered by QuickJS-NG and a selectable native renderer*

> **Mission**: bring the most modern frontend technology (declarative components, signals reactivity, flex layout, canvas, animations, hot reload, TypeScript tooling) to ESP32 — using the *least* possible device resources (QuickJS bytecode, dirty-rect native rendering, PSRAM-managed heaps) — to deliver the *best* embedded development experience (seconds to see a change, zero C toolchain on the app developer's machine).

**Renderer choice:** `CONFIG_LUME_RENDER_ENGINE=y` selects the recommended Lume renderer (extracted as the standalone MIT library [lume-render](https://github.com/congduan/lume-render), integrated via git submodule under `firmware/components/lume-render/lume-render-ext`) and excludes LVGL from the firmware image — cutting Core 0 instructions by **1.67–2.66×** ([r294](docs/r294-report.md) / [r290](docs/r290-report.md)) and total firmware size by **-17.3%** / DIRAM by **-41.1%** ([r290](docs/r290-report.md); emulator/build measurements, on-device acceptance deferred). The default build still selects LVGL while four deferred wire operations are completed; it remains the comparison and fallback configuration. See [r290 report](docs/r290-report.md) for compatibility limits.

🌐 **[Live documentation site](https://congduan.github.io/lume-esp/)** — API reference, examples gallery, FAQ (bilingual EN/中文)

<img src="images/demo.jpg" alt="Lume running on the ESP32-S3 AMOLED board" width="480">
<img src="images/demo1.jpg" alt="Lume UI built with declarative JS components" width="480">
<img src="images/demo2.jpg" alt="Lume sample apps on the ESP32-S3 AMOLED board" width="480">

</div>

---

## Screenshots

Real firmware, no mockups. The showcase images below are rendered by the
[esp32sim](https://github.com/mikroverk/esp32sim) board emulator and captured automatically in CI;
the launcher image is a `lume screenshot` frame read back from the physical board over USB.
Every image is 480×480, the actual panel size.

**On the board** — captured from the device, not the emulator:

| |
|:--:|
| <img src="artifacts/board/launcher.png" width="230"><br>**Built-in launcher**<br><sub>15 installed apps, EDIT uninstall mode</sub> |

What this frame shows, exactly: the home screen is the JS bundled in
[`lume_scripts.c`](firmware/components/lume-engine/lume_scripts.c) (`lume_home_js`). Tiles carry the
first letter of each app's label (`glyphOf`) on a rounded card, names longer than the tile are
clipped with a trailing dot (`clip()`), so `device_monitor` reads `device_mo.`, and the
3-column grid scrolls past the 12 tiles visible here. The status bar is clock / wifi / battery:
wifi is blank, the battery reports `100%`, and the clock reads `00:48` because the RTC on this
unit was not synced.

**Apps**

| | | |
|:--:|:--:|:--:|
| <img src="artifacts/emu/ui-refresh/counter.png" width="230"><br>**Counter**<br><sub>signals + theme switching</sub> | <img src="artifacts/emu/ui-refresh/dashboard.png" width="230"><br>**Dashboard**<br><sub>card grid, live telemetry</sub> | <img src="artifacts/emu/ui-refresh/speedometer.png" width="230"><br>**Speedometer**<br><sub>270° arc dial, needle tweening</sub> |
| <img src="artifacts/emu/ui-refresh/watchface.png" width="230"><br>**Watch faces**<br><sub>five switchable styles</sub> | <img src="artifacts/emu/ui-refresh/music_player.png" width="230"><br>**Music player**<br><sub>MP3 from TF card + synced LRC</sub> | <img src="artifacts/emu/ui-refresh/ai_chat.png" width="230"><br>**AI chat**<br><sub>LLM over WiFi, chat bubbles</sub> |
| <img src="artifacts/emu/ui-refresh/files.png" width="230"><br>**File manager**<br><sub>virtualized list, dialogs</sub> | <img src="artifacts/emu/ui-refresh/settings.png" width="230"><br>**Settings**<br><sub>grouped list, WiFi/BT/audio</sub> | <img src="artifacts/emu/ui-refresh/calculator.png" width="230"><br>**Calculator**<br><sub>seven-segment display</sub> |
| <img src="artifacts/emu/ui-refresh/imu_poll.png" width="230"><br>**IMU**<br><sub>sensor cards, 20 Hz polling</sub> | <img src="artifacts/emu/ui-refresh/heart_curve.png" width="230"><br>**Heart curve**<br><sub>Canvas polyline plotting</sub> | <img src="artifacts/emu/ui-refresh/clock.png" width="230"><br>**Clock**<br><sub>frames, timers, lifecycle</sub> |
| <img src="artifacts/emu/ui-refresh/typewriter.png" width="230"><br>**Typewriter**<br><sub>per-character reveal + blinking cursor</sub> | <img src="artifacts/emu/ui-refresh/ble_uart.png" width="230"><br>**BLE UART**<br><sub>scan, connect, echo terminal</sub> | <img src="artifacts/emu/ui-refresh/mochi.png" width="230"><br>**Mochi**<br><sub>gesture toy</sub> |
| <img src="artifacts/emu/ui-refresh/pet.png" width="230"><br>**Desktop pet**<br><sub>pixel sprite, state machine, swappable skins</sub> | <img src="artifacts/emu/ui-refresh/gestures.png" width="230"><br>**Gestures**<br><sub>tap / longpress / pan / swipe</sub> | <img src="artifacts/emu/ui-refresh/power_demo.png" width="230"><br>**Power**<br><sub>sleep / wake demo</sub> |
| <img src="artifacts/emu/ui-refresh/game_of_life.png" width="230"><br>**Game of Life**<br><sub>torus grid, retained grid lines + live cells</sub> | <img src="artifacts/emu/ui-refresh/compass.png" width="230"><br>**Heading dial**<br><sub>inertial heading dial, no magnetometer</sub> | <img src="artifacts/emu/ui-refresh/abc123.png" width="230"><br>**ABC 123**<br><sub>SVG alphabet and number cards with vertical Aa comparison</sub> |

The [Game of Life](examples/game_of_life/app.js) is the non-scoring "emergence"
demo: a torus grid whose static grid lines are uploaded once as a retained
path while each generation only repaints a tight dirty rect of live cells.

The [heading dial](examples/compass/app.js) is an **inertial / relative** heading
instrument, not a compass: the QMI8658 on this board is a six-axis IMU with no
magnetometer, so geographic north is **not** claimed. Demo mode animates a
synthetic heading (the browser playground and emulator use it); IMU mode
integrates gyroscope Z and flags the uncorrected estimate with a `DRIFT` badge.
A true magnetic-north compass needs external magnetometer hardware (roadmap P2).

The [desktop pet](examples/pet/app.js) is a skin-store demo for app authors: the
creature is a 2-D pixel grid rasterised into `fillRect` spans, its
sleep/hungry/happy state machine is plain JS, and switching skins (or the whole
species + palette) is one data change persisted in `lume.storage.kv`. Because
the firmware never changes, a new skin ships as a hot-reload push via
`lume dev` — no rebuild, no reflash.

**Async, networking & rendering** (r56–r58 additions)

| | | | | | |
|:--:|:--:|:--:|:--:|:--:|:--:|
| <img src="artifacts/emu/ui-refresh/svg_icon.png" width="230"><br>**SVG icons**<br><sub>mini-SVG rasterizer</sub> | <img src="artifacts/emu/ui-refresh/async_demo.png" width="230"><br>**Async demo**<br><sub>async / await</sub> | <img src="artifacts/emu/ui-refresh/weather.png" width="230"><br>**Weather**<br><sub>forecast + sample data</sub> | <img src="artifacts/emu/ui-refresh/ws_echo.png" width="230"><br>**WS echo**<br><sub>WebSocket client</sub> | <img src="artifacts/emu/ui-refresh/launcher.png" width="230"><br>**Launcher**<br><sub>multi-app grid (emulator)</sub> | |

**Games** (ESP32-S3 + single-point touch + IMU)

| | | | | | | |
|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| <img src="artifacts/emu/ui-refresh/games_2048.png" width="230"><br>**2048**<br><sub>swipe + merge</sub> | <img src="artifacts/emu/ui-refresh/games_snake.png" width="230"><br>**Snake**<br><sub>tilt or swipe steering</sub> | <img src="artifacts/emu/ui-refresh/games_breakout.png" width="230"><br>**Breakout**<br><sub>touch paddle, 6 levels</sub> | <img src="artifacts/emu/ui-refresh/mario.png" width="230"><br>**Mario**<br><sub>pixel-sprite platformer, coins & enemies</sub> | <img src="artifacts/emu/ui-refresh/gravity_ball.png" width="230"><br>**Gravity ball**<br><sub>IMU tilt physics, dirty-rect rendering</sub> | <img src="artifacts/emu/ui-refresh/games_tetris.png" width="230"><br>**Tetris**<br><sub>pan, rotate, drop</sub> | <img src="artifacts/emu/ui-refresh/piano.png" width="230"><br>**Piano**<br><sub>two octaves, attack play + streamed decay, glissando</sub> |

**Retro classics** — this slice opens a self-authored arcade-style pixel-game
grouping. Every sprite is an original approximation drawn from precomputed
spans; no third-party bitmaps or trademarks are copied (see the
[r68 report](docs/r68-retro-report.md)).

| | | | | | | |
|:--:|:--:|:--:|:--:|:--:|:--:|:--:|
| <img src="artifacts/emu/ui-refresh/invaders.png" width="230"><br>**Invaders**<br><sub>3-tier formation, pan cannon, tap fire</sub> | <img src="artifacts/emu/ui-refresh/frogger.png" width="230"><br>**Frogger**<br><sub>road & river crossing</sub> | <img src="artifacts/emu/ui-refresh/sokoban.png" width="230"><br>**Sokoban**<br><sub>10 BFS-solvable puzzles, swipe to push</sub> | <img src="artifacts/emu/ui-refresh/lcd_dual.png" width="230"><br>**LCD dual**<br><sub>ghost-segment catch & dodge</sub> | | | |

The [piano](examples/piano/app.js) fits 14 white keys × 34 px = 476 px on one
row with 10 black keys over the seams; pan gestures give a one-finger glissando.
Each note is a JS-synthesised stereo 16 kHz envelope: a ≤48 ms attack goes out
through synchronous `lume.audio.play()` and the exponentially decaying tail is
fed in 1152-frame chunks through `lume.audio.playStream()`, so the engine never
blocks for a full note. Key highlights switch `ATTR_BG_COLOR` on persistent
nodes — no per-frame redraw.

**Shell components** ([runtime/shell.js](runtime/shell.js) — 13 optional JS components: StatusBar / EdgeNavigation / Launcher (+onEditingChange) / Keyboard (+keyStates) / Switch / Slider / Progress / ClickWheel / ColorPicker / Dialog / Card / IconButton / Toast)

The optional [launcher app](examples/launcher/app.js) can pin itself as the
power-on target with `lume.apps.setBoot('launcher')`. Its **EDIT → EXIT LAUNCHER
MODE** action clears the pin and opens the built-in home grid. Without a pin,
the device boots the last successfully launched app as before. Launching a
different app does not clear the pin; a direct TF/CLI pin editor is pending.

| | | |
|:--:|:--:|:--:|
| <img src="artifacts/emu/ui-refresh/device_monitor.png" width="230"><br>**Device monitor**<br><sub>PMIC / IMU / radio telemetry gauges</sub> | <img src="artifacts/emu/ui-refresh/shell_demo.png" width="230"><br>**Dialog + Toast**<br><sub>overlays, modal touch blocking</sub> | <img src="artifacts/emu/ui-refresh/app_manager.png" width="230"><br>**App manager**<br><sub>install / launch / remove</sub> |

<sub>Design rules behind these screens: [docs/ui-guidelines.md](docs/ui-guidelines.md) — 24 px gutter,
4/8/12/16/24/32 spacing scale, display/title/body/caption/micro type ramp, ≥56 px touch targets,
card-first layout. Layout geometry is asserted pixel-by-pixel by
[tools/emu/check_layout.py](tools/emu/check_layout.py) in CI.</sub>

---

## Why Lume

Traditional embedded UI development on the ESP32-S3 looks like this: C/C++, a full
rebuild-and-flash cycle for every change, and an imperative UI API (LVGL) where every
widget is created, styled, positioned, and destroyed by hand.

Lume replaces that loop:

| | Traditional (C + LVGL) | Lume |
|---|---|---|
| Language | C/C++ | **JavaScript / TypeScript** |
| UI style | Imperative widget tree | **Declarative + signals (state → view)** |
| Layout | Manual coordinate math | **CSS-style flex (column/row/justify/gap/padding/%)** |
| Custom visuals | Custom C drawing code | **Canvas widget with a JS drawing context** |
| Motion | Hand-tuned lv_anim calls | **CSS-style transitions + `lume.anim` tweens** |
| Iteration | Rebuild + flash (minutes) | **Hot reload over USB (seconds)** + host simulator + on-device screenshots (`lume screenshot`) |
| Hardware access | ESP-IDF APIs | **Clean JS APIs: GPIO/PWM/ADC/Power/IMU/Audio/WiFi/HTTP/KV/Files** |
| Local web server | Hand-coded pages in firmware | **LAN devices configure the device from a browser; JS apps define routes and pages** |
| Runtime overhead | none | QuickJS-NG on 8MB PSRAM — fine for app-layer UI |

## Architecture

```
┌────────────────────────────────────────────────────┐
│  Your app — pure JS/TS                             │
│    declarative UI (signals → view)                 │
│    hardware APIs (gpio/imu/audio/power/net/storage)│
├────────────────────────────────────────────────────┤
│  Lume runtime (C, ESP-IDF components)              │
│    QuickJS-NG engine (PSRAM heap, event loop)      │
│    signals prelude · declarative → wire bridge     │
│    lifecycle · themes · gestures · animations      │
│    push channel: USB serial + WiFi TCP (apps,      │
│    commands, screenshots)                          │
├────────────────────────────────────────────────────┤
│  Lume renderer or LVGL fallback · ESP-IDF          │
│    CO5300 QSPI AMOLED · CST9220 touch · AXP2101    │
│    QMI8658 IMU · ES8311/ES7210 audio · WiFi · TF   │
└────────────────────────────────────────────────────┘
```

The renderer never leaks into app code. The Lume renderer ([congduan/lume-render](https://github.com/congduan/lume-render), linked as a git submodule wrapped by `firmware/components/lume-render/`) is recommended; LVGL remains the default fallback until the remaining wire operations are complete. Clone with `git clone --recurse-submodules` (or run `git submodule update --init`) before building firmware or C host harnesses.

## Performance

Measured for the recommended `CONFIG_LUME_RENDER_ENGINE=y` build against the default LVGL fallback in `esp32sim` (8 s window) and `idf.py size` (ESP-IDF v5.5.5, Waveshare ESP32-S3-Touch-AMOLED-2.16 config):

- **Core 0 instructions**: **1.67–2.66×** fewer instructions across the 10-app suite (`1.67–2.28×` with 60 FPS snapshot crossfade enabled, [r294](docs/r294-report.md); `1.94–2.66×` without transition, [r290](docs/r290-report.md)); all 82 runnable apps beat LVGL after dirty-band commits ([r288](docs/r288-report.md)).
- **Frame latency (M3)**: steady-state p95 reduced by up to **-90.8%** vs LVGL (`watchface` 347 µs, `mario` 121 µs, `games_breakout` 267 µs p50; all-frames p95 -55% to -98.7%, [r289](docs/r289-report.md)); under 40 MHz QSPI wire-pacing (`--spi2-timing`), steady-state p50 is `114–926 µs` on `mario`/`breakout`/`watchface`/`speedometer` with **83–92%** full-screen CPU/GDMA overlap ([r294](docs/r294-report.md)).
- **Firmware footprint**: excluding LVGL cuts total image by **-528 KB (-17.3%)**, Flash Code by **-284 KB (-13.8%)**, and internal DIRAM by **-101 KB (-41.1%)** ([r290](docs/r290-report.md); `-519 KB / -17.0%` total after r291–r294 pipeline additions, [r294](docs/r294-report.md)).
- **Pixel fidelity & transitions**: 84-app pixel audit reached ≥95% exact match on 65 apps with all 15 `<90%` cases attributed and zero unexplained regressions ([r287](docs/r287-report.md)); native snapshot crossfade runs at 60 FPS (`10.5–13.5 ms` p50, [r291](docs/r291-report.md)).

> **Acceptance boundary:** all numbers above are from `esp32sim` and `idf.py size`. Physical-panel visuals, QSPI wire timing, touch feel, and power consumption remain deferred to on-device acceptance ([docs/board-acceptance.md](docs/board-acceptance.md)).

## Your first app in 10 minutes

New to embedded? Start here. This path needs **no board**: you will write TypeScript,
verify it, and watch it run in the browser. Unless a step says otherwise, commands
run from the repository root.

### 0-2 min: install the toolchain

You need Node.js 18+ and git. There is no C toolchain, no ESP-IDF and no cross
compiler for app development.

```bash
git clone https://github.com/congduan/lume-esp.git lume
cd lume
npm ci --prefix tools/lume
```

That last command installs the `lume` CLI and esbuild. It does not flash anything
and does not need a board.

### 2-4 min: create the app

```bash
node tools/lume/lume.js create hello
cd hello
```

Five files are generated:

| File | What it is |
|---|---|
| `app.ts` | the entry: a typed signal driving two text labels and two buttons |
| `package.json` | `npm run check` / `npm run sim`; `lume.entry` points at `app.ts` |
| `tsconfig.json` | pulls in the repo's `lume.d.ts` so `signal` / `View` / `Text` get editor hints |
| `README.md` | the same commands, kept next to your code |
| `.gitignore` | ignores `node_modules/` and `dist/` |

`signal`, `View`, `Text` and `Button` are globals injected by the Lume runtime;
you never import them.

### 4-7 min: verify and watch it in the browser

```bash
npm run check
npm run sim
```

`npm run check` is a board-free bundle check: it prints `RESULT: PASS` and the
bundle byte count. `npm run sim` starts the host simulator — open
<http://localhost:8765>. You should see `Taps: 0` and `Doubled: 0` plus two
buttons; clicking `+1` updates both labels from the same signal.

### 7-10 min: change one line

In `app.ts`, change `'Taps: '` to `'Clicks: '` and save. The simulator watches the
entry file and reloads automatically; refresh the page and the new label appears.
There is no firmware rebuild and no flashing in this loop.

**With a board** (requires a board already flashed with Lume firmware, connected
over USB Serial/JTAG): from the repository root run
`node tools/lume/lume.js dev hello`. Every save pushes a fresh bundle; `p` / `r` /
`b` pause, resume and go back, `Ctrl+C` exits. See [build and development](docs/build.md)
for the serial port and frame protocol.

### Where to go next

- Push once to a real board: `node tools/lume/lume.js deploy hello` (requires a flashed board).
- From React? [docs/for-react-devs.md](docs/for-react-devs.md) maps signals, flex and timers to what you already know.
- Let an AI agent write the app: [docs/agent-guide.md](docs/agent-guide.md) and [docs/agent-prompts.md](docs/agent-prompts.md).
- No board at all? The [static Playground](https://congduan.github.io/lume-esp/playground/) runs 66 bundled screen apps in the browser.

The Playground **Editor** accepts JavaScript. To paste the generated `app.ts`
there, remove its two TypeScript annotations: change `signal<number>(0)` to
`signal(0)` and `(): number =>` to `() =>`, then click **Run**. Keep `app.ts`
unchanged for the CLI and host simulator.

`check --no-emu` and the simulator verify the JS/UI pipeline on the host. They do
not verify display colors, touch feel or power draw; those stay open until board
bring-up.

## Quick Start

With Node.js 18+ and Lume firmware on the board:

```bash
npm ci --prefix tools/lume
node tools/lume/lume.js create my-app
node tools/lume/lume.js dev my-app
```

`node tools/lume/lume.js check examples/counter` verifies an app in one command (bundle +
emulator eval + layout R1–R7 + perf summary, `--json` for machine-readable output, exit
0/1 for CI and agents); see [one-command verification](docs/build.md#one-command-verification-lume-check).

Edit `my-app/app.ts` to see each saved change on screen. Use `--port /dev/ttyACM0` if the
USB Serial/JTAG port is not detected automatically. For a one-time push, run
`node tools/lume/lume.js deploy my-app`. Once the board is on WiFi, the same bundle can be
pushed over TCP with `node tools/lume/lume.js deploy my-app --ota <ip> --token <t>` (the
token is printed on the device serial log at boot; `--ota-port` selects a non-default port).
To capture what the board is actually showing, run `node tools/lume/lume.js screenshot
shot.bmp` — the frame comes back over the same USB/WiFi channel as a CRC-checked
480×480 RGB565 snapshot and is written as a BMP (works with `--ota` too; see
[debug screenshot](docs/build.md#debug-screenshot-lume-screenshot)).
See [build and development](docs/build.md) for protocol details, controls, and the WiFi OTA /
CI release notes.

### Try it in your browser

The [static Playground](https://congduan.github.io/lume-esp/playground/) contains 66 bundled screen apps; 48 are currently selectable in its picker without installing anything. It is a prelude semantic simulation with stubbed hardware APIs; touch feel, timing, and hardware behavior still require a real board.

### Real firmware in your browser

The Playground's Firmware tab (and [run.html?wasm&fw=lume](https://congduan.github.io/lume-esp/run.html?wasm&fw=lume) directly) boots the **unmodified Lume firmware** through the [esp32sim](https://mikroverk.github.io/esp32sim/) WebAssembly emulator — same QuickJS-NG engine and real firmware rendering pipeline as the board, self-hosted via CI (fw-sync workflow). Verified booting to the launcher home screen; no hot reload in this mode.

### Host Simulator

Preview without a board: `node tools/simulator/sim.js examples/counter/app.js`, then open
`http://localhost:8765`. Created projects can use `npm run sim` while this repository
checkout is available. The browser replays prelude UI messages, updates on save, and sends
button clicks back to the app. Final visual and performance checks still need the device;
see [simulator details](docs/build.md#host-simulator).

### Headless network acceptance (esp-emu)

[esp-emu](https://github.com/espressif/esp-emulator) (Espressif's official
emulator, v1.2.0+) boots the **same merged flash image** with a virtual
WPA2 soft AP and user-mode NAT: `tools/emu-net/run.sh examples/net_check`
builds the image, runs the firmware headless, and asserts a fixed serial
protocol (`[NETCHECK] init/connect/ip PASS`) — so WiFi stack changes get a
repeatable acceptance gate without a board. The `net_check` app
([examples/net_check](examples/net_check/app.js)) prints each step as
`[NETCHECK] <step> <PASS|FAIL>`; any failure exits non-zero with the serial
log under `artifacts/emu-net/`. Division of labor: **esp32sim** owns visual
acceptance (CO5300 frame PNGs), **esp-emu** exercises the virtual network path and optional TF probe. The recorded r144
run still fails WiFi association, and the r142 TF probe fails at card initialization;
neither is accepted on hardware. Install: see
[tools/emu-net/README.md](tools/emu-net/README.md).

## Examples

### 1. Hello Lume — signals-driven counter

The "hello world" that proves the whole loop: touch → signal → screen.

```js
const count = signal(0);

View({ style: {
  display: 'flex', flexDirection: 'column',
  justifyContent: 'center', alignItems: 'center',
  width: '100%', height: '100%', gap: 16,
  background: '#0B1E3F', borderRadius: 12,
}}, [
  Text({ text: () => 'taps: ' + count(), style: { color: '#FFFFFF' } }),
  Button({ title: '+1', onPress: () => count.set(count() + 1) }),
]);
```

No `setState`, no re-render, no diff on the hot path: `count.set()` flows straight
into a native text update. Signals connect reactive values to on-screen attributes
directly.

### 2. Device monitor — live hardware telemetry

Canvas gauges plus reactive text, driven by the `lume.*` hardware APIs:

```js
var battGauge = Canvas({ width: 196, height: 140, onDraw: function (ctx) {
  var pct = clamp(battPct(), 0, 100);
  gaugeFrame(ctx, 196, 140);
  var lit = Math.round(12 * pct / 100);
  /* 12-segment dial: dim dots for the unlit segments, colored when lit */
  ...
  ctx.text(84, 56, Math.round(pct) + '%', monitorTheme.colors.text, 14);
  ctx.text(76, 80, battVolts(), monitorTheme.colors.textDim, 14);
} });

Text({ text: function () { return 'WiFi ' + netLine() + ' / BLE ' + bleLine(); } });
```

Battery / charger state, die temperature, IMU tilt, WiFi/BLE and storage — all read
through `lume.pmic` / `lume.imu` / `lume.net` and pushed into signals at 2 Hz.
Full source: [examples/device_monitor/app.js](examples/device_monitor/app.js).

### 3. Files — a complete file manager app

TF-card directory browsing with the Fs API: create a folder, preview a text file,
delete with confirmation, virtualized `List` whose rows keep the name on the left and
the row action on the right, lifecycle-aware refresh.

```js
function loadDir(path) {
  const clean = path.replace(/\/+$/, '') || '/';   // LittleFS rejects a trailing '/'
  const list = Fs.list(clean);
  if (typeof list === 'number') { notify('Read failed: ' + list); return; }
  entries.set(list.map(name => ({ name: name, isDir: isDirPath(path + name) })));
  cwd.set(clean === '/' ? '/' : clean + '/');
}
```

Full source: [examples/files/app.js](examples/files/app.js).

### 4. Hardware one-liners

```js
// Battery telemetry → UI
Text({ text: () => 'battery: ' + lume.pmic.battPercent() + '%' });

// IMU tilt → gravity direction for the app (m/s²)
const s = lume.imu.read();            // { ax, ay, az, gx, gy, gz } | null

// Voice memo: mic → PSRAM → TF card → speaker
const clip = lume.audio.record(5);
if (typeof clip !== 'number') {
  lume.storage.Fs.write('/memo.pcm', clip);
  lume.audio.play(lume.storage.Fs.readBinary('/memo.pcm'));
}

// WiFi + HTTP
lume.net.connect('SSID', 'password');
const res = lume.net.httpGet('http://api.example.com/weather');

// BLE peripheral (NimBLE, Nordic UART Service shape) — poll, no callbacks
lume.ble.start('Lume');
lume.system.setInterval(() => {
  const msg = lume.ble.read();   // string | null (empty) | negative error code
  if (typeof msg === 'string') lume.ble.write('echo:' + msg.slice(0, 12));
}, 100);

// Settings that survive power loss
lume.storage.kv.set('brightness', 70);

// Auto-sleep with touch wake
lume.power.sleepNow();                // touch the screen to wake up
```

All hardware namespaces follow the same contract: `0` = success, negative = error
code, and every failure mode is documented in [`runtime/types/lume.d.ts`](runtime/types/lume.d.ts).

## Feature highlights

- **Signals reactivity** — value changes flow straight to on-screen attributes; no VDOM
  diff on the hot path ([design notes](docs/reactivity-design.md))
- **CSS-style flex layout** — flexDirection/justifyContent/alignItems/gap/padding and
  percentage sizing, solved by the selected native renderer
- **Canvas** — JS drawing context (rects/lines/circles/text) inside the flex layout,
  signal-driven repaint, PSRAM-backed buffer
- **Animations** — CSS-style `transition` on signal-bound attributes plus imperative
  `lume.anim.to()` tweens with completion callbacks
- **Gestures** — tap / swipe / longpress / pan streams with scroll coexistence
- **Lifecycle** — onStart/onPause/onResume/onBack; bundles are fully disposed on hot reload
- **Themes** — named color tokens, one-call dark/light switch that repaints referenced attrs
- **Network time** — `lume.system.setTimeNtp()` syncs the wall clock after WiFi gets an IP; clock, clock_round, watchface, and weather use it, with app-specific fallback behavior
- **Storage and utilities** — TF card access through `lume.storage.Sd`, plus `lume.crypto`, `lume.compress`, and `lume.fft` APIs
- **Round-screen layout** — optional `lume.ui.shell.SafeArea` places content inside the inscribed square on a round display
- **Event-driven rendering loop** — the render task waits for work or the next touch poll; power savings still require board measurement
- **Network tooling** — WiFi OTA uses HMAC authentication; `tools/emu-net/run.sh` provides a headless virtual WiFi gate, whose association is still failing in the recorded esp-emu v1.2.0 run
- **Auto-sleep** — idle timeout into light sleep, touch wakes the screen (ext0 on the
  touch INT pin)
- **Screenshot debugging** — `lume screenshot` grabs the live panel frame over the
  same USB/WiFi push channel and writes a CRC-verified BMP, no extra tooling

## Hardware target

First-class board support:

- **Waveshare ESP32-S3-Touch-AMOLED-2.16** (ESP32-S3, 16MB flash, 8MB PSRAM,
  2.16" 480×480 QSPI AMOLED CO5300, CST9220 touch, AXP2101 PMIC, QMI8658 IMU,
  ES8311 codec + ES7210 mic, 32GB TF card over SPI)

Board support currently targets the Waveshare ESP32-S3-Touch-AMOLED-2.16 only;
a board abstraction layer for additional targets is not implemented yet.

## Status

Active development — M1/M2/M3 code complete; M4 tooling and the first M5 shell
components are in progress.

| Milestone | State |
|---|---|
| **M1 — minimal loop** (engine, touch→JS, declarative UI, hot reload) | ✅ code complete |
| **M2 — hardware API surface** (GPIO/PWM/ADC, power, IMU, WiFi+HTTP, KV, files, audio, TF card, crypto, compress, FFT, SNTP) | ✅ code complete |
| **M3 — declarative UI completeness** (flex, styles, animation, canvas, gestures, lifecycle, themes, virtualized lists, images, SafeArea) | ✅ code complete |
| **M4 — tooling** (`lume` CLI ✅, host simulator ✅, WiFi OTA code complete + HMAC auth ✅, esp-emu network runner available (r144 association still failing) / on-device radio check pending) | 🚧 |
| **M5 — ecosystem** (component library, launcher shell including SafeArea, board abstraction) | 🚧 13 optional JS shell components + bilingual docs site landed; board abstraction not started |

> **Honesty note**: "code complete" means compiles green, host-tested, and reviewed.
> On-device acceptance (visuals, touch feel, sleep current, radio range) is pending
> board bring-up and tracked per-item in [docs/board-acceptance.md](docs/board-acceptance.md)
> (built in r265; [docs/roadmap.md](docs/roadmap.md) keeps the historical registrations).

Documentation: [docs/roadmap.md](docs/roadmap.md) ·
[reactivity design](docs/reactivity-design.md) ·
[hardware API contract](docs/hardware-api.md) ·
[known simplifications](docs/KNOWN-SIMPLIFICATIONS.md)

## License

MIT
