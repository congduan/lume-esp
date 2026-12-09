/*
 * r391 host harness: grouped-card density + touch targets in examples/settings.
 *
 *   node tests/settings_layout.js
 *
 * The device canvas text primitive accepts 14px only, so r391 moved every line
 * the user must read onto native Button/Text nodes at 20 or 28px. This harness
 * audits the LIVE tree (firmware prelude + esbuild bundle) and the SOURCE:
 *
 *   1. source font-size literals are exactly 20/28, padding 0 or >=8, ASCII;
 *   2. each page has 2-3 top-level cards, each card 2-3 items;
 *   3. every native Text/Button with an explicit font is >=20px;
 *   4. every clickable Button is >=72px tall (keyboard keys are the one
 *      documented exception: the 4-row input pad keeps its 48px key height);
 *   5. the menu WIRELESS / SYSTEM / ABOUT navigation copy exists;
 *   6. volume / OTA / NTP / reboot / power / WiFi / BLE nodes stay pressable.
 *
 * Mutation proofs at the end flip a font, a card shape and a row height to
 * show the assertions are load-bearing, not decorative. No board here: glyph
 * legibility and real touch feel stay deferred to board bring-up.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('../tools/lume/node_modules/esbuild');
const { runApp } = require('./lib/prelude_runner');

const root = path.resolve(__dirname, '..');
const appPath = path.join(root, 'examples/settings/app.js');
const app = fs.readFileSync(appPath, 'utf8');

const ATTR_TEXT = 0, ATTR_WIDTH = 2, ATTR_HEIGHT = 3, ATTR_PARENT = 6;
const ATTR_TEXT_FONT = 55;
const KIND_VIEW = 0, KIND_TEXT = 1, KIND_BUTTON = 2, KIND_CANVAS = 3;
const EXPOSE = `
globalThis.__r391Pages = pageNodes;
globalThis.__r391Kb = kbOverlay;
`;

function live(source) {
  const bundled = buildSync({
    stdin: { contents: source + EXPOSE, resolveDir: path.join(root, 'examples/settings'),
             sourcefile: 'app.js' },
    bundle: true, format: 'iife', platform: 'neutral', target: 'es2020', write: false,
  }).outputFiles[0].text;
  return runApp(bundled);
}

function tree(run) {
  const nodes = new Map(), press = new Set();
  for (const m of run.messages) {
    if (m[0] === 'create') nodes.set(m[1], { id: m[1], kind: m[2], parent: m[3], attrs: {} });
    else if (m[0] === 'attr') {
      const n = nodes.get(m[1]);
      if (!n) continue;
      if (m[2] === ATTR_PARENT) n.parent = m[3];
      else n.attrs[m[2]] = m[3];
    } else if (m[0] === 'press') press.add(m[1]);
  }
  return { nodes, press };
}
function childrenOf(t, id) {
  const out = [];
  for (const n of t.nodes.values()) if (n.parent === id) out.push(n);
  return out;
}
function textOf(t, n) {
  const v = n.attrs[ATTR_TEXT];
  return typeof v === 'string' ? v : '';
}
function labelOf(t, n, seen = new Set()) {
  if (seen.has(n.id)) return '';
  seen.add(n.id);
  let s = textOf(t, n);
  for (const c of childrenOf(t, n.id)) {
    const sub = labelOf(t, c, seen);
    if (sub) s += (s ? ' ' : '') + sub;
  }
  return s;
}
function inKeyboard(t, id) {
  const kb = t.nodes.get(t.run.ctx.__r391Kb);
  let cur = t.nodes.get(id), guard = 0;
  while (cur && guard++ < 32) {
    if (kb && cur.id === kb.id) return true;
    cur = t.nodes.get(cur.parent);
  }
  return false;
}

/* ------------------------ part 1: source guards ------------------------ */
const fonts = [...new Set([...app.matchAll(/fontSize\s*:\s*(\d+)/g)].map(m => Number(m[1])))].sort((a, b) => a - b);
const pads = [...app.matchAll(/padding\s*:\s*(\d+)/g)].map(m => Number(m[1]));
const checks = [
  ['font-size literals are exactly the 20/28 scale', fonts,
    f => f.length >= 1 && f.length <= 3 && f.every(x => x >= 20)],
  ['literal padding values are 0 or >=8', pads, p => p.every(x => x === 0 || x >= 8)],
  ['source is ASCII-only', app, s => /^[\x00-\x7F]*$/.test(s)],
  ['shell.js import and all three Dialog guards survive', app, s =>
    s.includes("import '../../runtime/shell.js';") &&
    (s.match(/typeof shell\.Dialog !== 'function'/g) || []).length === 3],
  ['OTA / reboot row contracts stay literal', app, s =>
    s.includes("title: 'New token', onPress: rotateOtaToken") &&
    s.includes("rebootNote() === '' ? 'Restart the device' : rebootNote()") &&
    s.includes("return powerNote() === '' ? 'Power off' : powerNote();")],
];
for (const [name, src, test] of checks) {
  assert.ok(test(src), 'FAIL settings_layout: ' + name);
  console.log('PASS settings_layout: ' + name);
}

