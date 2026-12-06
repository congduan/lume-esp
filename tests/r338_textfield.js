/* r338 host harness for lume.ui.shell.TextField.
 * Standalone CommonJS; loads the real firmware prelude via prelude_runner.js
 * and prepends runtime/shell.js, exactly like tests/r337_actionsheet.js.
 *
 *   node tests/r338_textfield.js
 *
 * Every character is driven by pressing the REAL shell.Keyboard key buttons;
 * no keyboard callback is invoked directly. Logic and node-tree assertions
 * only -- on-device touch feel and CO5300 contrast remain deferred to board
 * bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const shellSrc = fs.readFileSync(path.join(ROOT, 'runtime/shell.js'), 'utf8');
const dtsSrc = fs.readFileSync(path.join(ROOT, 'runtime/types/lume.d.ts'), 'utf8');

const ATTR_TEXT = 0;
const ATTR_PARENT = 6;
const ATTR_OPACITY = 15;
const ATTR_X = 18;
const ATTR_Y = 19;

let passed = 0;
function ok(name, fn) {
  fn();
  passed++;
  console.log('PASS ' + name);
}

function boot(extra, options) {
  return runApp(shellSrc + '\n' + (extra || ''), options || {});
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  for (const m of messages) {
    if (m[0] === 'create') {
      nodes.set(m[1], { id: m[1], kind: m[2], parent: m[3], attrs: {} });
    } else if (m[0] === 'attr') {
      const n = nodes.get(m[1]);
      if (!n) continue;
      if (m[2] === ATTR_PARENT) n.parent = m[3];
      else n.attrs[m[2]] = m[3];
    } else if (m[0] === 'remove') {
      removed.add(m[1]);
    }
  }
  function isAlive(id) {
    let cur = nodes.get(id);
    while (cur) {
      if (removed.has(cur.id)) return false;
      cur = nodes.get(cur.parent);
    }
    return true;
  }
  const live = [];
  for (const n of nodes.values()) if (isAlive(n.id)) live.push(n);
  return { nodes, removed, live, isAlive };
}

function topLevelViews(messages) {
  return buildTree(messages).live.filter(n => n.kind === 0 && n.parent === 0);
}

function subtree(tree, id) {
  const out = [];
  const walk = cur => {
    out.push(cur);
    for (const n of tree.nodes.values()) {
      if (n.id !== cur.id && n.parent === cur.id && tree.isAlive(n.id)) walk(n);
    }
  };
  const start = tree.nodes.get(id);
  if (start && tree.isAlive(id)) walk(start);
  return out;
}

function buttons(messages) { return buildTree(messages).live.filter(n => n.kind === 2); }

function buttonByText(messages, label) {
  const found = buttons(messages).filter(n => n.attrs[ATTR_TEXT] === label);
  return found.length ? found[found.length - 1] : null;
}

/* The keyboard root is the top-level View whose subtree contains both BKSP
 * and ENTER key buttons (the TextField root/clear button never do). */
function keyboardRoot(messages) {
  const tree = buildTree(messages);
  const tops = tree.live.filter(n => n.kind === 0 && n.parent === 0);
  for (const top of tops) {
    const kids = subtree(tree, top.id);
    if (kids.some(k => k.kind === 2 && k.attrs[ATTR_TEXT] === 'BKSP') &&
        kids.some(k => k.kind === 2 && k.attrs[ATTR_TEXT] === 'ENTER')) return top;
  }
  return null;
}

function displayTextOf(messages, rootId) {
  const tree = buildTree(messages);
  const textNode = tree.live.find(n => n.kind === 1 && n.parent === rootId);
  assert.ok(textNode, 'TextField display Text node must exist');
  const writes = messages.filter(m => m[0] === 'attr' && m[1] === textNode.id && m[2] === ATTR_TEXT);
  assert.ok(writes.length, 'display Text must have an ATTR_TEXT write');
  return writes[writes.length - 1][3];
}

function keyButton(messages, label) {
  const kb = keyboardRoot(messages);
  assert.ok(kb, 'keyboard overlay must be open');
  const btn = subtree(buildTree(messages), kb.id).find(
    n => n.kind === 2 && n.attrs[ATTR_TEXT] === label);
  assert.ok(btn, 'keyboard key button ' + label + ' must exist');
  return btn;
}

const CONTROLLED = `
  globalThis.value = signal('abc');
  globalThis.events = [];
  globalThis.field = lume.ui.shell.TextField({
    value: value,
    onChange: function (t) { events.push(t); value.set(t); },
    onSubmit: function (t) { events.push('submit:' + t); },
  });
`;

