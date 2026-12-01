/* r261 host harness for shell.Checkbox.
 *
 *   node tests/shell_checkbox.js
 *
 * Standalone CommonJS: runs the REAL runtime/shell.js against the firmware
 * prelude via tests/lib/prelude_runner.js. Covers the controlled-contract
 * family discipline (boolean/signal value, no state copy, onChange payload),
 * the bound repaint path (ATTR only, no createNode), theme colour tokens,
 * ASCII-only UI strings (r64), no Canvas, geometry/touch target, disposal
 * and mutation proofs. No board is involved; on-device feel stays deferred.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const shell = fs.readFileSync('runtime/shell.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS shell_checkbox ' + name); }
function evalIn(s, code) { return vm.runInContext(code, s.ctx); }

function launch(extra, pre) {
  const src = shell + '\n' + (pre || '') +
    'globalThis.hits=[];globalThis.root=lume.ui.shell.Checkbox({' +
    'onChange:function(v){hits.push(v);},' + (extra || '') + '});';
  return runApp(src);
}
/* Capture the Text style objects before the prelude sees them, so the bound
 * ink/text getters can be inspected directly (ATTR_TEXT_COLOR=58 is also
 * checked on the wire by the theme case below). */
function launchCapture(extra, pre) {
  const src = shell + '\n' + (pre || '') +
    'globalThis.__textStyles=[];\n' +
    'var __nativeText = Text; Text = function (p) { __textStyles.push({style:p.style,text:p.text}); return __nativeText(p); };\n' +
    'globalThis.hits=[];globalThis.root=lume.ui.shell.Checkbox({' +
    'onChange:function(v){hits.push(v);},' + (extra || '') + '});';
  return runApp(src);
}
function kidsOf(s, root) {
  return s.messages.filter(m => m[0] === 'create' && m[2] === 0 && m[3] === root).map(m => m[1]);
}
function texts(s, parents) {
  return parents.map(parent => s.messages.find(m => m[0] === 'create' && m[2] === 1 && m[3] === parent)[1]);
}
function glyphOf(s, root) {
  const box = kidsOf(s, root)[0];
  return s.messages.find(m => m[0] === 'create' && m[2] === 1 && m[3] === box)[1];
}
function labelOf(s, root) {
  const m = s.messages.find(m => m[0] === 'create' && m[2] === 1 && m[3] === root);
  return m ? m[1] : undefined;
}
function lastAttr(s, id, attr) {
  const list = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === attr);
  return list.length ? list.at(-1)[3] : undefined;
}
function expectError(fn, name, re) {
  assert.throws(fn, e => e.name === name && re.test(e.message));
}

check('default contract: square box + empty glyph, whole row is the touch target', () => {
  const s = launch(), root = s.ctx.root, kids = kidsOf(s, root), glyph = glyphOf(s, root);
  assert.equal(kids.length, 1, 'no label: box only (the glyph lives inside the box)');
  assert.equal(lastAttr(s, root, 2), 40, 'default width is boxSize');
  assert.equal(lastAttr(s, root, 3), 48, 'default 48px touch target (box centered inside)');
  assert.equal(lastAttr(s, root, 18), 24, 'default x');
  assert.equal(lastAttr(s, root, 19), 24, 'default y');
  assert.equal(lastAttr(s, kids[0], 2), 40, 'box fills the row width');
  assert.equal(lastAttr(s, kids[0], 3), 40, 'box is square');
  assert.equal(lastAttr(s, kids[0], 19), 4, 'box vertically centered in the 48px row');
  assert.equal(lastAttr(s, kids[0], 1), 0x1C3449, 'unchecked box uses theme surfaceAlt');
  assert.ok(lastAttr(s, kids[0], 12) <= 8, 'box radius within the 8px cap');
  assert.equal(lastAttr(s, glyph, 0), '', 'unchecked glyph is empty');
  assert.equal(lastAttr(s, glyph, 58), 0xF2F7FB, 'unchecked glyph ink is theme text');
});

