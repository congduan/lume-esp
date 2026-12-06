/* r345 host harness for lume.ui.shell.Accordion: collapsible section container,
 * lazy content construction + caching, single/multi open modes, disabled items,
 * two-state ASCII chevron, single shared 16ms height-ease interval and dispose
 * cleanup chain. Standalone CommonJS, no node --test.
 *
 *   node tests/r345_accordion.js
 *
 * Uses the same prelude_runner + fake clock + clearInterval spy style as
 * tests/r341_range_slider.js and the message-stream tree helpers from
 * tests/r340_tabs.js. Logic and node-tree assertions only -- on-device touch
 * feel and CO5300 contrast stay deferred to board bring-up. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const shell = fs.readFileSync('runtime/shell.js', 'utf8');
const ATTR_TEXT = 0;
const ATTR_HEIGHT = 3;
const ATTR_VISIBLE = 5;
const ATTR_PARENT = 6;
const ATTR_HEIGHT_AUTO = 44;

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r345_accordion ' + name);
}

function instrument(s) {
  vm.runInContext(
    'var __now=0;lume._nowMs=function(){return __now;};' +
    'lume._systemTime=function(){return __now;};' +
    'var __cleared=[];var __origClear=lume.system.clearInterval;' +
    'lume.system.clearInterval=function(id){__cleared.push(id);return __origClear(id);};',
    s.ctx
  );
  return s;
}

function boot(appJs) {
  return instrument(runApp(shell + '\n' + appJs));
}

function buildTree(messages) {
  const nodes = new Map();
  const removed = new Set();
  for (const m of messages) {
    if (m[0] === 'create') {
      nodes.set(m[1], { id: m[1], kind: m[2], parent: m[3], attrs: {}, children: [] });
      if (nodes.has(m[3])) nodes.get(m[3]).children.push(m[1]);
    } else if (m[0] === 'attr') {
      const n = nodes.get(m[1]);
      if (!n) continue;
      if (m[2] === ATTR_PARENT) {
        const oldP = nodes.get(n.parent);
        if (oldP) oldP.children = oldP.children.filter(c => c !== m[1]);
        n.parent = m[3];
        if (nodes.has(m[3])) nodes.get(m[3]).children.push(m[1]);
      } else {
        n.attrs[m[2]] = m[3];
      }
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

function findHeaderByTitle(messages, title) {
  const tree = buildTree(messages);
  const found = tree.live.filter(n => n.attrs[ATTR_TEXT] === title);
  assert.equal(found.length, 1, 'exactly one live title node for ' + title);
  const header = tree.nodes.get(found[0].parent);
  assert.ok(header, 'header view must exist for ' + title);
  return { header, card: tree.nodes.get(header.parent), tree };
}

function pressSection(s, title) {
  const { header } = findHeaderByTitle(s.messages, title);
  s.press(header.id);
}

function sectionState(s, title) {
  const { header, card, tree } = findHeaderByTitle(s.messages, title);
  const headerTexts = header.children.map(id => tree.nodes.get(id)).filter(Boolean);
  const chevron = headerTexts[1];
  const body = card.children.map(id => tree.nodes.get(id)).find(n => n && n.id !== header.id);
  return {
    header,
    card,
    chevronText: chevron ? chevron.attrs[ATTR_TEXT] : null,
    body,
    bodyVisible: body ? body.attrs[ATTR_VISIBLE] : null,
    bodyHeight: body ? body.attrs[ATTR_HEIGHT] : null,
    bodyAuto: body ? body.attrs[ATTR_HEIGHT_AUTO] : null,
  };
}

function changes(s) { return JSON.parse(vm.runInContext('JSON.stringify(changes)', s.ctx)); }
function built(s) { return JSON.parse(vm.runInContext('JSON.stringify(built)', s.ctx)); }
function timers(s) { return vm.runInContext('Object.keys(__timers).length', s.ctx); }
function cleared(s) { return vm.runInContext('__cleared.length', s.ctx); }
function tick(s, t) { vm.runInContext('__now=' + t + ';__lume_tick();', s.ctx); }
function removeCount(s) { return s.messages.filter(m => m[0] === 'remove').length; }

function threeApp(extra) {
  return (
    'globalThis.changes=[];globalThis.built=[0,0,0];globalThis.nodes=[];' +
    'globalThis.acc=lume.ui.shell.Accordion({' +
    'width:328,' +
    'items:[' +
    '  {title:"NETWORK",content:function(){built[0]++;var n=View({style:{width:304,height:60}},[Text({text:"NET-BODY",style:{fontSize:14}})]);nodes[0]=n;return n;}},' +
    '  {title:"DISPLAY",content:function(){built[1]++;var n=View({style:{width:304,height:80}},[Text({text:"DISP-BODY",style:{fontSize:14}})]);nodes[1]=n;return n;}},' +
    '  {title:"ABOUT",content:function(){built[2]++;var n=View({style:{width:304,height:48}},[Text({text:"ABOUT-BODY",style:{fontSize:14}})]);nodes[2]=n;return n;}}' +
    '],' +
    'onChange:function(idx){changes.push(idx);}' +
    (extra || '') +
    '});'
  );
}

check('1. normal render with 3 items; empty items renders empty container; non-array throws', () => {
  const s = boot(threeApp(',animateMs:0'));
  assert.equal(vm.runInContext('typeof lume.ui.shell.Accordion', s.ctx), 'function');
  assert.ok(s.ctx.acc > 0, 'returns positive root node id');
  for (const title of ['NETWORK', 'DISPLAY', 'ABOUT']) {
    const st = sectionState(s, title);
    assert.equal(st.chevronText, '>', title + ' starts collapsed');
    assert.equal(st.bodyVisible, 0, title + ' body starts hidden');
    assert.equal(st.bodyHeight, 0, title + ' body height starts at 0');
  }
  assert.deepEqual(changes(s), [], 'no onChange on initial render');
  assert.deepEqual(built(s), [0, 0, 0], 'no content built while collapsed');

  const empty = boot('globalThis.acc=lume.ui.shell.Accordion({items:[]});');
  assert.ok(empty.ctx.acc > 0, 'empty items returns a valid container node');
  const emptyTree = buildTree(empty.messages);
  assert.equal(emptyTree.nodes.get(empty.ctx.acc).children.length, 0, 'empty container has zero children');
  assert.equal(timers(empty), 0, 'empty container creates no timers');

  const bad = boot('');
  assert.throws(() => vm.runInContext('lume.ui.shell.Accordion({})', bad.ctx),
    { name: 'TypeError', message: /items must be an array/ });
  assert.throws(() => vm.runInContext('lume.ui.shell.Accordion({items:"bad"})', bad.ctx),
    { name: 'TypeError', message: /items must be an array/ });
});

check('2. allowMultiple=false enforces exclusive open (0 -> 1 auto-collapses 0)', () => {
  const s = boot(threeApp(',animateMs:0'));
  pressSection(s, 'NETWORK');
  assert.deepEqual(changes(s), [[0]], 'opening 0 reports [0]');
  assert.equal(sectionState(s, 'NETWORK').chevronText, '\\/');
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 1);

  pressSection(s, 'DISPLAY');
  assert.deepEqual(changes(s), [[0], [1]], 'opening 1 closes 0 and reports [1]');
  assert.equal(sectionState(s, 'NETWORK').chevronText, '>');
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 0);
  assert.equal(sectionState(s, 'NETWORK').bodyHeight, 0);
  assert.equal(sectionState(s, 'DISPLAY').chevronText, '\\/');
  assert.equal(sectionState(s, 'DISPLAY').bodyVisible, 1);

  pressSection(s, 'DISPLAY');
  assert.deepEqual(changes(s), [[0], [1], []], 'pressing open section collapses it');
  assert.equal(sectionState(s, 'DISPLAY').bodyVisible, 0);
});

check('3. allowMultiple=true keeps multiple sections open in ascending index order', () => {
  const s = boot(threeApp(',allowMultiple:true,animateMs:0'));
  pressSection(s, 'ABOUT');
  assert.deepEqual(changes(s), [[2]]);
  pressSection(s, 'NETWORK');
  assert.deepEqual(changes(s), [[2], [0, 2]], 'indices stay sorted ascending [0,2]');
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 1);
  assert.equal(sectionState(s, 'DISPLAY').bodyVisible, 0);
  assert.equal(sectionState(s, 'ABOUT').bodyVisible, 1);
  pressSection(s, 'ABOUT');
  assert.deepEqual(changes(s), [[2], [0, 2], [0]]);
  assert.equal(sectionState(s, 'ABOUT').bodyVisible, 0);
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 1);
});

check('4. open:true starts expanded without initial onChange and collapses on tap', () => {
  const s = boot(
    'globalThis.changes=[];globalThis.built=[0,0,0];' +
    'globalThis.acc=lume.ui.shell.Accordion({width:328,animateMs:0,items:[' +
    '  {title:"SEC-A",open:true,content:function(){built[0]++;return Text({text:"A",style:{fontSize:14}});}},' +
    '  {title:"SEC-B",open:true,content:function(){built[1]++;return Text({text:"B",style:{fontSize:14}});}},' +
    '  {title:"SEC-C",content:function(){built[2]++;return Text({text:"C",style:{fontSize:14}});}}' +
    '],onChange:function(idx){changes.push(idx);}});'
  );
  assert.deepEqual(changes(s), [], 'initial open state does not trigger onChange');
  assert.deepEqual(built(s), [1, 0, 0], 'allowMultiple=false opens only the first open:true item');
  assert.equal(sectionState(s, 'SEC-A').chevronText, '\\/');
  assert.equal(sectionState(s, 'SEC-A').bodyVisible, 1);
  assert.equal(sectionState(s, 'SEC-A').bodyAuto, 1, 'non-fixed content settles to auto height');
  assert.equal(sectionState(s, 'SEC-B').bodyVisible, 0);
  assert.equal(timers(s), 0, 'initial open creates no timer');

  pressSection(s, 'SEC-A');
  assert.deepEqual(changes(s), [[]], 'tapping initially open section collapses it');
  assert.equal(sectionState(s, 'SEC-A').chevronText, '>');
  assert.equal(sectionState(s, 'SEC-A').bodyVisible, 0);
});

check('5. lazy content factory runs once on first expand and is cached across toggles', () => {
  const s = boot(threeApp(',animateMs:0'));
  assert.deepEqual(built(s), [0, 0, 0]);
  pressSection(s, 'DISPLAY');
  assert.deepEqual(built(s), [0, 1, 0], 'built once on first expand');
  const firstNodeId = vm.runInContext('nodes[1]', s.ctx);
  assert.ok(firstNodeId > 0);
  pressSection(s, 'DISPLAY');
  assert.deepEqual(built(s), [0, 1, 0], 'collapse does not rebuild');
  pressSection(s, 'DISPLAY');
  assert.deepEqual(built(s), [0, 1, 0], 're-expand reuses cached node without calling factory');
  assert.equal(vm.runInContext('nodes[1]', s.ctx), firstNodeId, 'exact same child node id kept');
  const tree = buildTree(s.messages);
  assert.ok(tree.isAlive(firstNodeId), 'cached child node remains alive');
});

check('6. disabled section ignores presses with no onChange and no content build', () => {
  const s = boot(
    'globalThis.changes=[];globalThis.built=[0,0];' +
    'globalThis.acc=lume.ui.shell.Accordion({width:328,animateMs:0,items:[' +
    '  {title:"LOCKED",disabled:true,content:function(){built[0]++;return Text({text:"X",style:{fontSize:14}});}},' +
    '  {title:"ACTIVE",content:function(){built[1]++;return Text({text:"Y",style:{fontSize:14}});}}' +
    '],onChange:function(idx){changes.push(idx);}});'
  );
  pressSection(s, 'LOCKED');
  assert.deepEqual(changes(s), [], 'disabled press fires no onChange');
  assert.deepEqual(built(s), [0, 0], 'disabled content factory never called');
  assert.equal(sectionState(s, 'LOCKED').bodyVisible, 0);
  assert.equal(sectionState(s, 'LOCKED').chevronText, '>');

  pressSection(s, 'ACTIVE');
  assert.deepEqual(changes(s), [[1]], 'enabled sibling still works');
  pressSection(s, 'LOCKED');
  assert.deepEqual(changes(s), [[1]], 'disabled press does not close active sibling');
  assert.equal(sectionState(s, 'ACTIVE').bodyVisible, 1);
});

check('7. dispose stops active animation timer (clearInterval spy), cleans child shell nodes and is idempotent', () => {
  const s = boot(
    'globalThis.changes=[];globalThis.childDisposed=0;' +
    'globalThis.acc=lume.ui.shell.Accordion({width:328,animateMs:180,items:[' +
    '  {title:"ONE",content:function(){' +
    '    var sw=lume.ui.shell.RangeSlider({width:260,height:40,value:[10,90],animateMs:100});' +
    '    globalThis.childSlider=sw;return sw;' +
    '  }},' +
    '  {title:"TWO",content:function(){return Text({text:"T",style:{fontSize:14}});}}' +
    '],onChange:function(idx){changes.push(idx);}});'
  );
  pressSection(s, 'ONE');
  tick(s, 16);
  assert.equal(timers(s), 1, 'animation timer active in flight');
  const clearedBefore = cleared(s);
  const removesBefore = removeCount(s);
  vm.runInContext('lume.ui.shell.dispose(acc)', s.ctx);
  assert.equal(timers(s), 0, 'dispose leaves zero residual timers');
  assert.ok(cleared(s) > clearedBefore, 'clearInterval actually invoked on dispose');
  assert.ok(removeCount(s) > removesBefore, 'root (and child shell node) removed');

  const removesAfterFirst = removeCount(s);
  vm.runInContext('lume.ui.shell.dispose(acc)', s.ctx);
  assert.equal(removeCount(s), removesAfterFirst, 'second dispose is a no-op');
});

check('8. animateMs=0 switches instantaneously with zero timers and zero clearInterval calls', () => {
  const s = boot(threeApp(',animateMs:0'));
  assert.equal(timers(s), 0);
  assert.equal(cleared(s), 0);
  pressSection(s, 'NETWORK');
  /* fixed height 60 + 24px vertical padding = 84 */
  assert.equal(sectionState(s, 'NETWORK').bodyHeight, 84, 'immediate snap to target height');
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 1);
  assert.equal(timers(s), 0, 'no interval created');
  assert.equal(cleared(s), 0, 'no interval cleared');
  pressSection(s, 'NETWORK');
  assert.equal(sectionState(s, 'NETWORK').bodyHeight, 0, 'immediate collapse to 0');
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 0);
  assert.equal(timers(s), 0);
  assert.equal(cleared(s), 0);
});

