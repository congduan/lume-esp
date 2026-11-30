/* r256 host harness for shell.SegmentedControl.
 *
 *   node tests/shell_segmented.js
 *
 * Standalone CommonJS: runs the REAL runtime/shell.js against the firmware
 * prelude via tests/lib/prelude_runner.js. Covers the controlled-contract
 * family discipline (options bounds, value getter, onChange payload), the
 * bound-style repaint path (ATTR only, no createNode), theme colour tokens,
 * ASCII labels, geometry/touch targets, disposal and mutation proofs.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const shell = fs.readFileSync('runtime/shell.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS shell_segmented ' + name); }
function evalIn(s, code) { return vm.runInContext(code, s.ctx); }

function launch(options, extra, pre) {
  const src = shell + '\n' + (pre || '') +
    'globalThis.hits=[];globalThis.root=lume.ui.shell.SegmentedControl({' +
    'options:' + JSON.stringify(options) + ',' +
    'onChange:function(i){hits.push(i);},' + (extra || '') + '});';
  return runApp(src);
}
/* Capture the Text style objects before the prelude sees them. r257 added
 * ATTR_TEXT_COLOR (58), so the ink getter contract is now observable both as
 * a style getter and as a real Queue A colour attribute. */
function launchCapture(options, extra, pre) {
  const src = shell + '\n' + (pre || '') +
    'globalThis.__textStyles=[];\n' +
    'var __nativeText = Text; Text = function (p) { __textStyles.push(p.style); return __nativeText(p); };\n' +
    'globalThis.hits=[];globalThis.root=lume.ui.shell.SegmentedControl({' +
    'options:' + JSON.stringify(options) + ',' +
    'onChange:function(i){hits.push(i);},' + (extra || '') + '});';
  return runApp(src);
}
function segments(s, root) {
  return s.messages.filter(m => m[0] === 'create' && m[2] === 0 && m[3] === root).map(m => m[1]);
}
function labels(s, segs) {
  return s.messages.filter(m => m[0] === 'create' && m[2] === 1 && segs.includes(m[3]))
    .map(m => s.messages.find(a => a[0] === 'attr' && a[1] === m[1] && a[2] === 0)[3]);
}
function lastAttr(s, id, attr) {
  const list = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === attr);
  return list.length ? list.at(-1)[3] : undefined;
}
function expectError(fn, name, re) {
  assert.throws(fn, e => e.name === name && re.test(e.message));
}

const THREE = ['One', 'Two', 'Three'];

check('options enforce 2..6 segments, array shape and printable ASCII labels', () => {
  expectError(() => launch(['Only']), 'RangeError', /2\.\.6 options/);
  expectError(() => launch(Array.from({length: 7}, (_, i) => 'S' + i)), 'RangeError', /2\.\.6 options/);
  expectError(() => launch({length: 3}), 'TypeError', /options must be an array/);
  expectError(() => launch(['OK', '\u4E2D']), 'TypeError', /ASCII/);
  expectError(() => launch([{label: 'OK'}, {nope: 1}]), 'TypeError', /ASCII/);
  const two = launch(['A', 'B']);
  assert.equal(segments(two, two.ctx.root).length, 2, 'two segments accepted');
  const six = launch(['A', 'B', 'C', 'D', 'E', 'F']);
  assert.equal(segments(six, six.ctx.root).length, 6, 'six segments accepted');
});

check('object options expose label + optional app payload', () => {
  const s = launch([{label: 'Left', value: 'L'}, {label: 'Right', value: 'R'}]);
  assert.deepEqual(labels(s, segments(s, s.ctx.root)), ['Left', 'Right']);
});