check('label adds a right-hand text node at boxSize + 12', () => {
  const s = launch('label:"WiFi"'), root = s.ctx.root, kids = kidsOf(s, root), label = labelOf(s, root);
  assert.equal(kids.length, 1, 'box is the only View child (the label is a Text child of root)');
  assert.ok(label !== undefined, 'label Text node exists under root');
  assert.equal(lastAttr(s, root, 2), 240, 'row grows to boxSize + 200 label strip');
  assert.equal(lastAttr(s, label, 0), 'WiFi', 'plain string label');
  assert.equal(lastAttr(s, label, 18), 52, 'label sits at boxSize + 12');
  assert.equal(lastAttr(s, label, 3), 48, 'label height matches the touch target');
  const sig = launch('label:function(){return t();}', 'globalThis.t=signal("BT");');
  const sigLabel = labelOf(sig, sig.ctx.root);
  evalIn(sig, 't.set("BLE")');
  assert.equal(lastAttr(sig, sigLabel, 0), 'BLE', 'label getter follows the signal');
});

check('checked state: accent fill, ASCII x glyph, dark ink', () => {
  const s = launch('value:true'), root = s.ctx.root, kids = kidsOf(s, root), glyph = glyphOf(s, root);
  assert.equal(lastAttr(s, kids[0], 1), 0x40D8B0, 'checked box uses theme accent');
  assert.equal(lastAttr(s, glyph, 0), 'x', 'checked glyph is printable ASCII x');
  assert.equal(lastAttr(s, glyph, 58), 0x07111D, 'checked glyph ink is theme bg');
});

check('parameter validation carries the Checkbox prefix (Switch style)', () => {
  expectError(() => launch('boxSize:23'), 'RangeError', /Checkbox boxSize must be 24\.\.128/);
  expectError(() => launch('boxSize:129'), 'RangeError', /Checkbox boxSize must be 24\.\.128/);
  expectError(() => launch('boxSize:40.5'), 'RangeError', /Checkbox boxSize must be 24\.\.128/);
  expectError(() => launch('value:"yes"'), 'TypeError', /Checkbox value must be a boolean/);
  expectError(() => launch('value:null'), 'TypeError', /Checkbox value must be a boolean/);
  expectError(() => launch('onChange:1'), 'TypeError', /Checkbox onChange must be a function/);
  expectError(() => launch('label:"caf\\u00e9"'), 'TypeError',
    /Checkbox label must be a printable ASCII string/);
  expectError(() => launch('label:42'), 'TypeError', /Checkbox label must be a printable ASCII string/);
  const big = launch('boxSize:128,x:10,y:20');
  assert.equal(lastAttr(big, big.ctx.root, 3), 128, 'upper boxSize bound accepted');
  assert.equal(lastAttr(big, big.ctx.root, 18), 10, 'explicit x');
  assert.equal(lastAttr(big, big.ctx.root, 19), 20, 'explicit y');
});

check('controlled value: presses only report, never write the app state', () => {
  const s = launch('value:function(){return on();}', 'globalThis.on=signal(false);');
  const root = s.ctx.root;
  s.press(root);
  assert.deepEqual([...s.ctx.hits], [true], 'press reports the suggested next value');
  assert.equal(evalIn(s, 'on()'), false, 'component does not write the signal');
  const glyph = glyphOf(s, root);
  assert.equal(lastAttr(s, glyph, 0), '', 'display is unchanged until the app writes back');
  evalIn(s, 'on.set(true)');
  assert.equal(lastAttr(s, glyph, 0), 'x', 'glyph follows the controlled signal');
  s.press(root);
  assert.deepEqual([...s.ctx.hits], [true, false], 'next press reports the negation');
});

check('signal publish repaints ATTRs only: no createNode, no new effects', () => {
  const s = launch('value:function(){return on();},label:function(){return t();}',
    'globalThis.on=signal(false);globalThis.t=signal("WiFi");');
  const root = s.ctx.root, kids = kidsOf(s, root), glyph = glyphOf(s, root), label = labelOf(s, root);
  const effects = evalIn(s, '__allEffects.length');
  s.messages.length = 0;
  evalIn(s, 'on.set(true)');
  assert.equal(s.messages.filter(m => m[0] === 'create').length, 0, 'no node rebuild');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, 0, 'no node removal');
  assert.ok(s.messages.every(m => m[0] === 'attr'), 'publish emits only ATTR messages');
  assert.equal(lastAttr(s, glyph, 0), 'x', 'glyph appears');
  assert.equal(lastAttr(s, kids[0], 1), 0x40D8B0, 'box fill flips to accent');
  const glyphAttrs = s.messages.filter(m => m[0] === 'attr' && m[1] === glyph).map(m => m[2]);
  assert.deepEqual([...new Set(glyphAttrs)].sort(), [0, 58],
    'the glyph posts ATTR_TEXT and ATTR_TEXT_COLOR only');
  s.messages.length = 0;
  evalIn(s, 't.set("BT")');
  assert.deepEqual(s.messages.filter(m => m[0] === 'attr' && m[2] === 0).map(m => m[1]), [label],
    'a label publish repaints only the label text');
  assert.equal(evalIn(s, '__allEffects.length'), effects, 'owned effects are reused');
});