check('9. animateMs=180 eases monotonically and rapid clicks never stack timers', () => {
  const s = boot(threeApp(',animateMs:180'));
  pressSection(s, 'NETWORK');
  assert.equal(timers(s), 1, 'single driver interval started');
  tick(s, 32);
  const midH = sectionState(s, 'NETWORK').bodyHeight;
  assert.ok(midH > 0 && midH < 84, 'height mid-flight is strictly between 0 and 84: ' + midH);
  assert.equal(timers(s), 1);

  /* Rapid click to DISPLAY while NETWORK is still mid-animation: both animate
   * concurrently on the SAME single interval (never stacked). */
  pressSection(s, 'DISPLAY');
  assert.equal(timers(s), 1, 'rapid switch reuses single interval without stacking');
  pressSection(s, 'ABOUT');
  assert.equal(timers(s), 1, 'second rapid switch still keeps exactly 1 interval');

  /* Advance past 180ms from last click (t=32 + 180 = 212) */
  for (const t of [64, 112, 160, 212, 228]) tick(s, t);
  assert.equal(timers(s), 0, 'interval stops once all sections settle');
  assert.equal(sectionState(s, 'NETWORK').bodyHeight, 0);
  assert.equal(sectionState(s, 'NETWORK').bodyVisible, 0);
  assert.equal(sectionState(s, 'DISPLAY').bodyHeight, 0);
  assert.equal(sectionState(s, 'DISPLAY').bodyVisible, 0);
  /* ABOUT height = 48 + 24 = 72 */
  assert.equal(sectionState(s, 'ABOUT').bodyHeight, 72);
  assert.equal(sectionState(s, 'ABOUT').bodyVisible, 1);
});

