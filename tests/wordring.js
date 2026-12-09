/*
 * r389 host harness for examples/wordring (tap-only letter-ring word game).
 *
 *   node tests/wordring.js
 *
 * The logic half is split at the GAME-UI marker and run in a bare vm context,
 * like tests/minesweeper.js / tests/memory.js. lume.storage.kv is mocked so the
 * streak / fewest-tries record paths run without NVS. A second half boots the
 * real prelude (tests/lib/prelude_runner.js) to exercise the tap gesture ->
 * rotate / confirm -> draw pipeline and a ~60 s smoke.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/wordring/app.js', 'utf8');
/* r394: the app imports runtime/wrist.js; both vm halves prepend the module
 * (no module resolution in vm). The logic half needs it too: geometry is
 * evaluated before the GAME UI marker where that half is split. */
const wrist = fs.readFileSync('runtime/wrist.js', 'utf8');
const runnable = wrist + '\n' + source.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
const marker = '/* ------------------------------ GAME UI';
let kvStore = {};
const mockLume = {
  storage: { kv: {
    get: (k) => (k in kvStore ? kvStore[k] : null),
    set: (k, v) => { kvStore[k] = v; return 0; },
    remove: (k) => { delete kvStore[k]; return 0; },
  } },
  log: () => {},
};

function logic() {
  const src = wrist + '\n' + source.split(marker)[0].replace(/^\s*import\s+[^;]+;\s*$/gm, '');
  const ctx = vm.createContext({
    lume: mockLume, Math, JSON, console,
    parseInt, parseFloat, isNaN, isFinite,
    String, Number, Boolean, Array, Object,
  });
  vm.runInContext(src, ctx);
  return ctx;
}
const s = logic();
function plain(v) { return JSON.parse(JSON.stringify(v)); } // vm-realm -> host realm

/* Fill a whole guess using the ring logic (set sel per letter, then confirm). */
function setWord(st, word) {
  st.current = '';
  for (const ch of word) {
    st.sel = s.ALPHABET.indexOf(ch.toUpperCase());
    assert.ok(st.sel >= 0, 'letter in alphabet: ' + ch);
    assert.equal(s.wrConfirm(st), 'added');
  }
}

// 0. r64 font discipline: no decorative Unicode in UI strings
{
  const ui = source.split(marker)[1];
  const strings = ui.match(/'[^'\n]*'/g) || [];
  for (const str of strings) {
    const body = str.slice(1, -1);
    assert.ok(/^[\x20-\x7E]*$/.test(body), 'UI string ASCII-only: ' + body);
  }
  console.log('PASS wordring UI strings ASCII-only (r64 font rule)');
}

// 1. embedded dictionary: >=200 unique, all exactly five ASCII lowercase letters
{
  assert.ok(s.WORDS.length >= 200, 'word list >= 200, got ' + s.WORDS.length);
  assert.equal(new Set(s.WORDS).size, s.WORDS.length, 'no duplicate answers');
  for (const w of s.WORDS) assert.match(w, /^[a-z]{5}$/, 'five lowercase ASCII letters: ' + w);
  for (const w of s.WORDS) assert.equal(s.wrJudge(w, w).join(''), 'GGGGG', 'self verdict all green: ' + w);
  console.log('PASS wordring dictionary: ' + s.WORDS.length + ' unique five-letter ASCII words, all self-green');
}

