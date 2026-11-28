/*
 * Host harness for examples/device_monitor (r240 playground registration).
 *
 *   node tests/device_monitor.js
 *
 * Three things are pinned here, without a board:
 *   1. Every lume.* API the app calls exists in the real browser stub layer
 *      (website/playground/runtime.js), executed in a Node vm with the real
 *      firmware prelude. A missing stub would be a TypeError at eval time.
 *   2. The signal refresh path: onStart() -> refresh() reads each API and the
 *      resulting text nodes carry the stub-derived values. Injected net/ble/
 *      imu/kv overrides prove the values really flow through refresh(), not
 *      through the initial placeholder text.
 *   3. Geometry at both native resolutions: 480 keeps the authored pixel
 *      values; 466 takes the r230-corrected __A_* scaling path plus the r240
 *      compact round layout (196x140 canvas -> 190x136, 204x127 card ->
 *      143x101) so every text line stays inside the 466 visible circle.
 *
 * No firmware build, no hardware metrics: this is a host-only guard.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp, prelude } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'examples/device_monitor/app.js'), 'utf8');
const RUNTIME = fs.readFileSync(path.join(ROOT, 'website/playground/runtime.js'), 'utf8');

/* The complete set of native/browser lume.* entry points used by the app.
 * lume.theme/app/system/gesture are JS wrappers defined in the prelude; they
 * are probed here too so a prelude regression is caught by the same test. */
const API_PATHS = [
  'pmic.battPercent', 'pmic.battVoltageMv', 'pmic.vbusVoltageMv',
  'pmic.usbConnected', 'pmic.chargingStatus', 'pmic.dieTempRaw',
  'imu.read', 'net.status', 'ble.status',
  'storage.Fs.mounted', 'storage.kv.keys',
  'setAttr', 'system.setInterval', 'system.clearInterval',
  'app.onStart', 'app.onPause', 'app.onResume', 'gesture.on', 'theme.set',
];

function browserStub() {
  const sandbox = {
    window: { LUME_PRELUDE: prelude },
    setInterval, clearInterval, setTimeout, clearTimeout, console,
    document: { querySelector: () => null },
    TextDecoder, Image: function () {},
    Math, Date, JSON, String, Number, Boolean, Array, Object,
    ArrayBuffer, DataView, Uint8Array, Uint16Array, Float32Array,
  };
  vm.createContext(sandbox);
  vm.runInContext(RUNTIME, sandbox, { filename: 'playground-runtime.js' });
  return sandbox;
}
function session(sandbox, script, options = {}) {
  let error = null;
  const s = sandbox.window.LumePlaygroundSession(script, {
    screen: { w: options.w || 480, h: options.h || 480 },
    onError: e => { error = e; },
    ...options.stubs,
  });
  return { s, error: () => error };
}
function textAttrs(s) {
  return s.messages.filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string').map(m => m[3]);
}

// 1. stub API existence, probed through the real browser stub layer.
{
  const sandbox = browserStub();
  const probe = 'var __p=' + JSON.stringify(API_PATHS) + ';' +
    '__p.forEach(function(p){var v=lume,a=p.split(".");' +
    'for(var i=0;i<a.length;i++){v=v&&v[a[i]];}' +
    'Text({text:p+"="+(typeof v==="function"?"fn":"missing")});});';
  const { s, error } = session(sandbox, probe);
  assert.equal(error(), null, `probe threw: ${error() && error().stack}`);
  const seen = {};
  for (const t of textAttrs(s)) {
    const i = t.indexOf('=');
    if (i > 0 && API_PATHS.includes(t.slice(0, i))) seen[t.slice(0, i)] = t.slice(i + 1);
  }
  assert.equal(seen['pmic.battPercent'], 'fn');
  for (const p of API_PATHS) assert.equal(seen[p], 'fn', `${p} missing in browser stub: ${seen[p]}`);
  s.destroy();
  console.log(`PASS stub API existence (${API_PATHS.length}/${API_PATHS.length} lume.* paths are functions)`);
}

