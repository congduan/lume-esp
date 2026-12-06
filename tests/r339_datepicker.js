/* r339 host harness for lume.ui.shell.DatePicker.
 * Standalone CommonJS; loads the real firmware prelude via prelude_runner.js
 * and prepends runtime/shell.js, exactly like tests/r338_textfield.js.
 *
 *   node tests/r339_datepicker.js
 *
 * Wheels are driven through the real option-row press handlers and the real
 * lume.gesture pan pipeline; no component-internal function is invoked
 * directly. Logic and node-tree assertions only -- on-device touch feel and
 * CO5300 contrast stay deferred to board bring-up. */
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
const ATTR_OPACITY = 15;
const ATTR_X = 18;
const MASK_OPACITY = Math.round(0.65 * 255);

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

function textOf(messages, id) {
  const writes = messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === ATTR_TEXT);
  assert.ok(writes.length, 'node ' + id + ' must have an ATTR_TEXT write');
  return writes[writes.length - 1][3];
}

function buttons(messages) {
  return buildTree(messages).live.filter(n => n.kind === 2);
}

function buttonsByText(messages, label) {
  return buttons(messages).filter(n => textOf(messages, n.id) === label);
}

function buttonByText(messages, label) {
  const found = buttonsByText(messages, label);
  assert.ok(found.length, 'button ' + label + ' must exist');
  return found[found.length - 1];
}

function overlay(a) {
  const tops = topLevelViews(a.messages);
  const mask = tops.find(n => n.attrs[ATTR_OPACITY] === MASK_OPACITY);
  const card = tops.find(n => n.id !== mask.id && n.id !== a.ctx.dp.root);
  assert.ok(mask, 'modal mask mounted');
  assert.ok(card, 'picker card mounted');
  return { mask, card, tops };
}

/* Numeric Text nodes are wheel option labels. Climb Text -> row View ->
 * inner strip -> column outer, then use the outer x to order YEAR/MONTH/DAY
 * (or HOUR/MIN/SEC) exactly as they are laid out left to right. */
function columns(a) {
  const tree = buildTree(a.messages);
  const card = overlay(a).card;
  const groups = new Map();
  for (const n of tree.live) {
    if (n.kind !== 1) continue;
    const label = textOf(a.messages, n.id);
    if (typeof label !== 'string' || !/^\d+$/.test(label)) continue;
    const row = tree.nodes.get(n.parent);
    const inner = row && tree.nodes.get(row.parent);
    const outer = inner && tree.nodes.get(inner.parent);
    if (!row || !inner || !outer || outer.parent !== card.id) continue;
    if (!groups.has(outer.id)) groups.set(outer.id, { outer, inner, rows: [] });
    groups.get(outer.id).rows.push({
      node: row, text: label, visible: row.attrs[ATTR_VISIBLE] !== 0,
    });
  }
  return [...groups.values()].sort((x, y) => x.outer.attrs[ATTR_X] - y.outer.attrs[ATTR_X]);
}

function visibleRows(col) { return col.rows.filter(r => r.visible); }

function pressRow(a, col, label) {
  const row = visibleRows(col).find(r => r.text === label);
  assert.ok(row, 'visible option row ' + label + ' must exist');
  a.press(row.node.id);
}

function headerLabels(a) {
  const wanted = ['YEAR', 'MONTH', 'DAY', 'HOUR', 'MIN', 'SEC'];
  return buildTree(a.messages).live
    .filter(n => n.kind === 1 && wanted.includes(textOf(a.messages, n.id)))
    .map(n => textOf(a.messages, n.id));
}

function expectErr(code, ctorName, ctx) {
  let caught = null;
  try { vm.runInContext(code, ctx); } catch (e) { caught = e; }
  assert.ok(caught, 'expected ' + ctorName + ' for ' + code);
  assert.equal(caught.name, ctorName);
}

const DATE_BOOT = `
  globalThis.dp = lume.ui.shell.DatePicker({
    value: '2026-12-06', min: '2000-01-01', max: '2100-12-31',
    onChange: function (v) { events.push('change:' + v); },
    onClose: function () { events.push('close'); },
  });
  globalThis.events = [];
  globalThis.root = dp.open();
`;