check('controlled numeric value selects exactly one segment without storing state', () => {
  const s = launch(THREE, 'value:1', 'globalThis.idx=signal(0);');
  const segs = segments(s, s.ctx.root);
  assert.equal(lastAttr(s, segs[0], 1), 0x1C3449, 'surfaceAlt on unselected');
  assert.equal(lastAttr(s, segs[1], 1), 0x40D8B0, 'accent on selected');
  assert.equal(lastAttr(s, segs[2], 1), 0x1C3449);
  s.press(segs[2]);
  assert.deepEqual([...s.ctx.hits], [2], 'onChange receives the pressed index');
  assert.equal(lastAttr(s, segs[1], 1), 0x40D8B0, 'press alone does not move the selection');
  assert.equal(evalIn(s, 'idx()'), 0, 'app signal untouched by the component');
  expectError(() => launch(THREE, 'value:1.5'), 'TypeError', /integer index/);
  expectError(() => launch(THREE, 'value:"2"'), 'TypeError', /integer index/);
  const clamped = launch(THREE, 'value:99');
  assert.equal(lastAttr(clamped, segments(clamped, clamped.ctx.root)[2], 1), 0x40D8B0,
    'out-of-range index clamps to the last segment');
});

check('whole segments are the press targets; root is not a duplicate hot zone', () => {
  const s = launch(THREE);
  const segs = segments(s, s.ctx.root);
  assert.equal(s.messages.filter(m => m[0] === 'press' && segs.includes(m[1])).length, 3);
  s.press(s.ctx.root);
  assert.deepEqual([...s.ctx.hits], [], 'the container itself emits nothing');
  segs.forEach((id, i) => s.press(id));
  assert.deepEqual([...s.ctx.hits], [0, 1, 2], 'each segment reports its own index');
});

check('signal getter repaint emits attributes only, never createNode', () => {
  const s = launch(THREE, 'value:function(){return idx();}', 'globalThis.idx=signal(0);');
  const segs = segments(s, s.ctx.root);
  const effects = evalIn(s, '__allEffects.length');
  s.messages.length = 0;
  evalIn(s, 'idx.set(2)');
  assert.equal(s.messages.filter(m => m[0] === 'create').length, 0, 'no node rebuild');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, 0, 'no node removal');
  assert.ok(s.messages.every(m => m[0] === 'attr'), 'publish emits only ATTR messages');
  assert.equal(lastAttr(s, segs[0], 1), 0x1C3449);
  assert.equal(lastAttr(s, segs[2], 1), 0x40D8B0, 'accent follows the signal');
  assert.equal(evalIn(s, '__allEffects.length'), effects, 'owned effects are reused');
  const creates = s.messages.filter(m => m[0] === 'create').length;
  s.press(segs[1]);
  assert.equal(evalIn(s, 'idx()'), 2, 'controlled: press does not write the signal');
  assert.equal(s.messages.filter(m => m[0] === 'create').length, creates);
});

check('theme accent / surfaceAlt tokens drive the fills dynamically', () => {
  const s = launch(THREE, 'value:1',
    "lume.theme.set({colors:{accent:'#112233',surfaceAlt:'#445566'}});");
  const segs = segments(s, s.ctx.root);
  assert.equal(lastAttr(s, segs[1], 1), 0x112233, 'theme accent wins over fallback');
  assert.equal(lastAttr(s, segs[0], 1), 0x445566, 'theme surfaceAlt wins over fallback');
  assert.equal(lastAttr(s, s.ctx.root, 1), 0x132435, 'root uses theme surface');
});

check('segment labels are rendered as printable ASCII Text attributes', () => {
  const s = launch(THREE);
  assert.deepEqual(labels(s, segments(s, s.ctx.root)), THREE);
  assert.ok(s.messages.filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string')
    .every(m => /^[\x20-\x7E]*$/.test(m[3])), 'no non-ASCII UI literal reached the wire');
});

check('ink getters put dark text on the accent segment and theme text elsewhere', () => {
  const s = launchCapture(THREE, 'value:function(){return idx();}', 'globalThis.idx=signal(0);');
  const inks = () => Array.from(s.ctx.__textStyles, style => style.color());
  assert.deepEqual(inks(), ['#07111D', '#F2F7FB', '#F2F7FB'], 'default theme bg/text tokens');
  evalIn(s, 'idx.set(2)');
  assert.deepEqual(inks(), ['#F2F7FB', '#F2F7FB', '#07111D'], 'ink getter follows selection');
});