check('10. multiple Accordion instances coexist independently (no global singleton)', () => {
  const s = boot(
    'globalThis.chA=[];globalThis.chB=[];' +
    'globalThis.a=lume.ui.shell.Accordion({width:200,x:16,y:24,animateMs:0,items:[' +
    '  {title:"A1",content:function(){return Text({text:"a1",style:{fontSize:14}});}}' +
    '],onChange:function(v){chA.push(v);}});' +
    'globalThis.b=lume.ui.shell.Accordion({width:200,x:240,y:24,animateMs:0,items:[' +
    '  {title:"B1",content:function(){return Text({text:"b1",style:{fontSize:14}});}}' +
    '],onChange:function(v){chB.push(v);}});'
  );
  pressSection(s, 'A1');
  pressSection(s, 'B1');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(chA)', s.ctx)), [[0]]);
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(chB)', s.ctx)), [[0]]);
  assert.equal(sectionState(s, 'A1').bodyVisible, 1);
  assert.equal(sectionState(s, 'B1').bodyVisible, 1);

  vm.runInContext('lume.ui.shell.dispose(a)', s.ctx);
  pressSection(s, 'B1');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(chB)', s.ctx)), [[0], []],
    'disposing instance A leaves instance B fully interactive');
});

console.log('PASS ' + cases + ' r345 Accordion cases');