ok('1. shell.TextField exists, accepts all legal props, and validates bad ones', () => {
  const a = boot(`
    globalThis.sig = signal('');
    globalThis.field = lume.ui.shell.TextField({
      value: sig,
      onChange: function () {},
      onSubmit: function () {},
      placeholder: 'Enter text',
      maxLength: 16,
      clearable: true,
      readOnly: false,
      autoFocus: false,
      x: 40, y: 120, width: 392, height: 56,
      style: { borderRadius: 8 },
    });
  `);
  assert.equal(typeof a.ctx.lume.ui.shell.TextField, 'function');
  assert.equal(typeof a.ctx.field, 'number', 'returns a node id');
  assert.ok(a.ctx.field > 0);
  const run = code => vm.runInContext(code, a.ctx);
  const expectErr = (code, ctorName) => {
    let caught = null;
    try { run(code); } catch (e) { caught = e; }
    assert.ok(caught, 'expected ' + ctorName + ' for ' + code);
    assert.equal(caught.name, ctorName);
  };
  expectErr('lume.ui.shell.TextField({ maxLength: 0 })', 'RangeError');
  expectErr('lume.ui.shell.TextField({ maxLength: 257 })', 'RangeError');
  expectErr('lume.ui.shell.TextField({ maxLength: 3.5 })', 'RangeError');
  expectErr('lume.ui.shell.TextField({ placeholder: 7 })', 'TypeError');
  expectErr('lume.ui.shell.TextField({ onChange: "no" })', 'TypeError');
  expectErr('lume.ui.shell.TextField({ onSubmit: "no" })', 'TypeError');
  expectErr('lume.ui.shell.TextField({ value: 123 })', 'TypeError');
  expectErr('lume.ui.shell.TextField({ readOnly: "yes" })', 'TypeError');
});

ok('2. controlled display shows value + ASCII cursor, placeholder when empty, repaints on publish', () => {
  const a = boot(CONTROLLED);
  const text = displayTextOf(a.messages, a.ctx.field);
  assert.equal(text, 'abc|', 'value followed by ASCII pipe cursor');
  vm.runInContext('value.set("xy")', a.ctx);
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'xy|');
  vm.runInContext('value.set("")', a.ctx);
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'Enter text|', 'placeholder when empty');
  assert.ok(!/[^\x00-\x7F]/.test(text), 'no Unicode cursor glyph');
});

ok('3. tapping the field opens shell.Keyboard; real key presses emit onChange with the next text', () => {
  const a = boot(CONTROLLED);
  assert.equal(keyboardRoot(a.messages), null, 'keyboard closed initially');
  a.press(a.ctx.field);
  const kb = keyboardRoot(a.messages);
  assert.ok(kb, 'keyboard root present after tap');
  const mask = topLevelViews(a.messages).find(n => n.id !== a.ctx.field && n.id !== kb.id);
  assert.ok(mask, 'modal mask mounted with the keyboard');
  assert.equal(mask.attrs[ATTR_OPACITY], Math.round(0.65 * 255), 'mask uses the r337 overlay opacity');
  assert.equal(mask.attrs[ATTR_X], 0);
  assert.equal(mask.attrs[ATTR_Y], 0);

  a.press(keyButton(a.messages, 'X').id);
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'abcx|');
  a.press(keyButton(a.messages, 'BKSP').id);
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'abc|');
  assert.deepEqual(Array.from(a.ctx.events), ['abcx', 'abc'], 'one onChange per accepted key');
});

ok('4. maxLength silently ignores input at the limit', () => {
  const a = boot(`
    globalThis.value = signal('');
    globalThis.events = [];
    globalThis.field = lume.ui.shell.TextField({
      value: value, maxLength: 3,
      onChange: function (t) { events.push(t); value.set(t); },
    });
  `);
  a.press(a.ctx.field);
  ['A', 'B', 'C', 'D'].forEach(ch => a.press(keyButton(a.messages, ch).id));
  assert.deepEqual(Array.from(a.ctx.events), ['a', 'ab', 'abc'], '4th char emits no onChange');
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'abc|', 'display stays at 3 chars');
});

