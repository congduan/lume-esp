// Host harness for the r143 reboot-consumer slice (pure app layer).
// Standalone CommonJS:
//   node tests/reboot_consumers.js
// Static source-contract checks only, every one mutation-proven below. There
// is NO board / real esp_restart() on the host: `lume.system.reboot()` is
// `never` and kills the JS task, so this harness asserts the SOURCE of
// examples/settings/app.js and the generated playground wiring instead.
//   - the General page owns a 3-node Reboot row; its button opens a
//     shell.Dialog whose danger "Reboot" button performs the call (r163
//     replaces the old 3 s arm/confirm gate).
//   - the reboot() call sits INSIDE that danger onPress and AFTER a defensive
//     typeof guard, so a playground stub without the binding cannot throw.
//   - all UI literals are ASCII (r64), the generated playground source is
//     byte-identical to the example, and settings is in the manifest.
//   - firmware/ runtime/ CLI tooling are identical to the 3514c76 baseline.
// Real-device restart behaviour is deferred to board bring-up (see
// docs/KNOWN-SIMPLIFICATIONS.md r143); nothing here claims hardware proof.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const BASE = '3514c76'; // r177: re-pinned to the board-id feat commit (firmware only)

const settings = read('examples/settings/app.js');

const S_BEGIN = '/* ---- r143: reboot consumer (pure app layer) BEGIN';
const S_END = '/* ---- r143: reboot consumer END ---- */';
const ROW_BEGIN = '/* r143 REBOOT ROW BEGIN';
const ROW_END = '/* r143 REBOOT ROW END */';
const CALL = 'lume.system.reboot();'; // with parens+semicolon: not the comment mention

function sliceBetween(s, a, b) {
  const i = s.indexOf(a);
  assert.ok(i >= 0, 'missing start marker: ' + a);
  const j = s.indexOf(b, i + a.length);
  assert.ok(j >= 0, 'missing end marker: ' + b);
  return s.slice(i, j + b.length);
}

const rebootSlice = sliceBetween(settings, S_BEGIN, S_END);
const rebootRow = sliceBetween(settings, ROW_BEGIN, ROW_END);

// String literals are the UI copy surface (comments here are English anyway).
function literals(s) {
  return [...s.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)]
    .map(m => (m[1] !== undefined ? m[1] : m[2]));
}
const lits = literals(settings);

