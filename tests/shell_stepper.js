/* r260 host harness for shell.Stepper.
 *
 *   node tests/shell_stepper.js
 *
 * Standalone CommonJS: runs the REAL runtime/shell.js against the firmware
 * prelude via tests/lib/prelude_runner.js. Covers the controlled-contract
 * family discipline (min/max clamp, step quantisation, value getter,
 * onChange payload), the bound-style repaint path (ATTR only, no createNode),
 * theme colour tokens, ASCII labels, geometry/touch targets, disposal and
 * mutation proofs. No board is involved; on-device feel stays deferred.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const shell = fs.readFileSync('runtime/shell.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS shell_stepper ' + name); }
function evalIn(s, code) { return vm.runInContext(code, s.ctx); }

function launch(extra, pre) {
  const src = shell + '\n' + (pre || '') +
    'globalThis.hits=[];globalThis.root=lume.ui.shell.Stepper({' +
    'onChange:function(v){hits.push(v);},' + (extra || '') + '});';
  return runApp(src);
}
/* Capture the Text style objects before the prelude sees them, so the bound
 * ink getters can be inspected directly (ATTR_TEXT_COLOR=58 is also checked
 * on the wire by the theme case below). */
function launchCapture(extra, pre) {
  const src = shell + '\n' + (pre || '') +
    'globalThis.__textStyles=[];\n' +
    'var __nativeText = Text; Text = function (p) { __textStyles.push({style:p.style,text:p.text}); return __nativeText(p); };\n' +
    'globalThis.hits=[];globalThis.root=lume.ui.shell.Stepper({' +
    'onChange:function(v){hits.push(v);},' + (extra || '') + '});';
  return runApp(src);
}
function segments(s, root) {
  return s.messages.filter(m => m[0] === 'create' && m[2] === 0 && m[3] === root).map(m => m[1]);
}
function texts(s, segs) {
  return segs.map(parent => s.messages.find(m => m[0] === 'create' && m[2] === 1 && m[3] === parent)[1]);
}
function lastAttr(s, id, attr) {
  const list = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === attr);
  return list.length ? list.at(-1)[3] : undefined;
}
function expectError(fn, name, re) {
  assert.throws(fn, e => e.name === name && re.test(e.message));
}

check('default contract: three equal segments, centered value, theme fills', () => {
  const s = launch(), root = s.ctx.root, segs = segments(s, root), ts = texts(s, segs);
  assert.equal(segs.length, 3, '- / value / +');
  assert.equal(lastAttr(s, root, 2), 432, 'default width is screen - 48');
  assert.equal(lastAttr(s, root, 3), 48, 'default 48px touch target');
  assert.equal(lastAttr(s, root, 11), 2, '2px gap between segments');
  assert.equal(lastAttr(s, root, 18), 24, 'default x centers the row');
  assert.equal(lastAttr(s, root, 19), 24, 'default y');
  assert.equal(lastAttr(s, root, 1), 0x132435, 'root uses theme surface');
  assert.deepEqual(ts.map(id => lastAttr(s, id, 0)), ['-', '0', '+'], 'ASCII glyphs + default min value');
  assert.deepEqual(segs.map(id => lastAttr(s, id, 1)), [0x40D8B0, 0x1C3449, 0x40D8B0],
    'accent buttons, surfaceAlt value area');
  assert.deepEqual(ts.map(id => lastAttr(s, id, 58)), [0x07111D, 0xF2F7FB, 0x07111D],
    'dark ink on accent, theme text on the value area');
  const widths = segs.map(id => lastAttr(s, id, 2));
  assert.equal(widths[0], widths[1], 'left and right buttons are equal width');
  assert.equal(widths.reduce((a, b) => a + b, 0) + 2 * 2, 432, 'segments + gaps fill exactly width');
  segs.forEach(id => {
    assert.equal(lastAttr(s, id, 3), 48, 'each segment is a >=48px touch target');
    assert.ok(lastAttr(s, id, 12) <= 12, 'border radius within the 12px red line');
  });
});

check('value clamps to [min,max]; non-finite reads fall back to min', () => {
  const over = launch('value:200'), under = launch('value:-10');
  const read = s => lastAttr(s, texts(s, segments(s, s.ctx.root))[1], 0);
  assert.equal(read(over), '100', 'value above max clamps to max');
  assert.equal(read(under), '0', 'value below min clamps to min');
  assert.equal(read(launch('min:5,max:10,value:7,width:100')), '7', 'custom range');
  assert.equal(read(launch('min:5,max:10,value:99,width:100')), '10', 'custom max clamp');
  assert.equal(read(launch('min:5,max:10,value:function(){return 0/0;},width:100')), '5',
    'non-finite getter reads fall back to min');
});

