/* r340 host harness for lume.ui.shell.Tabs.
 * Standalone CommonJS; loads the real firmware prelude via prelude_runner.js
 * and prepends runtime/shell.js, exactly like tests/r339_datepicker.js.
 *
 *   node tests/r340_tabs.js
 *
 * Headers are pressed through the real press handlers and page pans go
 * through the real lume.gesture pan pipeline; no component-internal function
 * is called directly. Logic and node-tree assertions only -- on-device touch
 * feel and CO5300 contrast stay deferred to board bring-up. */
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
const ATTR_VISIBLE = 5;
const ATTR_X = 18;
const ATTR_HEIGHT = 3;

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

function findByText(messages, label) {
  const tree = buildTree(messages);
  const found = tree.live.filter(n => {
    const writes = messages.filter(m => m[0] === 'attr' && m[1] === n.id && m[2] === ATTR_TEXT);
    return writes.length && writes[writes.length - 1][3] === label;
  });
  assert.equal(found.length, 1, 'exactly one live node with text ' + label);
  return found[0];
}

function indicator(messages) {
  const tree = buildTree(messages);
  const found = tree.live.filter(n => n.kind === 0 &&
    n.attrs[ATTR_HEIGHT] === 4 && n.attrs[ATTR_X] !== undefined);
  assert.equal(found.length, 1, 'exactly one indicator node (height 4)');
  return found[0];
}

function pressTab(a, label) {
  const tree = buildTree(a.messages);
  const head = tree.nodes.get(findByText(a.messages, label).parent);
  assert.ok(head, 'header view for ' + label + ' must exist');
  a.press(head.id);
}

const THREE = `
var events = [];
var made = [0, 0, 0];
var tabs = lume.ui.shell.Tabs({
  tabs: [
    { label:'ONE', content:function () { made[0]++; return Text({text:'INFO-CONTENT', style:{fontSize:14}}); } },
    { label:'TWO', content:function () { made[1]++; return Text({text:'LIST-CONTENT', style:{fontSize:14}}); } },
    { label:'THREE', content:function () { made[2]++; return Text({text:'TOOLS-CONTENT', style:{fontSize:14}}); } }
  ],
  onChange: function (i) { events.push(i); }
});
`;

ok('1. shell.Tabs is a function and returns the four-member handle', () => {
  const a = boot(THREE);
  assert.equal(typeof a.ctx.lume.ui.shell.Tabs, 'function');
  const t = a.ctx.tabs;
  assert.equal(typeof t.root, 'number');
  assert.equal(typeof t.setIndex, 'function');
  assert.equal(typeof t.getIndex, 'function');
  assert.equal(typeof t.dispose, 'function');
});

ok('2. three pages start at index 0 with only page 0 content mounted', () => {
  const a = boot(THREE);
  assert.equal(a.ctx.tabs.getIndex(), 0);
  assert.deepEqual(Array.from(a.ctx.made), [1, 0, 0], 'content built once, lazily');
  const info = findByText(a.messages, 'INFO-CONTENT');
  assert.ok(info.parent > 0, 'page 0 content attached to the content host');
  assert.equal(info.attrs[ATTR_VISIBLE] === 0 || info.attrs[ATTR_VISIBLE] === undefined, false);
  assert.throws(() => findByText(a.messages, 'LIST-CONTENT'), /exactly one/);
  assert.throws(() => findByText(a.messages, 'TOOLS-CONTENT'), /exactly one/);
});

ok('3. tapping the second header switches once, parks old content and animates the indicator', () => {
  const a = boot(THREE);
  const info = findByText(a.messages, 'INFO-CONTENT');
  const host = info.parent;
  pressTab(a, 'TWO');
  assert.equal(a.ctx.tabs.getIndex(), 1);
  assert.deepEqual(Array.from(a.ctx.events), [1], 'onChange fires exactly once');
  const parked = findByText(a.messages, 'INFO-CONTENT');
  assert.notEqual(parked.parent, host, 'old content left the content host');
  assert.equal(parked.attrs[ATTR_VISIBLE], 0, 'old content hidden');
  const list = findByText(a.messages, 'LIST-CONTENT');
  assert.equal(list.parent, host, 'new content in the content host');
  assert.equal(list.attrs[ATTR_VISIBLE], 1);
  const ind = indicator(a.messages);
  const step = ind.attrs[ATTR_X] + Math.floor((buildTree(a.messages).nodes.get(a.ctx.tabs.root).attrs[2] - 4) / 3) + 2;
  assert.ok(a.messages.some(m => m[0] === 'animate' && m[1] === ind.id &&
    m[2] === ATTR_X && m[4] === step && m[5] === 180),
    'indicator animates ATTR_X to the second tab in 180ms');
});

ok('4. setIndex clamps both ends and a same-value set does not call onChange', () => {
  const a = boot(THREE);
  assert.equal(a.ctx.tabs.setIndex(99), 0);
  assert.equal(a.ctx.tabs.getIndex(), 2);
  assert.deepEqual(Array.from(a.ctx.events), [2]);
  assert.equal(a.ctx.tabs.setIndex(2), 0);
  assert.deepEqual(Array.from(a.ctx.events), [2], 'same index is a no-op');
  assert.equal(a.ctx.tabs.setIndex(-5), 0);
  assert.equal(a.ctx.tabs.getIndex(), 0);
  assert.deepEqual(Array.from(a.ctx.events), [2, 0]);
});