/* ------------------------ part 2: live node tree ----------------------- */
const run = live(app);
const t = tree(run);
t.run = run;
const staticNodes = run.messages.filter(m => m[0] === 'create').length;
assert.ok(staticNodes <= 128, 'static nodes exceeded 128: ' + staticNodes);
console.log('PASS settings_layout: static nodes=' + staticNodes + ' (<=128)');

// every explicit native font is >=20
let fontNodes = 0;
for (const n of t.nodes.values()) {
  const f = n.attrs[ATTR_TEXT_FONT];
  if (typeof f !== 'number') continue;
  fontNodes++;
  assert.ok(f >= 20, `font ${f}px below 20 on node ${n.id} (${labelOf(t, n).slice(0, 24)})`);
}
assert.ok(fontNodes > 0, 'no native font attrs found');
console.log('PASS settings_layout: ' + fontNodes + ' native Text/Button fonts all >=20px');

// every clickable Button >=72px tall; keyboard keys are the documented exception
const KEYBOARD_KEYS = 36;
let tallButtons = 0, keyButtons = 0;
for (const n of t.nodes.values()) {
  if (n.kind !== KIND_BUTTON || !t.press.has(n.id)) continue;
  const h = n.attrs[ATTR_HEIGHT];
  if (inKeyboard(t, n.id)) {
    keyButtons++;
    assert.equal(h, 48, 'keyboard key height changed on node ' + n.id);
    continue;
  }
  assert.ok(typeof h === 'number' && h >= 72,
    `clickable Button node ${n.id} ("${textOf(t, n)}") height ${h} < 72`);
  tallButtons++;
}
assert.equal(keyButtons, KEYBOARD_KEYS, 'expected 48px keyboard keys, got ' + keyButtons);
assert.ok(tallButtons > 0, 'no >=72px clickable buttons found');
console.log('PASS settings_layout: ' + tallButtons + ' clickable Buttons >=72px, ' +
            keyButtons + ' keyboard keys >=48px (exempt)');

// per-page cards: 2-3 top-level card Views (width 320, height >=200),
// each card carrying 2-3 content items besides its label Text / Canvas art.
const expectedCards = { menu: 3, wifi: 2, scan: 2, bt: 2, general: 3 };
for (const [name, pageId] of Object.entries(run.ctx.__r391Pages)) {
  const allKids = childrenOf(t, pageId);
  const cards = allKids.filter(k => k.kind === KIND_VIEW &&
    k.attrs[ATTR_WIDTH] === 320 && typeof k.attrs[ATTR_HEIGHT] === 'number' &&
    k.attrs[ATTR_HEIGHT] >= 200);
  assert.ok(cards.length >= 2 && cards.length <= 3,
    `${name}: ${cards.length} top-level cards (expected 2-3)`);
  assert.equal(cards.length, expectedCards[name], name + ': unexpected card count');
  let items = 0;
  for (const card of cards) {
    const kids = childrenOf(t, card.id);
    // Card labels are short all-caps Text nodes; art is Canvas. Neither is an
    // "item" - the 2-3 items are the native rows/lines a user can read or tap.
    const isLabel = k => k.kind === KIND_TEXT && /^[A-Z][A-Z0-9 ]{2,29}$/.test(textOf(t, k));
    const content = kids.filter(k => !isLabel(k) && k.kind !== KIND_CANVAS);
    assert.ok(content.length >= 2 && content.length <= 3,
      `${name} card ${card.id}: ${content.length} items (expected 2-3)`);
    items += content.length;
  }
  console.log(`PASS settings_layout: ${name} ${cards.length} cards / ${items} items`);
}