ok('5. clearable emits onChange(""); clearable:false mounts no clear button', () => {
  const a = boot(CONTROLLED);
  const clear = buildTree(a.messages).live.find(
    n => n.kind === 2 && n.parent === a.ctx.field && n.attrs[ATTR_TEXT] === 'X');
  assert.ok(clear, 'ASCII X clear button is a direct child of the field root');
  a.press(clear.id);
  assert.deepEqual(Array.from(a.ctx.events), [''], 'clear reports empty string');
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'Enter text|');

  const b = boot(`
    globalThis.field = lume.ui.shell.TextField({
      value: signal('abc'), clearable: false, onChange: function () {},
    });
  `);
  const fieldButtons = buildTree(b.messages).live.filter(
    n => n.kind === 2 && n.parent === b.ctx.field);
  assert.equal(fieldButtons.length, 0, 'clearable:false has no child button');
});

ok('6. readOnly (and absent value) never opens a keyboard or fires onChange', () => {
  const a = boot(`
    globalThis.events = [];
    globalThis.field = lume.ui.shell.TextField({
      value: signal('cannot edit'), readOnly: true, autoFocus: true,
      onChange: function (t) { events.push(t); },
    });
  `);
  a.press(a.ctx.field);
  assert.equal(keyboardRoot(a.messages), null, 'readOnly tap does not open keyboard');
  assert.deepEqual(Array.from(a.ctx.events), []);
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'cannot edit|');

  const b = boot(`
    globalThis.events = [];
    globalThis.field = lume.ui.shell.TextField({ onChange: function (t) { events.push(t); } });
  `);
  b.press(b.ctx.field);
  assert.equal(keyboardRoot(b.messages), null, 'absent value is a non-controlled read-only display');
  assert.deepEqual(Array.from(b.ctx.events), []);
  assert.equal(displayTextOf(b.messages, b.ctx.field), 'Enter text|');
});

ok('7. dispose removes display, clear button and an open keyboard; repeated dispose is safe', () => {
  const a = boot(CONTROLLED);
  a.press(a.ctx.field);
  const kb = keyboardRoot(a.messages);
  assert.ok(kb, 'keyboard open before dispose');
  const tree = buildTree(a.messages);
  const fieldNodes = subtree(tree, a.ctx.field).map(n => n.id);
  const keyNodes = subtree(tree, kb.id).map(n => n.id);
  const mask = topLevelViews(a.messages).find(n => n.id !== a.ctx.field && n.id !== kb.id);
  assert.ok(fieldNodes.length >= 2, 'root + display text captured');
  assert.ok(keyNodes.length > 5, 'keyboard rows/keys captured');
  assert.ok(mask, 'mask captured');

  vm.runInContext('lume.ui.shell.dispose(field)', a.ctx);
  vm.runInContext('lume.ui.shell.dispose(field)', a.ctx);
  const after = buildTree(a.messages);
  [...fieldNodes, ...keyNodes, mask.id].forEach(id => {
    assert.equal(after.isAlive(id), false, 'node ' + id + ' must be removed by dispose');
  });
  assert.equal(topLevelViews(a.messages).length, 0, 'no overlay or field residue');
  assert.equal(keyboardRoot(a.messages), null);
});

ok('8. PAUS closes an open keyboard; existing r151/shell exports and declarations remain', () => {
  const a = boot(CONTROLLED);
  a.press(a.ctx.field);
  assert.ok(keyboardRoot(a.messages));
  vm.runInContext('__lume_pause()', a.ctx);
  assert.equal(keyboardRoot(a.messages), null, 'PAUS disposes keyboard overlay');
  assert.deepEqual(topLevelViews(a.messages).map(n => n.id), [a.ctx.field],
    'only the field itself remains after PAUS');

  ['Switch', 'SegmentedControl', 'Stepper', 'Checkbox', 'Keyboard', 'TextField'].forEach(name => {
    assert.match(shellSrc, new RegExp('shell\\.' + name + ' = ' + name + ';'), name + ' still exported');
    assert.match(dtsSrc, new RegExp('function ' + name + '\\('), name + ' still declared');
  });
  ['SwitchProps', 'SegmentedControlProps', 'StepperProps', 'CheckboxProps', 'KeyboardProps',
    'TextFieldProps'].forEach(name => {
    assert.match(dtsSrc, new RegExp('interface ' + name + '\\b'), name + ' still declared');
  });
});

ok('9. ENTER invokes onSubmit with the current controlled text', () => {
  const a = boot(CONTROLLED);
  a.press(a.ctx.field);
  a.press(keyButton(a.messages, 'ENTER').id);
  assert.ok(Array.from(a.ctx.events).includes('submit:abc'), 'onSubmit receives current text');
  assert.equal(displayTextOf(a.messages, a.ctx.field), 'abc|', 'submit does not mutate text');
});

console.log('ALL R338_TEXTFIELD CHECKS PASSED (' + passed + ')');