ok('5. one horizontal pan switches one page; extra moves in the same pan switch nothing', () => {
  const a = boot(THREE);
  const host = findByText(a.messages, 'INFO-CONTENT').parent;
  a.gesture(host, 0, 300, 220, 0);
  a.gesture(host, 1, 240, 220, 60);   /* dx = -60, dy = 0 */
  assert.equal(a.ctx.tabs.getIndex(), 1, 'distance clears the 40px threshold');
  a.gesture(host, 1, 180, 220, 80);   /* dx = -120: same gesture */
  a.gesture(host, 2, 180, 220, 100);
  assert.equal(a.ctx.tabs.getIndex(), 1, 'one gesture commits at most once');
  assert.deepEqual(Array.from(a.ctx.events), [1]);
});

ok('6. switching back reuses the cached content node (same id, no rebuild)', () => {
  const a = boot(THREE);
  const firstId = findByText(a.messages, 'INFO-CONTENT').id;
  const host = buildTree(a.messages).nodes.get(firstId).parent;
  a.ctx.tabs.setIndex(2);
  a.ctx.tabs.setIndex(0);
  const again = findByText(a.messages, 'INFO-CONTENT');
  assert.equal(again.id, firstId, 'same node object id after a round trip');
  assert.equal(again.parent, host, 're-parented into the content host');
  assert.equal(again.attrs[ATTR_VISIBLE], 1);
  assert.deepEqual(Array.from(a.ctx.made), [1, 0, 1], 'content factory called once per page');
});

ok('7. a throwing onChange does not stop the index update or later switches', () => {
  const a = boot(`
    var events = [];
    var tabs = lume.ui.shell.Tabs({
      tabs: [
        { label:'ONE', content:function () { return Text({text:'P0'}); } },
        { label:'TWO', content:function () { return Text({text:'P1'}); } }
      ],
      onChange: function (i) { events.push(i); throw new Error('boom'); }
    });
  `);
  a.ctx.tabs.setIndex(1);
  assert.equal(a.ctx.tabs.getIndex(), 1, 'index still updated');
  assert.deepEqual(Array.from(a.ctx.events), [1]);
  a.ctx.tabs.setIndex(0);
  assert.equal(a.ctx.tabs.getIndex(), 0, 'still switchable afterwards');
  assert.deepEqual(Array.from(a.ctx.events), [1, 0]);
});

ok('8. empty and single-page arrays do not throw; indicator hidden below two pages', () => {
  const empty = boot(`
    var tabs = lume.ui.shell.Tabs({
      tabs: [], onChange: function () { throw new Error('must not fire'); }
    });
  `);
  assert.equal(empty.ctx.tabs.getIndex(), 0);
  assert.equal(empty.ctx.tabs.setIndex(99), 0, 'clamped with no pages');
  assert.equal(indicator(empty.messages).attrs[ATTR_VISIBLE], 0);
  const one = boot(`
    var tabs = lume.ui.shell.Tabs({
      tabs: [ { label:'ONLY', content:function () { return Text({text:'ONLY-CONTENT'}); } } ]
    });
  `);
  assert.equal(one.ctx.tabs.getIndex(), 0);
  assert.equal(one.ctx.tabs.setIndex(4), 0);
  assert.equal(one.ctx.tabs.getIndex(), 0, 'single page cannot switch');
  assert.equal(indicator(one.messages).attrs[ATTR_VISIBLE], 0);
  assert.equal(findByText(one.messages, 'ONLY-CONTENT').attrs[ATTR_VISIBLE], 1);
});

ok('9. without anim support the indicator snaps instantly', () => {
  const a = boot(`
    lume.anim.to = undefined;
    var tabs = lume.ui.shell.Tabs({
      tabs: [
        { label:'ONE', content:function () { return Text({text:'Q0'}); } },
        { label:'TWO', content:function () { return Text({text:'Q1'}); } }
      ]
    });
    tabs.setIndex(1);
  `);
  const ind = indicator(a.messages);
  assert.equal(ind.attrs[ATTR_X], Math.floor((buildTree(a.messages).nodes.get(a.ctx.tabs.root).attrs[2] - 2) / 2) + 2);
  assert.equal(a.messages.filter(m => m[0] === 'animate').length, 0, 'no animation was attempted');
});

ok('10. dispose removes every node and is idempotent', () => {
  const a = boot(THREE);
  const tree = buildTree(a.messages);
  const rootId = a.ctx.tabs.root;
  const owned = [];
  const walk = id => {
    owned.push(id);
    for (const n of tree.nodes.values()) {
      if (n.id !== id && n.parent === id && tree.isAlive(n.id)) walk(n.id);
    }
  };
  walk(rootId);
  assert.ok(owned.length > 5, 'tree populated before dispose');
  a.ctx.tabs.dispose();
  const after = buildTree(a.messages);
  for (const id of owned) assert.equal(after.isAlive(id), false, 'node ' + id + ' removed');
  assert.equal(after.isAlive(rootId), false, 'root removed');
  a.ctx.tabs.dispose();
  assert.equal(a.ctx.tabs.setIndex(1), 0, 'setIndex is safe after dispose');
  assert.equal(a.ctx.tabs.getIndex(), 0, 'index frozen after dispose');
});

ok('11. existing shell exports and declarations remain intact', () => {
  ['DatePicker', 'SegmentedControl', 'ActionSheet', 'TextField', 'Tabs'].forEach(name => {
    assert.match(shellSrc, new RegExp('shell\\.' + name + ' = ' + name + ';'), name + ' still exported');
    assert.match(dtsSrc, new RegExp('function ' + name + '\\('), name + ' still declared');
  });
  ['DatePickerProps', 'SegmentedControlProps', 'ActionSheetProps', 'TextFieldProps',
    'TabsProps', 'TabsInstance', 'TabDescriptor'].forEach(name => {
    assert.match(dtsSrc, new RegExp('(interface|type) ' + name + '\\b'), name + ' still declared');
  });
});

console.log('PASS r340_tabs: ' + passed + ' checks');