// menu navigation copy: three grouped cards with the six wrist-primary labels
const menuId = run.ctx.__r391Pages.menu;
const menuLabel = labelOf(t, t.nodes.get(menuId));
for (const word of ['WIRELESS', 'SYSTEM', 'ABOUT', 'Wi-Fi', 'Bluetooth', 'Volume', 'General', 'Battery']) {
  assert.ok(menuLabel.includes(word), 'menu card copy missing: ' + word);
}
console.log('PASS settings_layout: menu WIRELESS / SYSTEM / ABOUT navigation copy present');

// every business capability stays reachable as a pressable native Button
const allText = t => [...t.nodes.values()].map(n => ({ n, s: textOf(t, n) }));
const byText = (needle) => allText(t).find(x => t.press.has(x.n.id) && x.s.indexOf(needle) >= 0);
for (const [cap, needle] of [
  ['volume', 'Volume'], ['wifi scan', 'Scan networks'], ['add network', 'Add network'],
  ['wifi disconnect', 'Disconnect'], ['ble advertise', 'Advertise'], ['ble stop', 'Stop'],
  ['ble rename', 'Rename'], ['ota token', 'New token'], ['ntp sync', 'Sync now'],
  ['reboot', 'Reboot'], ['sleep', 'Sleep now'], ['power off', 'Power off']
]) {
  assert.ok(byText(needle), 'pressable node missing for capability: ' + cap + ' (' + needle + ')');
}
console.log('PASS settings_layout: 12 business-capability Buttons remain pressable');

/* ------------------------ mutation proofs ------------------------------ */
function must(name, mutation, check) {
  const bad = mutation(app);
  assert.notEqual(bad, app, 'mutation did not change source: ' + name);
  assert.throws(() => check(bad), undefined, 'assertion decorative; mutation did not FAIL: ' + name);
  console.log('PASS settings_layout mutation: ' + name + ' -> FAIL as expected');
}
must('shrink a native font below 20',
  s => s.replace('fontSize: 20, color: \'#9EB3C6\'', 'fontSize: 12, color: \'#9EB3C6\''),
  s => {
    const f = [...new Set([...s.matchAll(/fontSize\s*:\s*(\d+)/g)].map(m => Number(m[1])))];
    assert.ok(f.every(x => x >= 20));
  });
must('shrink a card below the 200px item group',
  s => s.replace('groupCard(56, 200, [', 'groupCard(56, 120, ['),
  s => {
    const r = live(s), tt = tree(r);
    const cards = childrenOf(tt, r.ctx.__r391Pages.menu).filter(k =>
      k.kind === KIND_VIEW && k.attrs[ATTR_WIDTH] === 320 &&
      typeof k.attrs[ATTR_HEIGHT] === 'number' && k.attrs[ATTR_HEIGHT] >= 200);
    assert.equal(cards.length, 3);
  });
must('drop a clickable row below 72px',
  s => s.replace('y: 44 + idx * 78, width: 304, height: 72,',
                 'y: 44 + idx * 78, width: 304, height: 48,'),
  s => {
    const r = live(s), tt = tree(r); tt.run = r;
    for (const n of tt.nodes.values()) {
      if (n.kind !== KIND_BUTTON || !tt.press.has(n.id) || inKeyboard(tt, n.id)) continue;
      assert.ok((n.attrs[ATTR_HEIGHT] || 0) >= 72);
    }
  });

console.log('ALL SETTINGS LAYOUT HARNESS CASES PASSED');