ok('1. shell.DatePicker exists, open() returns root, close() is idempotent, props validate', () => {
  const a = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({
      value: '2026-12-06', min: '2000-01-01', max: '2100-12-31',
      title: 'Pick a date', onChange: function () {}, onClose: function () {},
    });
  `);
  assert.equal(typeof a.ctx.lume.ui.shell.DatePicker, 'function');
  assert.equal(typeof a.ctx.dp.root, 'number', 'root is a stable node id');
  assert.ok(a.ctx.dp.root > 0);
  assert.equal(typeof a.ctx.dp.open, 'function');
  assert.equal(typeof a.ctx.dp.close, 'function');
  assert.equal(vm.runInContext('dp.open()', a.ctx), a.ctx.dp.root, 'open() returns root');
  assert.equal(vm.runInContext('dp.open()', a.ctx), a.ctx.dp.root, 'reopen is idempotent');
  vm.runInContext('dp.close(); dp.close();', a.ctx);

  expectErr('lume.ui.shell.DatePicker({ mode: "datetime" })', 'TypeError', a.ctx);
  expectErr('lume.ui.shell.DatePicker({ value: 123 })', 'TypeError', a.ctx);
  expectErr('lume.ui.shell.DatePicker({ min: "bad" })', 'TypeError', a.ctx);
  expectErr('lume.ui.shell.DatePicker({ min: "2026-02-30" })', 'TypeError', a.ctx);
  expectErr('lume.ui.shell.DatePicker({ min: "2026-05-01", max: "2026-01-01" })', 'RangeError', a.ctx);
  expectErr('lume.ui.shell.DatePicker({ onChange: "no" })', 'TypeError', a.ctx);
  expectErr('lume.ui.shell.DatePicker({ title: "\u2603" })', 'TypeError', a.ctx);
});

ok('2. date mode mounts three wheels YEAR/MONTH/DAY with 101 years, 12 months and 31 day slots', () => {
  const a = boot(DATE_BOOT);
  const o = overlay(a);
  assert.equal(o.tops.length, 3, 'root + mask + card only');
  assert.equal(o.mask.attrs[ATTR_X], 0);
  assert.equal(o.card.attrs[2], 420, 'panel width capped at 420');
  assert.ok(o.card.attrs[3] <= 480, 'panel height within screen');
  const cols = columns(a);
  assert.equal(cols.length, 3, 'three option columns');
  assert.equal(visibleRows(cols[0]).length, 101, '2000..2100 inclusive');
  assert.equal(visibleRows(cols[1]).length, 12, 'months always 12');
  assert.equal(visibleRows(cols[2]).length, 31, 'December has 31 day slots');
  assert.deepEqual(headerLabels(a), ['YEAR', 'MONTH', 'DAY']);
  assert.equal(a.ctx.dp.value(), '2026-12-06');

  const round = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({ value: '2026-12-06', title: 'Pick a date' });
    dp.open();
  `, { screen: { w: 466, h: 466, shape: 'round' } });
  const roundCard = overlay(round).card;
  assert.equal(roundCard.attrs[ATTR_X], 76, 'round x = safe inset 68 + 8 margin');
  assert.equal(roundCard.attrs[2], 313, 'round width fits the inscribed safe square');
  assert.ok(roundCard.attrs[19] + roundCard.attrs[3] <= 389, 'round panel stays inside safe box');
});