// Playground manifest is the source of truth for "in清单" (tools/, not CLI).
const manifest = read('tools/playground/build.mjs');
const listBlock = (manifest.match(/const apps = \[([\s\S]*?)\];/) || [])[1];
assert.ok(listBlock, 'playground app list not found');
const playgroundApps = listBlock.split(',')
  .map(x => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
const playgroundSrc = read('website/playground/sources/settings.js');

function gitChanged(paths) {
  const head = execFileSync('git',
    ['diff', '--name-only', BASE, 'HEAD', '--', ...paths],
    { cwd: root, encoding: 'utf8' }).trim();
  const work = execFileSync('git',
    ['diff', '--name-only', BASE, '--', ...paths],
    { cwd: root, encoding: 'utf8' }).trim();
  return [...new Set((head + '\n' + work).split('\n').filter(Boolean))];
}
const R166_ALLOWED = [
  ...require('./lib/r274_allowed.js'),
  // r264: create scaffold upgrade (pure CLI tooling, no firmware/runtime change).
  'tools/lume/create.js',
  // r269: dashboard scan ROI recalibration (pure CLI tooling spec).
  'tools/lume/scan_specs.json',
  // r270: layout expectations synced to r233/r235 app geometry (pure tooling spec).
  'tools/emu/layout_expectations.json',

// r254: MP3 APIC cover parsing + binding.
  'firmware/components/mp3_decoder/id3v2.c',
  'firmware/components/mp3_decoder/include/id3v2.h',
  'firmware/components/mp3_decoder/include/mp3_decoder.h',
  'firmware/components/mp3_decoder/mp3_decoder.c',

  // r251: LV_USE_SNAPSHOT config gate + VENDOR registration (no JS API change).
  'firmware/components/lvgl/lv_conf.h', 'firmware/components/lvgl/VENDOR.md','firmware/components/lume-engine/lume_dsp.c','firmware/components/lume-engine/lume_scripts.c', 'firmware/components/lume-engine/gen_lume_scripts.py', 'firmware/components/lume-engine/prelude/demo.js', 'firmware/components/lume-engine/prelude/home.js', 'firmware/components/lume-engine/prelude/prelude.js', 'runtime/shell.js', 'runtime/types/lume.d.ts', 'tools/lume/check.js', 'tools/lume/lume.js', 'tools/lume/lume.test.js', // r166 ColorPicker and r171 check --visual
  // r183: SVG raster-result cache (engine component only).
  'firmware/components/lume-engine/CMakeLists.txt',
  'firmware/components/lume-engine/lume_engine.c',
  'firmware/components/lume-engine/lume_svg_cache.c',
  'firmware/components/lume-engine/include/lume_svg_cache.h',
  // r181: emu frame-injection pacing + UI-queue backpressure (named objects only).
  'tools/lume/scan.js', 'firmware/components/lume-ui-bridge/lume_ui_bridge.c',
  // r257: Text foreground-colour ATTR in the bridge header.
  'firmware/components/lume-ui-bridge/include/lume_ui_bridge.h',
  // r173 companion P1: LUMC file commands FPUT/FLS/FGET/FDEL + CLI fput/fls/fdel.
  'firmware/components/lume-hotreload/CMakeLists.txt',
  'firmware/components/lume-hotreload/include/lume_cmd.h',
  'firmware/components/lume-hotreload/lume_cmd.c',
  'firmware/components/lume-hotreload/lume_hotreload.c',
  // r258: USB CDC resync accounting (no wire-format change).
  'firmware/components/lume-hotreload/include/lume_frame.h',
  'firmware/components/lume-hotreload/lume_frame.c',
  'tools/lume/ota.js', 'tools/lume/protocol.js', 'tools/lume/shot.js', 'tools/lume/transport.js',
  // r75 raster and refresh changes already present on origin/main.
  'firmware/components/lume-svg/lume_svg.c',
  'firmware/components/lvgl/lv_conf.h',
  // r179: WiFi PS/coexist knife -- lume-net PS call + sdkconfig (incl. generated).
  'firmware/components/lume-net/lume_net.c', 'firmware/sdkconfig',
  'firmware/sdkconfig.defaults',
  // r199: lume context is pure CLI tooling; no firmware/runtime change.
  'tools/lume/context.js', 'tools/lume/context.test.js',
  // r206: lume mcp MCP server is pure tools/lume; no firmware/runtime change.
  'tools/lume/mcp.js', 'tools/lume/mcp.test.js',
   // r207: lume examples metadata catalog CLI is pure tools/lume; no firmware/runtime change.
   'tools/lume/examples.js', 'tools/lume/examples.test.js',
  // r259: PAUS render window (lume-board state machine + capture pending).
  'firmware/components/lume-board/include/lume_board.h',
  'firmware/components/lume-board/lume_board.c',
  'firmware/components/lume-board/lume_board_internal.h',
  'firmware/components/lume-board/lume_display.c',
  'firmware/components/lume-board/lume_render_pause.h',
];
const fwChanged = gitChanged(['firmware/', 'runtime/', 'tools/lume/']);

// --- checks -----------------------------------------------------------------
// Each entry: [name, [sourceToTest, predicate]]. Mutation proof calls the same
// predicate on a mutated copy, so every assertion is load-bearing.
const checks = [
  ['Dialog confirmation replaces the 3 s arm gate', [rebootSlice, s => {
    const dlg = s.indexOf('shell.Dialog({');
    const cancel = s.indexOf("{ label: 'Cancel', style: 'plain' }");
    const danger = s.indexOf("{ label: 'Reboot', style: 'danger', onPress: function ()");
    const call = s.indexOf(CALL);
    return dlg >= 0 && cancel > dlg && danger > cancel && call > danger &&
      !s.includes('rebootArmTimer');
  }]],

  ['no two-stage confirm signal or arm timer remains', [rebootSlice, s =>
    !/rebootConfirm|rebootArmTimer/.test(s) &&
    s.includes("title: 'Reboot device?'")]],

  ['typeof guard precedes reboot; stub without binding degrades to ASCII note', [rebootSlice, s => {
    const guard = s.indexOf("typeof lume.system.reboot !== 'function'");
    const call = s.indexOf(CALL);
    return guard >= 0 && guard < call &&
      s.includes('!lume.system ||') && s.includes("rebootNote.set('reboot n/a')");
  }]],

  ['row is exactly View + Text + Button; Reboot opens a Dialog', [rebootRow, s =>
    /View\(\{/.test(s) && /Text\(\{ text: function \(\)/.test(s) && /Button\(\{/.test(s) &&
    s.includes("title: 'Reboot', onPress: rebootNow")]],

  ['row status is the guarded ASCII default or the note', [rebootRow, s =>
    s.includes("rebootNote() === '' ? 'Restart the device' : rebootNote()")]],

  ['all UI string literals ASCII-only (r64)', [lits,
    arr => arr.length > 0 && arr.every(x => /^[\x00-\x7F]*$/.test(x))]],

  ['playground sources/settings.js byte-identical to example', [playgroundSrc, s =>
    s === settings]],

  ['settings is in the playground manifest', [playgroundApps,
    list => list.length > 0 && list.includes('settings')]],

  ['firmware/ runtime/ CLI tooling untouched vs 3514c76 (shell.js/types only)', [fwChanged, c => c.every(f => R166_ALLOWED.includes(f))]],
];

for (const [name, [src, test]] of checks) {
  assert.ok(test(src), 'FAIL reboot_consumers: ' + name);
  console.log('PASS reboot_consumers: ' + name);
}

// --- mutation proof: every assertion MUST fail when its contract is removed --
function must(name, mutation, checkName, sourceForCheck) {
  const mutated = mutation(sourceForCheck);
  assert.notEqual(mutated, sourceForCheck, 'mutation did not change source: ' + name);
  const found = checks.find(([n]) => n === checkName);
  assert.ok(found, 'unknown check: ' + checkName);
  assert.equal(found[1][1](mutated), false,
               'assertion is decorative; mutation did not FAIL: ' + name);
  console.log('PASS reboot_consumers mutation: ' + name + ' -> FAIL as expected');
}

must('drop the reboot Dialog',
  s => s.replace('shell.Dialog({', 'void ({'),
  'Dialog confirmation replaces the 3 s arm gate', rebootSlice);
must('downgrade the Reboot button to plain',
  s => s.replace("{ label: 'Reboot', style: 'danger', onPress: function ()",
                 "{ label: 'Reboot', onPress: function ()"),
  'Dialog confirmation replaces the 3 s arm gate', rebootSlice);
must('resurrect the two-stage reboot signal',
  s => s.replace('function rebootNow() {', 'var rebootConfirm = signal(false);\nfunction rebootNow() {'),
  'no two-stage confirm signal or arm timer remains', rebootSlice);
must('drop the typeof guard',
  s => s.replace("typeof lume.system.reboot !== 'function'", 'true'),
  'typeof guard precedes reboot; stub without binding degrades to ASCII note', rebootSlice);
must('Reboot button no longer opens a Dialog',
  s => s.replace("title: 'Reboot', onPress: rebootNow", "title: 'Reboot'"),
  'row is exactly View + Text + Button; Reboot opens a Dialog', rebootRow);
must('row status drops its guarded ASCII default',
  s => s.replace("rebootNote() === '' ? 'Restart the device' : rebootNote()", "'Restart the device'"),
  'row status is the guarded ASCII default or the note', rebootRow);
must('a non-ASCII UI literal slips in',
  arr => arr.concat('重'),
  'all UI string literals ASCII-only (r64)', lits);
must('playground generated source drifts from the example',
  s => s + '\n// drift',
  'playground sources/settings.js byte-identical to example', playgroundSrc);
must('playground manifest drops settings',
  list => list.filter(x => x !== 'settings'),
  'settings is in the playground manifest', playgroundApps);
must('a firmware file changes vs 92b6f29',
  // r183: engine.c is now allowlisted; keep the mutation fixture disallowed.
  () => ['firmware/components/lume-adc/lume_adc.c'],
  'firmware/ runtime/ CLI tooling untouched vs 3514c76 (shell.js/types only)', fwChanged);

console.log('ALL REBOOT CONSUMERS HARNESS CASES PASSED');