// 2. signal refresh path: injected values must reach the rendered text nodes.
{
  const sandbox = browserStub();
  const { s, error } = session(sandbox, SOURCE, {
    w: 466, h: 466,
    stubs: {
      net: { status: () => ({ state: 3, ip: '192.168.1.7' }) },
      ble: { status: () => ({ state: 2, connected: true, mtu: 64 }) },
      imu: { read: () => ({ ax: 0, ay: 0, az: 9.8, gx: 0, gy: 0, gz: 0 }) },
      kv: { keys: () => ['a', 'b', 'c'] },
    },
  });
  assert.equal(error(), null, `app threw in browser stub: ${error() && error().stack}`);
  const texts = textAttrs(s);
  // PMIC stubs: battPercent 80, voltage 3980 mV, VBUS 5020 mV, charge state 2=CC, raw 6900 -> 40.7 C.
  assert(texts.includes('80%'), 'battPercent did not reach the signal');
  assert(texts.some(t => t.includes('USB 5.02 V  CC')), 'VBUS/chargingStatus did not reach the signal');
  assert(texts.some(t => t.includes('40.7 C')), 'dieTempRaw did not reach the signal');
  // Injected overrides prove each refresh() read really happened.
  assert(texts.some(t => t.includes('0.00  0.00  9.80')), 'imu.read did not reach the signal');
  assert(texts.some(t => t.includes('got ip  192.168.1.7')), 'net.status did not reach the signal');
  assert(texts.some(t => t.includes('BLE linked  mtu 64')), 'ble.status did not reach the signal');
  assert(texts.some(t => t.includes('fs ok  3 kv')), 'storage.Fs/kv did not reach the signal');
  // Placeholders exist before refresh, real values after: both must be present.
  assert(texts.includes('reading...'), 'no pre-refresh placeholder found');
  assert.equal(texts.filter(t => t === 'LIVE SENSOR').length, 4, 'expected four metric cards');
  // Four cards + root are pressable; press dispatch must not throw.
  const pressIds = s.messages.filter(m => m[0] === 'press').map(m => m[1]);
  assert.equal(pressIds.length, 5, `expected 5 pressable nodes, got ${pressIds.length}`);
  for (const id of pressIds) s.press(id);
  assert.equal(error(), null, `press dispatch threw: ${error() && error().stack}`);
  s.destroy();
  console.log('PASS signal refresh path (PMIC/IMU/net/BLE/storage -> text signals, 5 press targets)');
}

// 3. geometry at both native resolutions, through the real firmware prelude.
function geometry(screen) {
  const h = runApp(SOURCE, { screen: { w: screen, h: screen } });
  const nodes = new Map();
  for (const m of h.messages) {
    // create = ['create', id, kind, parent, width, height]; Canvas intrinsic
    // pixel size lives in args 4/5, while View/Text sizes arrive as attrs.
    if (m[0] === 'create') nodes.set(m[1], { kind: m[2], w: m[4], h: m[5], attrs: {} });
    else if (m[0] === 'attr') {
      const n = nodes.get(m[1]);
      if (n) n.attrs[m[2]] = m[3];
    }
  }
  const list = [...nodes.values()];
  const canvases = list.filter(n => n.kind === 3).map(n => `${n.w}x${n.h}`).sort();
  const cards = list.filter(n => n.kind === 0 && n.attrs[2] >= 100 && n.attrs[3] >= 100)
    .map(n => `${n.attrs[2]}x${n.attrs[3]}`).sort();
  const fonts = list.filter(n => n.kind === 1 && typeof n.attrs[55] === 'number').map(n => n.attrs[55]);
  return { canvases, cards, minFont: fonts.length ? Math.min(...fonts) : null, messages: h.messages.length };
}
{
  const g480 = geometry(480);
  assert.deepEqual(g480.canvases, ['196x140', '196x140'], `480 canvas geometry: ${g480.canvases}`);
  assert.equal(g480.cards.filter(c => c === '204x127').length, 4, `480 cards: ${g480.cards}`);
  assert.equal(g480.minFont >= 12, true, `480 min font ${g480.minFont} < 12`);
  console.log(`PASS 480 geometry (canvas=${g480.canvases.join(',')}, cards=4x204x127, minFont=${g480.minFont})`);
}
{
  const g466 = geometry(466);
  assert.deepEqual(g466.canvases, ['190x136', '190x136'], `466 canvas geometry: ${g466.canvases}`);
  assert.equal(g466.cards.filter(c => c === '143x101').length, 4, `466 cards: ${g466.cards}`);
  assert.equal(g466.minFont >= 12, true, `466 min font ${g466.minFont} < 12`);
  console.log(`PASS 466 geometry (canvas=${g466.canvases.join(',')}, cards=4x143x101, minFont=${g466.minFont})`);
}

// ASCII discipline: no firmware-font-hostile literal introduced by this app.
assert(!/[^\x00-\x7F]/.test(SOURCE), 'device_monitor/app.js contains non-ASCII text');
console.log('PASS ASCII-only source');