check('step decides decimal places and integer math kills float drift', () => {
  const read = s => lastAttr(s, texts(s, segments(s, s.ctx.root))[1], 0);
  assert.equal(read(launch('min:0,max:1,step:1,value:0.5,width:100')), '0.5',
    'an integer step keeps String(v) for a non-integer value');
  assert.equal(read(launch('min:0,max:1,step:0.25,value:0.5,width:100')), '0.50',
    'a 0.25 step keeps two decimals');
  assert.equal(read(launch('min:0,max:1,step:0.1,value:0.2,width:100')), '0.2',
    'a 0.1 step keeps one decimal');
  const s = launch('min:0,max:1,step:0.1,value:0.2,width:100');
  s.press(segments(s, s.ctx.root)[2]);
  assert.deepEqual([...s.ctx.hits], [0.3], '0.2 + 0.1 is exactly 0.3, not 0.30000000000000004');
});

check('parameter validation carries the Stepper prefix (Slider style)', () => {
  expectError(() => launch('min:10,max:5'), 'RangeError', /Stepper requires finite min < max/);
  expectError(() => launch('min:0,max:0'), 'RangeError', /Stepper requires finite min < max/);
  expectError(() => launch('step:0'), 'RangeError', /Stepper step must be positive/);
  expectError(() => launch('step:-1'), 'RangeError', /Stepper step must be positive/);
  expectError(() => launch('min:0,max:100,step:0.01'), 'RangeError', /<=4096 steps/);
  expectError(() => launch('value:"3"'), 'TypeError', /Stepper value must be a number/);
  expectError(() => launch('value:null'), 'TypeError', /Stepper value must be a number/);
  expectError(() => launch('height:39'), 'RangeError', /Stepper height must be 40\.\.128/);
  expectError(() => launch('height:129'), 'RangeError', /Stepper height must be 40\.\.128/);
  expectError(() => launch('height:48.5'), 'RangeError', /Stepper height must be 40\.\.128/);
  expectError(() => launch('onChange:1'), 'TypeError', /Stepper onChange must be a function/);
  const tall = launch('width:100,height:128,x:20,y:30');
  assert.equal(lastAttr(tall, tall.ctx.root, 3), 128, 'upper height bound accepted');
  assert.equal(lastAttr(tall, tall.ctx.root, 2), 100, 'explicit width');
  assert.equal(lastAttr(tall, tall.ctx.root, 18), 20, 'explicit x');
  assert.equal(lastAttr(tall, tall.ctx.root, 19), 30, 'explicit y');
});

check('controlled value: presses only report, never write the app state', () => {
  const s = launch('value:function(){return v();},min:1,max:60',
    'globalThis.v=signal(5);');
  const segs = segments(s, s.ctx.root), ts = texts(s, segs);
  assert.equal(lastAttr(s, ts[1], 0), '5');
  s.press(segs[0]);
  assert.deepEqual([...s.ctx.hits], [4], 'minus reports clamp(5 - 1)');
  assert.equal(evalIn(s, 'v()'), 5, 'component does not write the signal');
  assert.equal(lastAttr(s, ts[1], 0), '5', 'display is unchanged until the app writes back');
  s.press(segs[2]);
  assert.deepEqual([...s.ctx.hits], [4, 6], 'plus reports clamp(5 + 1)');
  evalIn(s, 'v.set(9)');
  assert.equal(lastAttr(s, ts[1], 0), '9', 'value Text follows the controlled signal');
  assert.equal(evalIn(s, 'v()'), 9, 'only the app moved the signal');
});

check('onChange payload is the clamped +/- step, including at the bounds', () => {
  const s = launch('min:5,max:10,step:2,value:10,width:100');
  const segs = segments(s, s.ctx.root);
  s.press(segs[2]);
  assert.deepEqual([...s.ctx.hits], [10], 'plus at max clamps to max');
  s.press(segs[0]);
  assert.deepEqual([...s.ctx.hits], [10, 8], 'minus steps by 2');
  const low = launch('min:5,max:10,step:2,value:5,width:100');
  s.messages.length = 0;
  low.press(segments(low, low.ctx.root)[0]);
  assert.deepEqual([...low.ctx.hits], [5], 'minus at min clamps to min');
  low.press(segments(low, low.ctx.root)[1]);
  assert.deepEqual([...low.ctx.hits], [5], 'the centered value segment emits nothing');
});

