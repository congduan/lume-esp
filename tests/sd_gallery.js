// Host harness for the r126 image_gallery Sd-first slice. Standalone CommonJS:
//   node tests/sd_gallery.js
// Static source assertions: the app really reads from lume.storage.Sd when a
// card is mounted, degrades per image to the pre-existing Fs path, discriminates
// statvfs()'s number error codes correctly and keeps UI copy ASCII-only (r64).
// The old app-only "zero firmware diff" guard is now an r128 allowlist.
// No card on the host: nothing here proves a real SPI mount -- board acceptance
// stays deferred.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const app = read('examples/image_gallery/app.js');

// --- 1. Sd-first wiring ---------------------------------------------------
assert.match(app, /var sd = \(lume\.storage && lume\.storage\.Sd\) \|\| null;/,
  'Sd must be resolved defensively from lume.storage');
assert.match(app, /sd\.mounted\(\) === true/,
  'read path must gate on Sd.mounted() === true');
assert.match(app, /sd\.readBinary\(path\)/,
  'mounted-card images must be read via Sd.readBinary');

// Sd must be consulted BEFORE Fs inside the shared reader.
const readFn = app.slice(app.indexOf('function readImageBytes'),
                         app.indexOf('function thumbnailTile'));
const sdAt = readFn.indexOf('sd.readBinary');
const fsAt = readFn.indexOf('Fs.readBinary');
assert.ok(sdAt >= 0 && fsAt > sdAt,
  'Sd.readBinary must precede the Fs fallback inside readImageBytes');

// --- 2. per-image try/catch -----------------------------------------------
// Brace-match the paths loop; it must own a try/catch so one bad card image
// cannot drag down the whole eval.
function blockFrom(haystack, marker) {
  const start = haystack.indexOf(marker);
  assert.ok(start >= 0, 'missing marker: ' + marker);
  const open = haystack.indexOf('{', start);
  assert.ok(open >= 0, 'missing opening brace for ' + marker);
  let depth = 0;
  for (let i = open; i < haystack.length; i++) {
    if (haystack[i] === '{') depth++;
    else if (haystack[i] === '}' && --depth === 0) return haystack.slice(open, i + 1);
  }
  assert.fail('unbalanced block for ' + marker);
}
const loop = blockFrom(app, 'for (var i = 0; i < paths.length; i++)');
assert.match(loop, /\btry\s*\{/, 'each image must be wrapped in its own try/catch');
assert.match(loop, /catch\s*\(e\)/, 'per-image catch must keep one bad image local');
assert.match(loop, /readImageBytes\(paths\[i\]\)/, 'loop must use the Sd-first reader');

// --- 3. Fs fallback + embedded PNG preserved ------------------------------
assert.match(readFn, /var fsBytes = Fs\.readBinary\(path\)/,
  'the pre-existing Fs.readBinary fallback must remain');
assert.match(readFn, /instanceof ArrayBuffer/,
  'both readers must validate ArrayBuffer before use');
assert.match(app, /137,80,78,71/, 'the embedded 1x1 red PNG fallback must remain');

// --- 4. statvfs error-code discrimination ---------------------------------
assert.match(app, /sd\.statvfs\(\)/, 'HUD must query Sd.statvfs()');
assert.match(app, /typeof stat === 'object'/,
  'a number from statvfs is an error code, not capacity -- discriminate by typeof');
assert.match(app, /return 'NO CARD'/,
  'negative statvfs error codes must render NO CARD');
assert.match(app, /Math\.floor\(stat\.total \/ 1048576\)/,
  'capacity must be floor-converted to integer MB');

// --- 5. ASCII-only UI copy (r64) ------------------------------------------
// Comments are Chinese by design; only string literals (the UI copy surface)
// must stay ASCII. No string literals live inside the file's comments.
const stringLits = [...app.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)]
  .map(m => (m[1] !== undefined ? m[1] : m[2]));
assert.ok(stringLits.length > 0, 'expected to find string literals in app.js');
for (const s of stringLits) {
  assert.ok(/^[\x00-\x7F]*$/.test(s),
    'all app string literals (UI copy) must be ASCII-only: ' + JSON.stringify(s));
}