ok('3. time mode mounts HOUR/MIN/SEC wheels and HH:MM value format', () => {
  const a = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({ mode: 'time', value: '13:45' });
    dp.open();
  `);
  const cols = columns(a);
  assert.equal(cols.length, 3);
  assert.equal(visibleRows(cols[0]).length, 24);
  assert.equal(visibleRows(cols[1]).length, 60);
  assert.equal(visibleRows(cols[2]).length, 60);
  assert.deepEqual(headerLabels(a), ['HOUR', 'MIN', 'SEC']);
  assert.equal(a.ctx.dp.value(), '13:45');
});

ok('4. leap years and month lengths converge the day column (2000/2024/1900/2100)', () => {
  const a = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({
      value: '2026-02-01', min: '1900-01-01', max: '2100-12-31',
    });
    dp.open();
  `);
  const leap = year => {
    const cols = columns(a);
    pressRow(a, cols[0], year);
    return visibleRows(columns(a)[2]).length;
  };
  assert.equal(leap('2000'), 29, '2000 is a leap year (divisible by 400)');
  assert.equal(leap('2024'), 29, '2024 is a leap year (divisible by 4, not 100)');
  assert.equal(leap('1900'), 28, '1900 is not a leap year (divisible by 100)');
  assert.equal(leap('2100'), 28, '2100 is not a leap year (divisible by 100)');
  assert.equal(a.ctx.dp.value(), '2100-02-01');

  const b = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({
      value: '2026-01-31', min: '1900-01-01', max: '2100-12-31',
    });
    dp.open();
  `);
  pressRow(b, columns(b)[1], '04');
  assert.equal(b.ctx.dp.value(), '2026-04-30', 'Jan 31 -> Apr converges to 30');
  pressRow(b, columns(b)[1], '02');
  assert.equal(b.ctx.dp.value(), '2026-02-28', 'Apr 30 -> Feb converges to 28');
  pressRow(b, columns(b)[0], '2024');
  assert.equal(b.ctx.dp.value(), '2024-02-28', 'a valid day is kept when switching year');
  pressRow(b, columns(b)[2], '29');
  assert.equal(b.ctx.dp.value(), '2024-02-29', 'Feb 2024 offers day 29');
  assert.equal(b.ctx.dp.value(), '2024-02-29');
  pressRow(b, columns(b)[1], '03');
  assert.equal(b.ctx.dp.value(), '2024-03-29', 'valid day is preserved on month change');
});

ok('5. out-of-range values clamp on init and boundary stepping is blocked', () => {
  const low = boot(`globalThis.dp = lume.ui.shell.DatePicker({ value: '1999-06-15', min: '2000-01-01' }); dp.open();`);
  assert.equal(low.ctx.dp.value(), '2000-01-01', 'below min clamps to min');
  const high = boot(`globalThis.dp = lume.ui.shell.DatePicker({ value: '2200-01-01', max: '2100-12-31' }); dp.open();`);
  assert.equal(high.ctx.dp.value(), '2100-12-31', 'above max clamps to max');

  const a = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({ value: '2000-01-01', min: '2000-01-01', max: '2100-12-31' });
    dp.open();
  `);
  buttonsByText(a.messages, '-').slice(0, 3).forEach(b => a.press(b.id));
  assert.equal(a.ctx.dp.value(), '2000-01-01', 'no column steps below min');
  const b = boot(`
    globalThis.dp = lume.ui.shell.DatePicker({ value: '2100-12-31', min: '2000-01-01', max: '2100-12-31' });
    dp.open();
  `);
  buttonsByText(b.messages, '+').slice(0, 3).forEach(id => b.press(id.id));
  assert.equal(b.ctx.dp.value(), '2100-12-31', 'no column steps above max');
});

ok('6. onChange fires once on OK with a padded date; onClose follows it exactly once', () => {
  const a = boot(DATE_BOOT);
  pressRow(a, columns(a)[2], '15');
  assert.equal(a.ctx.dp.value(), '2026-12-15');
  assert.deepEqual(Array.from(a.ctx.events), [], 'selection alone emits nothing');
  a.press(buttonByText(a.messages, 'OK').id);
  assert.deepEqual(Array.from(a.ctx.events), ['change:2026-12-15', 'close'],
    'onChange -> onClose ordering is fixed');
  assert.match(String(a.ctx.events[0]).slice(7), /^\d{4}-\d{2}-\d{2}$/, 'padded YYYY-MM-DD');
  assert.equal(topLevelViews(a.messages).length, 1, 'overlay removed on confirm');
});