check('signal publish repaints ATTRs only: no createNode, no new effects', () => {
  const s = launch('value:function(){return v();},width:100', 'globalThis.v=signal(0);');
  const segs = segments(s, s.ctx.root), ts = texts(s, segs);
  const effects = evalIn(s, '__allEffects.length');
  const buttonFill = lastAttr(s, segs[0], 1);
  s.messages.length = 0;
  evalIn(s, 'v.set(2)');
  assert.equal(s.messages.filter(m => m[0] === 'create').length, 0, 'no node rebuild');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, 0, 'no node removal');
  assert.ok(s.messages.every(m => m[0] === 'attr'), 'publish emits only ATTR messages');
  assert.equal(lastAttr(s, ts[1], 0), '2', 'value Text follows the signal');
  assert.deepEqual(s.messages.filter(m => m[0] === 'attr' && m[2] === 0).map(m => m[1]), [ts[1]],
    'only the value Text is repainted; the glyphs are untouched');
  assert.equal(buttonFill, 0x40D8B0, 'button fill was accent before the publish');
  assert.equal(s.messages.filter(m => m[0] === 'attr' && m[2] === 1).length, 0,
    'no background attributes are republished');
  assert.equal(evalIn(s, '__allEffects.length'), effects, 'owned effects are reused');
  const creates = s.messages.filter(m => m[0] === 'create').length;
  s.press(segs[2]);
  assert.equal(evalIn(s, 'v()'), 2, 'controlled: press does not write the signal');
  assert.equal(s.messages.filter(m => m[0] === 'create').length, creates);
});

check('theme accent / surfaceAlt / bg / text tokens drive the bound getters', () => {
  const s = launch('value:1,width:100',
    "lume.theme.set({colors:{accent:'#112233',surfaceAlt:'#445566',bg:'#010203',text:'#F4F5F6'}});");
  const segs = segments(s, s.ctx.root), ts = texts(s, segs);
  assert.equal(lastAttr(s, segs[0], 1), 0x112233, 'theme accent on the buttons');
  assert.equal(lastAttr(s, segs[1], 1), 0x445566, 'theme surfaceAlt on the value area');
  assert.equal(lastAttr(s, ts[0], 58), 0x010203, 'theme bg ink on accent');
  assert.equal(lastAttr(s, ts[1], 58), 0xF4F5F6, 'theme text ink on the value');
  assert.equal(lastAttr(s, s.ctx.root, 1), 0x132435, 'root uses theme surface fallback');
  const captured = launchCapture('value:function(){return v();},width:100', 'globalThis.v=signal(0);');
  assert.deepEqual(Array.from(captured.ctx.__textStyles, t => t.style.color()),
    ['#07111D', '#F2F7FB', '#07111D'], 'default theme tokens');
  assert.equal(typeof captured.ctx.__textStyles[1].text, 'function', 'value Text uses a bound getter');
});

check('all UI strings are printable ASCII and no Canvas is created', () => {
  const s = launch();
  assert.ok(s.messages.filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string')
    .every(m => /^[\x20-\x7E]*$/.test(m[3])), 'no non-ASCII UI literal reached the wire');
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length, 0,
    'Stepper introduces no Canvas node');
});

check('dispose removes root + segments + labels through the cleanup chain', () => {
  const s = launch();
  s.messages.length = 0;
  evalIn(s, 'lume.ui.shell.dispose(root)');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, 7, 'all seven nodes removed');
  s.messages.length = 0;
  evalIn(s, 'lume.ui.shell.dispose(root)');
  assert.equal(s.messages.filter(m => m[0] === 'remove').length, 0, 'dispose is idempotent');
});

check('mutation proof: removing the export or the bound value goes red', () => {
  const noExport = shell.replace('shell.Stepper = Stepper;', '');
  assert.notEqual(noExport, shell);
  expectError(() => runApp(noExport + '\nlume.ui.shell.Stepper({});'), 'TypeError', /not a function/);

  const flat = shell.replace("addSegment(1, segmentWidth, valueText, off, ink, function () {});",
    "addSegment(1, segmentWidth, '5', off, ink, function () {});");
  assert.notEqual(flat, shell);
  const fs2 = runApp(flat + '\nglobalThis.v=signal(0);globalThis.root=lume.ui.shell.Stepper({value:function(){return v();}});');
  const ts = texts(fs2, segments(fs2, fs2.ctx.root));
  assert.equal(lastAttr(fs2, ts[1], 0), '5', 'flat value starts at the hard-coded label');
  fs2.messages.length = 0;
  evalIn(fs2, 'v.set(2)');
  assert.equal(fs2.messages.length, 0, 'without the bound getter a publish repaints nothing');
});

console.log('PASS ' + cases + ' shell Stepper cases');