check('r257: selected-segment ink posts ATTR_TEXT_COLOR and repaints on theme.set', () => {
  const s = launch(THREE, 'value:function(){return idx();}', 'globalThis.idx=signal(0);');
  const segs = segments(s, s.ctx.root);
  const texts = s.messages.filter(m => m[0] === 'create' && m[2] === 1 && segs.includes(m[3]))
    .map(m => m[1]);
  assert.equal(texts.length, 3, 'one Text label per segment');
  const inks = () => texts.map(id => lastAttr(s, id, 58));
  assert.deepEqual(inks(), [0x07111D, 0xF2F7FB, 0xF2F7FB], 'dark ink follows the selected segment');
  s.messages.length = 0;
  evalIn(s, 'idx.set(2)');
  assert.deepEqual(inks(), [0xF2F7FB, 0xF2F7FB, 0x07111D], 'ink colour follows the controlled value');
  s.messages.length = 0;
  evalIn(s, "lume.theme.set({colors:{bg:'#010203',text:'#F4F5F6'}})");
  assert.deepEqual(inks(), [0xF4F5F6, 0xF4F5F6, 0x010203], 'named ink tokens repaint on theme.set');
  assert.ok(s.messages.every(m => m[0] === 'attr'), 'repaint is ATTR-only');
});

check('height bounds, 48px default touch target, <=12 radius and 2px gap', () => {
  const s = launch(THREE, 'width:300');
  const root = s.ctx.root, segs = segments(s, root);
  assert.equal(lastAttr(s, root, 2), 300, 'explicit width');
  assert.equal(lastAttr(s, root, 11), 2, '2px gap between segments');
  assert.equal(lastAttr(s, root, 3), 48, 'default 48px height');
  segs.forEach(id => {
    assert.equal(lastAttr(s, id, 3), 48, 'segment is a >=48px touch target');
    assert.ok(lastAttr(s, id, 12) <= 12, 'border radius within the 12px red line');
  });
  const widths = segs.map(id => lastAttr(s, id, 2));
  assert.equal(widths.reduce((a, b) => a + b, 0) + 2 * (segs.length - 1), 300,
    'segments + gaps fill exactly the requested width');
  const def = launch(THREE);
  assert.equal(lastAttr(def, def.ctx.root, 2), 480 - 48, 'default width is screen - 48');
  expectError(() => launch(THREE, 'height:39'), 'RangeError', /height must be 40\.\.128/);
  expectError(() => launch(THREE, 'height:129'), 'RangeError', /height must be 40\.\.128/);
  const tall = launch(THREE, 'height:128');
  assert.equal(lastAttr(tall, segments(tall, tall.ctx.root)[0], 3), 128, 'upper bound accepted');
});

check('dispose removes root + segments + labels through the cleanup chain', () => {
  const s = launch(THREE);
  const expected = 1 + 3 + 3;
  s.messages.length = 0;
  evalIn(s, 'lume.ui.shell.dispose(root)');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, expected, 'all seven nodes removed');
  s.messages.length = 0;
  evalIn(s, 'lume.ui.shell.dispose(root)');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, 0, 'dispose is idempotent');
});

check('mutation proof: deleting the implementation or its bound styles goes red', () => {
  const noExport = shell.replace('shell.SegmentedControl = SegmentedControl;', '');
  assert.notEqual(noExport, shell);
  expectError(() => runApp(noExport + '\n' +
    'lume.ui.shell.SegmentedControl({options:["A","B"]});'), 'TypeError', /not a function/);

  const flat = shell.replace('background: function () { return selected(i) ? accent() : off(); }, scroll: \'none\' },',
    'background: off, scroll: \'none\' },');
  assert.notEqual(flat, shell);
  const flatApp = flat + '\nglobalThis.root=lume.ui.shell.SegmentedControl({options:["A","B"],value:1});';
  const fs2 = runApp(flatApp);
  assert.notEqual(lastAttr(fs2, segments(fs2, fs2.ctx.root)[1], 1), 0x40D8B0,
    'removing the bound getter loses the accent fill');

  const widerGap = shell.replace('var gap = 2, radius = Math.min(12, Math.floor(height / 2));',
    'var gap = 3, radius = Math.min(12, Math.floor(height / 2));');
  assert.notEqual(widerGap, shell);
  const gs = runApp(widerGap + '\nglobalThis.root=lume.ui.shell.SegmentedControl({options:["A","B"]});');
  assert.equal(lastAttr(gs, gs.ctx.root, 11), 3, 'gap mutation is observable');
});

console.log('PASS ' + cases + ' shell SegmentedControl cases');