ok('7. onClose is single-shot across close(), cancel and reopen', () => {
  const a = boot(DATE_BOOT);
  vm.runInContext('dp.close(); dp.close();', a.ctx);
  assert.deepEqual(Array.from(a.ctx.events), ['close'], 'close() fires onClose once');
  vm.runInContext('dp.open();', a.ctx);
  a.press(buttonByText(a.messages, 'CANCEL').id);
  assert.deepEqual(Array.from(a.ctx.events), ['close', 'close'], 'cancel fires once');
  vm.runInContext('dp.close();', a.ctx);
  assert.equal(a.ctx.events.length, 2, 'post-close calls are inert');
});

ok('8. signal getter value is read at open(), not snapshotted at construction', () => {
  const a = boot(`
    globalThis.reads = 0;
    globalThis.v = signal('2020-01-01');
    globalThis.dp = lume.ui.shell.DatePicker({
      value: function () { reads++; return v(); }, min: '2000-01-01', max: '2100-12-31',
    });
  `);
  assert.equal(a.ctx.reads, 0, 'getter not called at construction');
  vm.runInContext('dp.open();', a.ctx);
  assert.equal(a.ctx.reads, 1);
  assert.equal(a.ctx.dp.value(), '2020-01-01');
  vm.runInContext('dp.close(); v.set("2030-05-06"); dp.open();', a.ctx);
  assert.equal(a.ctx.reads, 2);
  assert.equal(a.ctx.dp.value(), '2030-05-06', 'second open reads the current value');
});

ok('9. dispose removes root, mask, card and every wheel node; repeated dispose is safe', () => {
  const a = boot(DATE_BOOT);
  const tree = buildTree(a.messages);
  const o = overlay(a);
  const captured = [o.mask.id, o.card.id, a.ctx.dp.root,
    ...columns(a).flatMap(col => [col.outer.id, col.inner.id, ...col.rows.map(r => r.node.id)])];
  assert.ok(captured.length > 10, 'captured a full wheel tree');
  vm.runInContext('lume.ui.shell.dispose(dp.root); lume.ui.shell.dispose(dp.root);', a.ctx);
  const after = buildTree(a.messages);
  captured.forEach(id => assert.equal(after.isAlive(id), false, 'node ' + id + ' removed'));
  assert.equal(topLevelViews(a.messages).length, 0, 'no mask/root residue');
  assert.ok(a.messages.some(m => m[0] === 'remove' && m[1] === o.mask.id), 'lume.removeChild(mask)');
  assert.deepEqual(Array.from(a.ctx.events), [], 'dispose is silent');
  assert.ok(tree.live.length > captured.length, 'tree was populated before dispose');
});

ok('10. real pan gesture moves a wheel, PAUS closes the overlay once', () => {
  const a = boot(DATE_BOOT);
  const yearCol = columns(a)[0];
  a.gesture(yearCol.outer.id, 0, 100, 200, 0);
  a.gesture(yearCol.outer.id, 1, 100, 160, 100);
  a.gesture(yearCol.outer.id, 2, 100, 160, 130);
  assert.equal(a.ctx.dp.value(), '2027-12-06', 'dy=-40 advances one year');
  assert.deepEqual(Array.from(a.ctx.events), [], 'drag emits no onChange');
  vm.runInContext('__lume_pause();', a.ctx);
  assert.deepEqual(Array.from(a.ctx.events), ['close'], 'PAUS fires onClose once');
  assert.equal(topLevelViews(a.messages).length, 1, 'PAUS removes the overlay');
});

ok('11. existing shell exports and declarations remain intact', () => {
  ['TextField', 'ActionSheet', 'Dialog', 'Keyboard', 'DatePicker'].forEach(name => {
    assert.match(shellSrc, new RegExp('shell\\.' + name + ' = ' + name + ';'), name + ' still exported');
    assert.match(dtsSrc, new RegExp('function ' + name + '\\('), name + ' still declared');
  });
  ['TextFieldProps', 'ActionSheetProps', 'DatePickerProps', 'DateValue'].forEach(name => {
    assert.match(dtsSrc, new RegExp('(interface|type) ' + name + '\\b'), name + ' still declared');
  });
});

console.log('ALL R339_DATEPICKER CHECKS PASSED (' + passed + ')');