check('theme accent / surfaceAlt / bg / text tokens drive the bound getters', () => {
  const s = launch('value:true,label:"on"',
    "lume.theme.set({colors:{accent:'#112233',surfaceAlt:'#445566',bg:'#010203',text:'#F4F5F6'}});");
  const kids = kidsOf(s, s.ctx.root), glyph = glyphOf(s, s.ctx.root), label = labelOf(s, s.ctx.root);
  assert.equal(lastAttr(s, kids[0], 1), 0x112233, 'theme accent on the checked box');
  assert.equal(lastAttr(s, glyph, 58), 0x010203, 'theme bg ink on the glyph');
  assert.equal(lastAttr(s, label, 58), 0xF4F5F6, 'theme text ink on the label');
  const off = launch('value:false');
  evalIn(off, "lume.theme.set({colors:{surfaceAlt:'#445566'}});");
  assert.equal(lastAttr(off, kidsOf(off, off.ctx.root)[0], 1), 0x445566,
    'unchecked box follows surfaceAlt');
  const captured = launchCapture('value:function(){return on();}',
    'globalThis.on=signal(false);');
  assert.equal(typeof captured.ctx.__textStyles[0].text, 'function', 'glyph Text uses a bound getter');
  assert.equal(typeof captured.ctx.__textStyles[0].style.color, 'function', 'glyph ink is a bound getter');
});

check('all UI strings are printable ASCII and no Canvas is created', () => {
  const s = launch('label:"opt 1"');
  assert.ok(s.messages.filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string')
    .every(m => /^[\x20-\x7E]*$/.test(m[3])), 'no non-ASCII UI literal reached the wire');
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length, 0,
    'Checkbox introduces no Canvas node');
});

check('dispose removes root + box + glyph (+ label) and is idempotent', () => {
  const bare = launch();
  assert.equal(kidsOf(bare, bare.ctx.root).length, 1, 'box only without a label');
  bare.messages.length = 0;
  evalIn(bare, 'lume.ui.shell.dispose(root)');
  assert.equal(bare.messages.filter(m => m[0] === 'remove').length, 3, 'root + box + glyph removed');
  bare.messages.length = 0;
  evalIn(bare, 'lume.ui.shell.dispose(root)');
  assert.equal(bare.messages.filter(m => m[0] === 'remove').length, 0, 'dispose is idempotent');
  const withLabel = launch('label:"x"');
  withLabel.messages.length = 0;
  evalIn(withLabel, 'lume.ui.shell.dispose(root)');
  assert.equal(withLabel.messages.filter(m => m[0] === 'remove').length, 4, 'four nodes with a label');
});

check('mutation proof: removing the export or the bound value goes red', () => {
  const noExport = shell.replace('shell.Checkbox = Checkbox;', '');
  assert.notEqual(noExport, shell);
  expectError(() => runApp(noExport + '\nlume.ui.shell.Checkbox({});'), 'TypeError', /not a function/);

  const flat = shell.replace("text: function () { return checked() ? 'x' : ''; },",
    "text: '',");
  assert.notEqual(flat, shell);
  const fs2 = runApp(flat + '\nglobalThis.on=signal(false);globalThis.root=lume.ui.shell.Checkbox({value:function(){return on();}});');
  const glyph = glyphOf(fs2, fs2.ctx.root);
  assert.equal(lastAttr(fs2, glyph, 0), '', 'flat value starts with the hard-coded empty label');
  fs2.messages.length = 0;
  evalIn(fs2, 'on.set(true)');
  assert.equal(fs2.messages.filter(m => m[1] === glyph && m[2] === 0).length, 0,
    'without the bound getter a publish posts no ATTR_TEXT for the glyph');
});

console.log('PASS ' + cases + ' shell Checkbox cases');