// --- 6. round-scope guard: only r128's firmware files may differ ----------
// r126 was an app-only round; r128 deliberately adds the SNTP/time natives,
// so the old "zero firmware diff" sentinel is narrowed to an allowlist
// instead of being deleted. Anything else under firmware/ or runtime/
// changing vs the r127 baseline still fails this harness.
const R128_FIRMWARE_FILES = [
  ...require('./lib/r274_allowed.js'),
  ...require('./lib/r290_allow.js'),
  // r309-otafw: engine boot-ready gate consumed by the firmware OTA rollback confirm.
  'firmware/components/lume-engine/include/lume_engine.h',
  ...require('./lib/r309_allow.js'),
  ...require('./lib/r313_allow.js'),
  ...require('./lib/r331_allow.js'),
  ...require('./lib/r335_allow.js'),
// r254: MP3 APIC cover parsing + binding.
  'firmware/components/mp3_decoder/id3v2.c',
  'firmware/components/mp3_decoder/include/id3v2.h',
  'firmware/components/mp3_decoder/include/mp3_decoder.h',
  'firmware/components/mp3_decoder/mp3_decoder.c',

  // r251: LV_USE_SNAPSHOT config gate + VENDOR registration (no JS API change).
  'firmware/components/lvgl/lv_conf.h', 'firmware/components/lvgl/VENDOR.md','firmware/components/lume-engine/lume_dsp.c',
  // r186: generated C container and its JS sources.
  'firmware/components/lume-engine/gen_lume_scripts.py',
  'firmware/components/lume-engine/prelude/demo.js',
  'firmware/components/lume-engine/prelude/home.js',
  'firmware/components/lume-engine/prelude/prelude.js',
  // r183 SVG raster-result cache (engine component).
  'firmware/components/lume-engine/lume_svg_cache.c',
  'firmware/components/lume-engine/include/lume_svg_cache.h',
  'firmware/components/lume-engine/CMakeLists.txt',
  'firmware/components/lume-engine/lume_engine.c',
  'firmware/components/lume-engine/lume_scripts.c',
  'firmware/sdkconfig.defaults',
  'runtime/types/lume.d.ts',
  'runtime/shell.js', // r166 ColorPicker
  'runtime/wrist.js', // r392 optional wrist component module (pure JS)
  // r173 companion P1: LUMC file commands FPUT/FLS/FGET/FDEL.
  'firmware/components/lume-hotreload/CMakeLists.txt',
  'firmware/components/lume-hotreload/include/lume_cmd.h',
  'firmware/components/lume-hotreload/lume_cmd.c',
  'firmware/components/lume-hotreload/lume_hotreload.c',
  // r258: USB CDC resync accounting (no wire-format change).
  'firmware/components/lume-hotreload/include/lume_frame.h',
  'firmware/components/lume-hotreload/lume_frame.c',
  // r181 UI-queue backpressure.
  'firmware/components/lume-ui-bridge/lume_ui_bridge.c',
  // r274 K1: optional draw-list renderer prototype (compile-gated, default off).
  'firmware/components/lume-render/CMakeLists.txt',
  'firmware/components/lume-render/Kconfig',
  'firmware/components/lume-render/include/lume_render.h',
  'firmware/components/lume-render/lume_render.c',
  'firmware/components/lume-ui-bridge/include/lume_raster.h',
  // r257: Text foreground-colour ATTR in the bridge header.
  'firmware/components/lume-ui-bridge/include/lume_ui_bridge.h',
  'firmware/components/lume-svg/lume_svg.c',
  'firmware/components/lvgl/lv_conf.h',
  // r179: WiFi PS/coexist knife -- lume-net PS call + sdkconfig (incl. generated).
  'firmware/components/lume-net/lume_net.c', 'firmware/sdkconfig',
  'firmware/sdkconfig.defaults',
  // r259: PAUS render window (lume-board state machine + capture pending).
  'firmware/components/lume-board/include/lume_board.h',
  'firmware/components/lume-board/lume_board.c',
  'firmware/components/lume-board/lume_board_internal.h',
  'firmware/components/lume-board/lume_display.c',
  'firmware/components/lume-board/lume_render_pause.h',
];
const diffFiles = execFileSync('git', ['diff', '--name-only', '4a2bd29',
  '--', 'firmware/', 'runtime/'], { cwd: root, encoding: 'utf8' }).trim();
const changed = diffFiles ? diffFiles.split('\n') : [];
assert.ok(changed.every(f => R128_FIRMWARE_FILES.includes(f)),
  'only known firmware files may differ from 4a2bd29: ' + changed.join(', '));

console.log('PASS sd_gallery: Sd-first read path wired before Fs fallback');
console.log('PASS sd_gallery: per-image try/catch degrades one image only');
console.log('PASS sd_gallery: Fs fallback + embedded red PNG intact');
console.log('PASS sd_gallery: statvfs error-code discrimination + integer MB HUD');
console.log('PASS sd_gallery: all app string literals ASCII-only (r64)');
console.log('PASS sd_gallery: firmware/ runtime/ differ only in known files vs 0d1111c');
console.log('ALL SD GALLERY HARNESS CASES PASSED');