// 2. the alphabet and current-slot formatter replace microscopic glyph spans.
{
  assert.equal(s.ALPHABET, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  assert.equal(s.ALPHABET.length, 26);
  assert.ok(!source.includes('GLYPHS'), 'no 5x7 micro glyph table');
  console.log('PASS wordring alphabet: 26 ring positions; native Text replaces micro glyphs');
}

// 3. verdict basics: green / yellow / grey, no mutation of inputs
{
  assert.equal(s.wrJudge('crane', 'crane').join(''), 'GGGGG', 'exact match');
  assert.equal(s.wrJudge('slate', 'crane').join(''), 'XXGXG', 'two greens only, shared letters in right slot');
  assert.equal(s.wrJudge('notes', 'stone').join(''), 'YYYYY', 'all letters present, all wrong slot');
  assert.equal(s.wrJudge('xxxxx', 'crane').join(''), 'XXXXX', 'nothing present');
  const g = 'crane', a = 'stone';
  s.wrJudge(g, a);
  assert.equal(g, 'crane'); assert.equal(a, 'stone');
  console.log('PASS wordring verdict: green/yellow/grey + input immutability');
}

// 4. duplicate letters: count answer first, then consume yellows left-to-right
{
  assert.equal(s.wrJudge('eerie', 'level').join(''), 'YGXXX',
    'two guess E vs one remaining answer E -> second E is grey');
  assert.equal(s.wrJudge('level', 'eerie').join(''), 'XGXYX',
    'answer has three E, guess has two -> one green and one yellow only');
  assert.equal(s.wrJudge('aabbc', 'abcde').join(''), 'GXYXY',
    'repeated A/B consumed left-to-right');
  assert.equal(s.wrJudge('pupil', 'apple').join(''), 'YXGXY',
    'answer two P + one L, guess two P + one L -> each matched once, left-to-right');
  console.log('PASS wordring duplicate letters: two-pass count, no over-awarding');
}

// 5. fresh round + ring rotation wraps both directions
{
  kvStore = {};
  const st = s.wrNewGame('crane', null);
  assert.equal(st.answer, 'crane');
  assert.equal(st.status, 'play');
  assert.equal(st.attempt, 0);
  assert.equal(st.current, '');
  assert.equal(st.sel, 0);
  assert.equal(plain(st.rows).length, 0);
  assert.equal(st.streak, 0); assert.equal(st.best, 0);
  assert.ok(st.events.some((e) => e.startsWith('new words=')));
  assert.equal(s.wrRotate(st, -1), 'rotated');
  assert.equal(st.sel, 25, 'left from A wraps to Z');
  assert.equal(s.wrRotate(st, 1), 'rotated');
  assert.equal(st.sel, 0, 'right from Z wraps to A');
  for (let i = 0; i < 5; i++) s.wrRotate(st, 1);
  assert.equal(st.sel, 5, 'five steps -> F');
  console.log('PASS wordring new game + rotation: wrap 0..25 both directions');
}

// 6. ring confirm / backspace and the full-slot guard
{
  const st = s.wrNewGame('crane', null);
  st.sel = 0;
  assert.equal(s.wrConfirm(st), 'added');
  assert.equal(st.current, 'a', 'confirm stores lowercase letter');
  assert.equal(s.wrBackspace(st), 'deleted');
  assert.equal(st.current, '');
  assert.equal(s.wrBackspace(st), 'empty', 'empty backspace is a no-op');
  setWord(st, 'abcde');
  assert.equal(st.current, 'abcde');
  assert.equal(s.wrConfirm(st), 'full', 'confirm at 5 letters rejected');
  assert.equal(st.current.length, 5, 'slot count stays capped at 5');
  console.log('PASS wordring confirm/backspace: lowercase slots, full guard');
}

// 7. illegal submit: short row and repeat guess consume no attempt
{
  const st = s.wrNewGame('crane', null);
  assert.equal(s.wrSubmit(st), 'short');
  assert.equal(st.attempt, 0);
  setWord(st, 'slate');
  assert.equal(s.wrSubmit(st), 'submitted');
  assert.equal(st.attempt, 1);
  assert.equal(st.current, '', 'slot clears after submit');
  assert.equal(plain(st.rows).length, 1);
  setWord(st, 'slate');
  assert.equal(s.wrSubmit(st), 'duplicate');
  assert.equal(st.attempt, 1, 'duplicate submit does not spend an attempt');
  console.log('PASS wordring submit guards: short + duplicate rejected, no attempt spent');
}

// 8. win path: records updated, WIN event emitted
{
  kvStore = {};
  const st = s.wrNewGame('crane', null);
  setWord(st, 'slate'); s.wrSubmit(st);
  setWord(st, 'crane');
  assert.equal(s.wrSubmit(st), 'submitted');
  assert.equal(st.status, 'win');
  assert.equal(st.attempt, 2);
  assert.deepEqual(plain(st.rows[1].marks), ['G', 'G', 'G', 'G', 'G']);
  assert.ok(st.events.some((e) => e.startsWith('WIN attempt=2')));
  assert.equal(st.streak, 1); assert.equal(st.best, 2);
  assert.equal(kvStore['wr.streak'], 1);
  assert.equal(kvStore['wr.best'], 2);
  console.log('PASS wordring win: verdict all green, streak + best persisted');
}

// 9. loss path: six wrong guesses lock the board and reset streak
{
  kvStore = { 'wr.streak': 4, 'wr.best': 3 };
  const st = s.wrNewGame('crane', null);
  assert.equal(st.streak, 4, 'streak loaded from KV');
  assert.equal(st.best, 3, 'best loaded from KV');
  for (const w of ['slate', 'point', 'brown', 'fudge', 'mango', 'vivid']) {
    setWord(st, w);
    assert.equal(s.wrSubmit(st), 'submitted');
  }
  assert.equal(st.status, 'lose');
  assert.equal(st.attempt, 6);
  assert.equal(kvStore['wr.streak'], 0, 'streak reset on loss');
  assert.equal(kvStore['wr.best'], 3, 'best unchanged on loss');
  assert.ok(st.events.some((e) => e.startsWith('LOSE answer=crane')));
  assert.equal(s.wrSubmit(st), 'done', 'submit locked after game over');
  assert.equal(s.wrConfirm(st), 'done', 'confirm locked after game over');
  assert.equal(s.wrRotate(st, 1), 'done', 'rotation locked after game over');
  assert.equal(s.wrBackspace(st), 'done', 'backspace locked after game over');
  assert.equal(st.attempt, 6);
  console.log('PASS wordring loss: 6 tries, streak reset, board fully locked');
}

// 10. fewest-tries policy: strictly fewer overwrites, equal/worse keeps
{
  kvStore = { 'wr.best': 5, 'wr.streak': 0 };
  let st = s.wrNewGame('crane', null);
  setWord(st, 'slate'); s.wrSubmit(st);
  setWord(st, 'point'); s.wrSubmit(st);
  setWord(st, 'crane'); s.wrSubmit(st);
  assert.equal(st.status, 'win');
  assert.equal(st.attempt, 3);
  assert.equal(kvStore['wr.best'], 3, 'fewer tries overwrite');

  kvStore = { 'wr.best': 2, 'wr.streak': 0 };
  st = s.wrNewGame('crane', null);
  setWord(st, 'slate'); s.wrSubmit(st);
  setWord(st, 'crane'); s.wrSubmit(st);
  assert.equal(st.status, 'win');
  assert.equal(kvStore['wr.best'], 2, 'worse tries keep old best');

  kvStore = { 'wr.best': 2, 'wr.streak': 0 };
  st = s.wrNewGame('crane', null);
  setWord(st, 'slate'); s.wrSubmit(st);
  setWord(st, 'crane'); s.wrSubmit(st);
  assert.equal(kvStore['wr.best'], 2, 'equal tries keep old best');
  console.log('PASS wordring best: fewer overwrites / worse and equal keep');
}

// 11. KV keys fit NVS cap; throwing storage never crashes a record path
{
  assert.ok(s.KV_STREAK.length <= 15, 'KV_STREAK <= 15 chars: ' + s.KV_STREAK);
  assert.ok(s.KV_BEST.length <= 15, 'KV_BEST <= 15 chars: ' + s.KV_BEST);
  const realGet = mockLume.storage.kv.get;
  const realSet = mockLume.storage.kv.set;
  mockLume.storage.kv.get = () => { throw new Error('nvs unavailable'); };
  mockLume.storage.kv.set = () => { throw new Error('nvs full'); };
  assert.equal(s.wrStreak(), 0);
  assert.equal(s.wrBest(), 0);
  assert.equal(s.wrSaveStreak(7), 7, 'save returns value even if NVS throws');
  assert.equal(s.wrSaveBest(4), 4);
  mockLume.storage.kv.get = realGet;
  mockLume.storage.kv.set = realSet;
  console.log('PASS wordring KV: keys <= 15 chars, storage failures non-fatal');
}

// 12. compact grid geometry follows __lumeScreen instead of r227 scaling.
{
  assert.equal(s.PAD, 44);
  assert.equal(s.CW, 392);
  assert.equal(s.IW, 138);
  assert.equal(s.IH, 166);
  assert.ok(s.IW * s.IH < 230400);
  assert.ok(20 + s.IH + 44 + 72 + 72 <= s.CW);
  console.log('PASS wordring square geometry: 138x166 grid and thumb zones in 392px safe square');
}

/* ---- real prelude: tap ring, press actions, render and KV ---------- */
const uiKv = {};
const logs = [];
let ui = runApp(runnable, {
  filename: 'examples/wordring/app.js', screen: { w: 466, h: 466 },
  kv: { get: k => (k in uiKv ? uiKv[k] : null),
    set: (k, v) => { uiKv[k] = v; return 0; },
    remove: k => { delete uiKv[k]; return 0; } },
  onLog: msg => logs.push(msg),
});
function tap(x, y) { ui.gesture(ui.ctx.ring, 0, x, y, 10); ui.gesture(ui.ctx.ring, 2, x, y, 30); }
const left = () => tap(110, 290);
const middle = () => tap(233, 290);
const right = () => tap(350, 290);
function textAttrs() { return ui.messages.filter(m => m[0] === 'attr' && m[2] === 0); }
function lastText(id) { return textAttrs().filter(m => m[1] === id).at(-1)?.[3]; }
function tapLetter(ch) {
  const target = s.ALPHABET.indexOf(ch.toUpperCase());
  const cur = ui.ctx.state.sel;
  const forward = (target - cur + 26) % 26;
  if (forward <= 13) for (let i = 0; i < forward; i++) right();
  else for (let i = 0; i < 26 - forward; i++) left();
  assert.equal(ui.ctx.state.sel, target);
  middle();
}
function enterWord(w) { for (const ch of w) tapLetter(ch); }
function reset(answer) {
  ui.press(42);
  ui.ctx.state.answer = answer;
  assert.equal(ui.ctx.state.current, '');
  assert.equal(ui.ctx.state.rows.length, 0);
}

// 13. first paint: 5x6 grid, empty input, HUD and safe square geometry
{
  assert.equal(ui.ctx.PAD, 68);
  assert.equal(ui.ctx.CW, 330);
  assert.equal(ui.ctx.IW, 99);
  assert.equal(ui.ctx.IH, 119);
  /* r395: the DEL/ENTER/NEW row is wrist.buttonRow; the removed module
   * constant BTN_W is replaced by the same arithmetic read back from the
   * rendered nodes (ids 40/41/42). */
  assert.ok(source.includes('lume.ui.wrist.buttonRow({'), 'button row from wrist.buttonRow');
  for (const id of [40, 41, 42]) {
    let w, h;
    for (const m of ui.messages) {
      if (m[0] === 'attr' && m[1] === id && m[2] === 2) w = m[3];
      if (m[0] === 'attr' && m[1] === id && m[2] === 3) h = m[3];
    }
    assert.equal(w, 104, 'three 72px thumbs fit 330px content: ' + id);
    assert.equal(h, 72, '72px thumb height: ' + id);
  }
  assert.ok(20 + 119 + 44 + 72 + 72 <= 330);
  assert.equal(lastText(38), 'TRY 1/6  STREAK 0  BEST -');
  assert.equal(lastText(39), '_ _ _ _ _');
  assert.equal(ui.ctx.state.rows.length, 0);
  assert.equal(ui.messages.find(m => m[0] === 'invalidate' && m[1] === ui.ctx.canvas).slice(2).join(','), '0,0,99,119');
  assert.ok(ui.messages.filter(m => m[0] === 'draw').length > 30, '30 empty verdict cells painted');
  assert.ok(logs.some(m => m.startsWith('WR boot words=')));
  assert.equal(vm.runInContext('typeof lume.ui.shell', ui.ctx), 'undefined');
  assert.equal(vm.runInContext('typeof lume.ui.wrist', ui.ctx), 'object');
  console.log('PASS wordring round boot: HUD, empty 5x6 grid, 44px input and 6x72px tap targets');
}

// 14. tap only: left/right wrap, center confirms, full slot rejects.
{
  left(); assert.equal(ui.ctx.state.sel, 25);
  assert.equal(lastText(34), 'Z', 'selected letter shown at 44px');
  right(); assert.equal(ui.ctx.state.sel, 0);
  middle(); assert.equal(ui.ctx.state.current, 'a');
  assert.equal(lastText(39), 'A _ _ _ _');
  for (let i = 0; i < 4; i++) middle();
  middle(); assert.equal(ui.ctx.state.current, 'aaaaa');
  assert.equal(ui.ctx.noteSig(), 'SLOT FULL - ENTER');
  ui.press(40); assert.equal(ui.ctx.state.current, 'aaaa');
  console.log('PASS wordring ring tap: bidirectional wrap, center confirm, full guard and DEL');
}

// 15. ENTER short / duplicate guards, successful row and NEW clear.
{
  reset('crane');
  ui.press(41); assert.equal(ui.ctx.noteSig(), 'NEED 5 LETTERS');
  assert.equal(ui.ctx.state.attempt, 0);
  enterWord('slate'); ui.press(41);
  assert.equal(ui.ctx.state.attempt, 1);
  assert.equal(ui.ctx.state.rows[0].word, 'slate');
  assert.equal(lastText(38), 'TRY 2/6  STREAK 0  BEST -');
  enterWord('slate'); ui.press(41);
  assert.equal(ui.ctx.noteSig(), 'ALREADY TRIED');
  assert.equal(ui.ctx.state.attempt, 1);
  ui.press(42); assert.equal(ui.ctx.state.attempt, 0);
  assert.equal(ui.ctx.state.rows.length, 0);
  assert.equal(lastText(39), '_ _ _ _ _');
  console.log('PASS wordring ENTER guards, verdict row and NEW reset');
}

// 16. win: five green cells and persisted streak/best.
{
  reset('crane');
  enterWord('crane'); ui.press(41);
  assert.equal(ui.ctx.state.status, 'win');
  assert.equal(ui.ctx.state.rows[0].marks.join(''), 'GGGGG');
  assert.equal(uiKv['wr.streak'], 1);
  assert.equal(uiKv['wr.best'], 1);
  assert.equal(lastText(39), 'WIN IN 1 TRIES');
  middle(); assert.equal(ui.ctx.state.current, '', 'locked after win');
  console.log('PASS wordring win: five green, streak and best in KV, board locked');
}

// 17. lose: six rows, reset streak, locked board.
{
  reset('crane');
  for (const w of ['slate','point','brown','fudge','mango','vivid']) {
    enterWord(w); ui.press(41);
  }
  assert.equal(ui.ctx.state.status, 'lose');
  assert.equal(ui.ctx.state.rows.length, 6);
  assert.equal(ui.ctx.state.attempt, 6);
  assert.equal(uiKv['wr.streak'], 0);
  const sel = ui.ctx.state.sel;
  right(); middle(); ui.press(40); ui.press(41);
  assert.equal(ui.ctx.state.sel, sel);
  assert.equal(ui.ctx.state.attempt, 6);
  console.log('PASS wordring lose: six guesses, streak reset and board locked');
}

// 18. deterministic ~60 s event smoke; paint stays inside the compact grid.
{
  ui.press(42);
  const before = ui.messages.length;
  let taps = 0, submits = 0, restarts = 0;
  for (let t = 0; t < 1800; t++) {
    if (t % 15 === 0) { (t % 3 === 0 ? left : t % 3 === 1 ? right : middle)(); taps++; }
    if (t % 45 === 0 && t > 0) { ui.press(41); submits++; }
    if (t % 120 === 0 && t > 0) { ui.press(40); ui.press(42); restarts++; }
  }
  const invs = ui.messages.slice(before).filter(m => m[0] === 'invalidate');
  assert.ok(invs.length > 10);
  for (const m of invs) {
    const [, , x, y, w, h] = m;
    assert.ok(x >= 0 && y >= 0 && x + w <= 99 && y + h <= 119);
  }
  assert.ok(ui.ctx.state.sel >= 0 && ui.ctx.state.sel < 26);
  assert.ok(ui.ctx.state.current.length <= 5);
  assert.ok(ui.ctx.state.attempt >= 0 && ui.ctx.state.attempt <= 6);
  console.log('PASS wordring ~60 s smoke (taps=' + taps + ', submits=' + submits +
    ', restarts=' + restarts + ', paints=' + invs.length + ')');
}
console.log('ALL tests/wordring.js PASSED');
