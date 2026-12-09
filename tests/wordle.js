/*
 * r388 host harness for examples/wordle (wrist-native letter wheel).
 *
 *   node tests/wordle.js
 *
 * Part 1 runs the logic half (split at the GAME UI marker) in a bare vm with a
 * mocked KV store: verdict semantics incl. the repeated-letter rule, glyph
 * spans, dictionary hygiene, win/loss transitions, streak persistence and the
 * wrapping wheel pure functions. Part 2 boots the REAL app against the
 * firmware prelude (no shell.js) and drives the letter wheel / four 72px
 * buttons through native presses, swipes, card taps and long-presses.
 * Part 3 covers ASCII copy, byte-identical playground source, the manifest,
 * the wheel geometry/tint wiring and the firmware/runtime zero-diff guard.
 * Every source predicate has a mutation proof. No hardware calibration:
 * deferred to board bring-up (docs/KNOWN-SIMPLIFICATIONS.md).
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const { runApp, preludeChangesSince3514c76 } = require('./lib/prelude_runner');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const BASE = '3514c76'; // r177: re-pinned to the board-id feat commit (firmware only)
const source = read('examples/wordle/app.js');
/* r394: the app imports runtime/wrist.js; both vm halves prepend the module
 * (no module resolution in vm). The logic half needs it too: geometry is
 * evaluated before the GAME UI marker where that half is split. */
const wrist = read('runtime/wrist.js');
const manifest = read('tools/playground/build.mjs');
const playgroundSrc = read('website/playground/sources/wordle.js');
const marker = '/* ------------------------------ GAME UI';
const AL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/* r165: fixed wall clock for the daily pick. Host _systemTime defaults to
 * Date.now(); pinned here so day-index assertions are deterministic. */
const FIXED_DAY_MS = Date.UTC(2026, 0, 15, 12, 0, 0);
const FIXED_DAY = Math.floor(FIXED_DAY_MS / 86400000);

function sliceBetween(s, a, b) {
  const i = s.indexOf(a);
  assert.ok(i >= 0, 'missing start marker: ' + a);
  const j = s.indexOf(b, i + a.length);
  assert.ok(j >= 0, 'missing end marker: ' + b);
  return s.slice(i, j + b.length);
}

/* ---------------------------- part 1: logic ---------------------------- */
let kvStore = {};
let mockNowMs = FIXED_DAY_MS;
const mockLume = {
  system: { time: () => mockNowMs },
  storage: { kv: {
    get: k => (k in kvStore ? kvStore[k] : null),
    set: (k, v) => { kvStore[k] = v; return 0; },
    remove: k => { delete kvStore[k]; return 0; },
  } },
  log: () => {},
};
function logic() {
  const src = wrist + '\n' + stripImport(source.split(marker)[0]);
  const ctx = vm.createContext({
    lume: mockLume, Math, JSON, console,
    parseInt, parseFloat, isNaN, isFinite,
    String, Number, Boolean, Array, Object,
  });
  vm.runInContext(src, ctx);
  return ctx;
}
const s = logic();
function plain(v) { return JSON.parse(JSON.stringify(v)); } // vm realm -> host realm

function setWord(st, word) {
  st.current = '';
  for (const ch of word) {
    assert.equal(s.wdKey(st, ch), 'added', 'key accepts ' + ch);
  }
  assert.equal(st.current, word);
}
function check(name, fn) { fn(); console.log('PASS wordle ' + name); }

// 0. r64 font discipline: no decorative Unicode in UI copy
check('UI strings ASCII-only (r64)', () => {
  const ui = source.split(marker)[1];
  const strings = ui.match(/'[^'\n]*'/g) || [];
  assert.ok(strings.length > 0);
  for (const str of strings) {
    const body = str.slice(1, -1);
    assert.ok(/^[\x20-\x7E]*$/.test(body), 'UI string ASCII-only: ' + body);
  }
});

// 1. dictionary hygiene: 200-400 unique five-letter ASCII words
check('dictionary 300 unique five-letter ASCII words, all self-green', () => {
  assert.ok(s.WORDS.length >= 200 && s.WORDS.length <= 400, 'size ' + s.WORDS.length);
  assert.equal(s.WORDS.length, 300);
  assert.equal(new Set(s.WORDS).size, s.WORDS.length, 'no duplicates');
  for (const w of s.WORDS) assert.match(w, /^[a-z]{5}$/, 'five lowercase ASCII: ' + w);
  for (const w of s.WORDS) assert.equal(s.wdJudge(w, w).join(''), 'GGGGG', 'self green: ' + w);
});

// 2. glyph spans: 26 A-Z, 5x7, decoded once at eval
check('26 five-by-seven glyphs decoded to valid spans', () => {
  assert.equal(Object.keys(s.SPANS).length, s.spanBuilds);
  assert.equal(s.spanBuilds, 26);
  assert.equal(s.ALPHABET.length, 26);
  for (let i = 0; i < 26; i++) assert.ok(s.SPANS[s.ALPHABET.charAt(i)]);
  for (const k in s.SPANS) {
    assert.equal(s.GLYPHS[k].length, 7, k + ' has 7 rows');
    for (const row of s.GLYPHS[k]) assert.equal(row.length, 5, k + ' row has 5 cols');
    assert.ok(s.SPANS[k].length >= 2, k + ' decodes to spans');
    for (const sp of s.SPANS[k]) {
      assert.equal(sp.length, 3);
      assert.ok(sp[0] >= 0 && sp[0] + sp[2] <= 5);
      assert.ok(sp[1] >= 0 && sp[1] < 7);
      assert.ok(sp[2] >= 1);
    }
  }
});

// 3. verdict basics
check('verdict green/yellow/grey, inputs immutable', () => {
  assert.equal(s.wdJudge('crane', 'crane').join(''), 'GGGGG');
  assert.equal(s.wdJudge('slate', 'crane').join(''), 'XXGXG');
  assert.equal(s.wdJudge('notes', 'stone').join(''), 'YYYYY');
  assert.equal(s.wdJudge('xxxxx', 'crane').join(''), 'XXXXX');
  const g = 'crane', a = 'stone';
  s.wdJudge(g, a);
  assert.equal(g, 'crane'); assert.equal(a, 'stone');
});

// 4. the load-bearing standard repeated-letter rule (two-pass, no over-award)
check('repeated letters: two-pass count, no over-awarding', () => {
  assert.equal(s.wdJudge('eerie', 'level').join(''), 'YGXXX',
    'two guess E vs one remaining answer E -> second E grey');
  assert.equal(s.wdJudge('level', 'eerie').join(''), 'XGXYX',
    'answer three E, guess two -> one green + one yellow only');
  assert.equal(s.wdJudge('aabbc', 'abcde').join(''), 'GXYXY',
    'repeated A/B consumed left to right');
  assert.equal(s.wdJudge('pupil', 'apple').join(''), 'YXGXY',
    'answer two P + one L, guess two P + one L -> each matched once');
  assert.equal(s.wdJudge('sassy', 'glass').join(''), 'YYXGX',
    'three S in guess, two S in answer -> one green + one yellow only');
});

// 5. fresh round loads streak records from KV
check('new game defaults + KV load + event', () => {
  kvStore = {};
  const st = s.wdNewGame('crane', null);
  assert.equal(st.answer, 'crane');
  assert.equal(st.status, 'play');
  assert.equal(st.attempt, 0);
  assert.equal(st.current, '');
  assert.equal(plain(st.rows).length, 0);
  assert.equal(st.streak, 0); assert.equal(st.best, 0);
  assert.ok(st.events.some(e => e.startsWith('new words=300')));
});

// 6. wdKey / wdBackspace guards
check('letter input: lowercase, full/space/ignore guards, backspace', () => {
  const st = s.wdNewGame('crane', null);
  assert.equal(s.wdKey(st, 'Q'), 'added');
  assert.equal(st.current, 'q', 'uppercase key stored lowercase');
  assert.equal(s.wdKey(st, ' '), 'space', 'SPACE is a no-op');
  assert.equal(s.wdKey(st, '1'), 'ignore', 'non-letter ignored');
  assert.equal(s.wdBackspace(st), 'deleted');
  assert.equal(s.wdBackspace(st), 'empty');
  setWord(st, 'abcde');
  assert.equal(s.wdKey(st, 'f'), 'full', 'fifth slot caps input');
  assert.equal(st.current.length, 5);
});

// 7. submit guards spend no attempt
check('submit guards: short / non-dictionary / duplicate', () => {
  const st = s.wdNewGame('crane', null);
  assert.equal(s.wdSubmit(st), 'short');
  assert.equal(st.attempt, 0);
  setWord(st, 'zzzzz');
  assert.equal(s.wdSubmit(st), 'invalid', 'non-dictionary guess rejected');
  assert.equal(st.attempt, 0);
  setWord(st, 'slate');
  assert.equal(s.wdSubmit(st), 'submitted');
  assert.equal(st.attempt, 1);
  assert.equal(st.current, '');
  setWord(st, 'slate');
  assert.equal(s.wdSubmit(st), 'duplicate');
  assert.equal(st.attempt, 1, 'duplicate spends no attempt');
});

// 8. win path persists both streak records
check('win: verdict all green, streak + best persisted', () => {
  kvStore = {};
  const st = s.wdNewGame('crane', null);
  setWord(st, 'slate'); s.wdSubmit(st);
  setWord(st, 'crane');
  assert.equal(s.wdSubmit(st), 'submitted');
  assert.equal(st.status, 'win');
  assert.equal(st.attempt, 2);
  assert.deepEqual(plain(st.rows[1].marks), ['G','G','G','G','G']);
  assert.ok(st.events.some(e => e.startsWith('WIN attempt=2')));
  assert.equal(st.streak, 1); assert.equal(st.best, 1);
  assert.equal(kvStore['wordle.cur'], 1);
  assert.equal(kvStore['hisc.wordle'], 1);
});

// 9. loss path locks the board and resets the current streak
check('loss: 6 tries, streak reset, board fully locked', () => {
  kvStore = { 'hisc.wordle': 4, 'wordle.cur': 4 };
  const st = s.wdNewGame('crane', null);
  assert.equal(st.streak, 4); assert.equal(st.best, 4);
  for (const w of ['slate','point','brown','fudge','mango','vivid']) {
    setWord(st, w);
    assert.equal(s.wdSubmit(st), 'submitted');
  }
  assert.equal(st.status, 'lose');
  assert.equal(st.attempt, 6);
  assert.equal(kvStore['wordle.cur'], 0, 'current streak reset');
  assert.equal(kvStore['hisc.wordle'], 4, 'longest streak unchanged');
  assert.ok(st.events.some(e => e.startsWith('LOSE answer=crane')));
  assert.equal(s.wdSubmit(st), 'done');
  assert.equal(s.wdKey(st, 'a'), 'done');
  assert.equal(s.wdBackspace(st), 'done');
  assert.equal(st.attempt, 6);
});

// 10. streak transitions: win -> win -> loss -> win, best never drops
check('streak transitions: best is the longest run', () => {
  kvStore = {};
  let st = s.wdNewGame('crane', null);
  setWord(st, 'crane'); s.wdSubmit(st);           // win, cur 1 best 1
  assert.equal(st.streak, 1);
  st = s.wdNewGame('slate', null);
  assert.equal(st.streak, 1, 'current streak carried into next round');
  setWord(st, 'slate'); s.wdSubmit(st);           // win, cur 2 best 2
  assert.equal(st.streak, 2); assert.equal(kvStore['hisc.wordle'], 2);
  st = s.wdNewGame('point', null);
  for (const w of ['slate','brown','fudge','mango','vivid','crane']) {
    setWord(st, w); s.wdSubmit(st);
  }
  assert.equal(st.status, 'lose');
  assert.equal(st.streak, 0);
  assert.equal(kvStore['hisc.wordle'], 2, 'loss keeps longest streak');
  st = s.wdNewGame('crane', null);
  assert.equal(st.streak, 0);
  setWord(st, 'crane'); s.wdSubmit(st);
  assert.equal(st.streak, 1);
  assert.equal(kvStore['hisc.wordle'], 2, 'new shorter run does not lower best');
});

// 11. letter-state bar uses highest verdict seen, G > Y > X
check('letter marks: highest feedback priority G > Y > X', () => {
  kvStore = {};
  const st = s.wdNewGame('crane', null);
  setWord(st, 'slate'); s.wdSubmit(st);   // s=X l=X a=G? no: crane vs slate -> X X G X G
  assert.deepEqual(plain(st.rows[0].marks), ['X','X','G','X','G']);
  setWord(st, 'candy'); s.wdSubmit(st);   // c=G a=G? crane/candy -> G G X X X; a already G keeps G
  let m = s.wdLetterMarks(st);
  assert.equal(m.c, 'G', 'green beats earlier yellow/absent');
  assert.equal(m.a, 'G');
  assert.equal(m.s, 'X', 'absent letters included');
  assert.equal(m.z, undefined, 'untouched letters absent from the map');
  const st2 = s.wdNewGame('crane', null);
  setWord(st2, 'notes'); s.wdSubmit(st2); // n=Y o=X t=X e=Y s=X
  const m2 = s.wdLetterMarks(st2);
  assert.equal(m2.n, 'Y'); assert.equal(m2.e, 'Y');
  setWord(st2, 'eerie'); s.wdSubmit(st2); // e=G at slot 0 -> G beats Y
  assert.equal(s.wdLetterMarks(st2).e, 'G', 'green overrides a previous yellow');
});

// 12. KV key cap + throwing storage never crashes a record path
check('KV keys <= 15 chars, storage failures non-fatal', () => {
  assert.ok(s.KV_BEST.length <= 15, 'KV_BEST ' + s.KV_BEST);
  assert.ok(s.KV_CUR.length <= 15, 'KV_CUR ' + s.KV_CUR);
  assert.ok(s.KV_DAY.length <= 15, 'KV_DAY ' + s.KV_DAY);
  assert.equal(s.KV_BEST, 'hisc.wordle');
  assert.equal(s.KV_DAY, 'wr.day');
  const g0 = mockLume.storage.kv.get, s0 = mockLume.storage.kv.set;
  mockLume.storage.kv.get = () => { throw new Error('nvs unavailable'); };
  mockLume.storage.kv.set = () => { throw new Error('nvs full'); };
  assert.equal(s.wdBest(), 0);
  assert.equal(s.wdCur(), 0);
  assert.equal(s.wdSaveBest(7), 7);
  assert.equal(s.wdSaveCur(3), 3);
  mockLume.storage.kv.get = g0;
  mockLume.storage.kv.set = s0;
});

// 13. r388: compact grid budget (square fallback; round asserted live below).
// The QWERTY keyboard is gone, so the old "canvas clears keyboard at y=240"
// assertion is replaced by "grid fits the native screen" with the new canvas.
check('canvas budget 22908/230400 px, grid in bounds', () => {
  assert.equal(s.IW * s.CANVAS_H, 138 * 166);
  assert.ok(s.IW * s.CANVAS_H <= 230400);
  const gridRight = s.GX + 5 * (s.CELL + s.GAP) - s.GAP;
  const gridBottom = s.GY + 6 * (s.CELL + s.GAP) - s.GAP;
  assert.ok(gridRight <= s.IW, 'grid right inside canvas');
  assert.ok(gridBottom <= s.CANVAS_H, 'grid bottom inside canvas');
  assert.ok(s.CANVAS_Y + s.CANVAS_H <= 480, 'grid clears the 480 px screen');
});

// 14. r165: day ordinal + deterministic pick from the wall clock
check('r165 wdDayIndex + deterministic daily pick (no random path)', () => {
  mockNowMs = FIXED_DAY_MS;
  assert.equal(s.wdDayIndex(), FIXED_DAY);
  assert.equal(s.MS_PER_DAY, 86400000);
  assert.equal(s.wdPick(), s.WORDS[FIXED_DAY % s.WORDS.length]);
  assert.equal(s.wdPick(FIXED_DAY), s.wdPick(), 'same day picks the same word');
  const a = s.wdNewGame();
  const b = s.wdNewGame();
  assert.equal(b.answer, a.answer, 'same day reopen -> same word');
  assert.equal(a.answer, s.WORDS[FIXED_DAY % s.WORDS.length]);
  assert.equal(a.day, FIXED_DAY, 'state carries the ordinal for the HUD');
  mockNowMs = FIXED_DAY_MS + 86400000;
  const c = s.wdNewGame();
  assert.equal(c.day, FIXED_DAY + 1);
  assert.notEqual(c.answer, a.answer, 'next day -> different word');
  assert.equal(c.answer, s.WORDS[(FIXED_DAY + 1) % s.WORDS.length]);
  mockNowMs = 1000; // cold boot before SNTP: honest 1970-era value
  assert.equal(s.wdDayIndex(), 0);
  assert.equal(s.wdPick(), s.WORDS[0], 'clock-not-set maps to first word, honestly');
  mockNowMs = FIXED_DAY_MS;
});

// 15. r165: streak counts consecutive days won, enforced by the wr.day key
check('r165 streak gap: 2+ days since last win breaks the run', () => {
  mockNowMs = FIXED_DAY_MS;
  kvStore = { 'wordle.cur': 4, 'hisc.wordle': 5, 'wr.day': FIXED_DAY - 1 };
  assert.equal(s.wdNewGame().streak, 4, 'next day carries the streak');
  kvStore = { 'wordle.cur': 4, 'hisc.wordle': 5, 'wr.day': FIXED_DAY };
  assert.equal(s.wdNewGame().streak, 4, 'same day carries the streak');
  kvStore = { 'wordle.cur': 4, 'hisc.wordle': 5, 'wr.day': FIXED_DAY - 2 };
  const st = s.wdNewGame();
  assert.equal(st.streak, 0, 'a missed day resets the current streak');
  assert.equal(st.best, 5, 'best survives the reset');
  assert.equal(kvStore['wordle.cur'], 0);
  assert.equal(kvStore['hisc.wordle'], 5);
  kvStore = {};
  mockNowMs = FIXED_DAY_MS;
});

// 16. r388: wheel wraps A<->Z in both directions (pure logic)
check('wheel wraps A<->Z in both directions', () => {
  assert.equal(s.wdWheelLetter(0), 'A');
  assert.equal(s.wdWheelLetter(25), 'Z');
  assert.equal(s.wdWheelStep(0, -1), 25);
  assert.equal(s.wdWheelLetter(s.wdWheelStep(0, -1)), 'Z');
  assert.equal(s.wdWheelLetter(s.wdWheelStep(25, 1)), 'A');
  assert.equal(s.wdWheelLetter(s.wdWheelStep(3, 26)), 'D');
});

/* ------------------------ part 2: live prelude ------------------------- */
let ui = null;
const uiKv = {};
const logs = [];
function stripImport(x) {
  return x.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
}
function lastAttr(st, id, attr) {
  const hits = st.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === attr);
  return hits.length ? hits[hits.length - 1][3] : undefined;
}
function probe(clockMs, appSrc, opts) {
  uiKv.cur = undefined; delete uiKv.cur;
  Object.keys(uiKv).forEach(k => delete uiKv[k]);
  logs.length = 0;
  /* r165: pin the wall clock before the app evaluates. No shared runner
   * change: tests/sntp.js locks the literal Date.now() stub. */
  const clock = clockMs === undefined ? FIXED_DAY_MS : clockMs;
  const clockInit = 'lume._systemTime = function () { return ' + clock + '; };\n';
  const st = runApp(wrist + '\n' + clockInit + stripImport(appSrc === undefined ? source : appSrc), {
    filename: 'examples/wordle/app.js',
    screen: (opts && opts.screen) || { w: 480, h: 480 },
    kv: {
      get: k => (k in uiKv ? uiKv[k] : null),
      set: (k, v) => { uiKv[k] = v; return 0; },
      remove: k => { delete uiKv[k]; return 0; },
    },
    onLog: m => logs.push(m),
  });
  /* Preserve the shared harness primitives (gesture/tap/drag) used by the
   * other wrist-reference harnesses. */
  st.tap = (id, x = 400, y = 160, t = 40) => {
    st.gesture(id, 0, x, y, 0);
    st.gesture(id, 2, x, y, t);
  };
  st.drag = (id, pts, step = 30) => {
    pts.forEach((pt, i) => st.gesture(id, i ? 1 : 0, pt[0], pt[1], i * step));
    const last = pts[pts.length - 1];
    st.gesture(id, 2, last[0], last[1], pts.length * step);
  };
  st.longpress = (id, x = 200, y = 200) => {
    st.gesture(id, 0, x, y, 0);
    st.gesture(id, 1, x, y, 450);
    st.gesture(id, 2, x, y, 460);
  };
  return st;
}
const BTN_TITLES = ['PREV', 'ADD', 'BKSP', 'ENTER'];
function buttons(p) {
  const out = {};
  for (const m of p.messages) {
    if (m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string' &&
        BTN_TITLES.indexOf(m[3]) >= 0) out[m[3]] = m[1];
  }
  return out;
}
function widthOf(p, id) {
  let w;
  for (const m of p.messages) {
    if (m[0] === 'attr' && m[1] === id && m[2] === 2) w = m[3];
  }
  return w;
}
function heightOf(p, id) {
  let h;
  for (const m of p.messages) {
    if (m[0] === 'attr' && m[1] === id && m[2] === 3) h = m[3];
  }
  return h;
}
function press(p, title) {
  const b = buttons(p);
  assert.ok(typeof b[title] === 'number', 'missing button: ' + title);
  p.press(b[title]);
}
function swipe(p, from, to) {
  const id = p.ctx.wordleWheel.root;
  p.gesture(id, 0, from, 200, 0);
  p.gesture(id, 1, to, 200, 20);
  p.gesture(id, 2, to, 200, 40);
}
function note(p) { return vm.runInContext('wordleWheel.noteSig()', p.ctx); }
function wheelLetter(p) { return p.ctx.wordleWheel.wheelLetter(); }
function current(p) { return vm.runInContext('wdGetGame().current', p.ctx); }
function typeWord(p, word) {
  vm.runInContext('wdGetGame().current = ""', p.ctx);
  for (const ch of word) {
    vm.runInContext('wordleWheel.wheel.set(' + AL.indexOf(ch.toUpperCase()) + ')', p.ctx);
    press(p, 'ADD');
  }
  assert.equal(current(p), word);
}

// 17. real prelude boot: grid canvas, wheel card, four 72px buttons, no shell
check('prelude boot: grid + letter card + 4x72px buttons (no shell)', () => {
  ui = probe(undefined, undefined, { screen: { w: 466, h: 466 } });
  const w = ui.ctx.wordleWheel;
  assert.equal(typeof w.wheelLetter, 'function');
  assert.equal(wheelLetter(ui), 'A', 'wheel starts at A');
  assert.equal(ui.ctx.PAD, 68, 'round safe padding');
  assert.equal(ui.ctx.CW, 330, 'round content width');
  assert.equal(ui.ctx.IW, 88, 'round grid width');
  assert.equal(ui.ctx.CANVAS_H, 106, 'round grid height');
  assert.ok(68 + 48 + 106 + 96 + 72 <= 398, 'wheel layout inside round safe square');
  const bs = buttons(ui);
  assert.deepEqual(Object.keys(bs), BTN_TITLES);
  assert.equal(Object.keys(bs).length, 4);
  /* r395: the row is wrist.buttonRow; the removed module constant is replaced
   * by the same arithmetic read back from the rendered nodes. */
  for (const t of BTN_TITLES) {
    assert.equal(widthOf(ui, bs[t]), 76, 'four 72px thumbs fit 330px content: ' + t);
    assert.equal(heightOf(ui, bs[t]), 72, '72px thumb height: ' + t);
  }
  assert.ok(logs.some(m => m.indexOf('WD boot words=300') === 0), 'boot log: ' + logs[0]);
  const invs = ui.messages.filter(m => m[0] === 'invalidate');
  assert.ok(invs.length >= 1, 'first paint');
  assert.equal(invs[0][1], ui.ctx.wordleWheel.canvas, 'invalidate targets the grid canvas');
  assert.deepEqual(invs[0].slice(2), [0, 0, 88, 106],
    'first paint covers the round grid canvas');
  const before = ui.messages.length;
  vm.runInContext('__lume_tick()', ui.ctx);
  assert.equal(ui.messages.slice(before).filter(m => m[0] === 'invalidate').length,
    0, 'idle tick skips paint');
  assert.equal(vm.runInContext('typeof lume.ui.shell', ui.ctx), 'undefined', 'zero shell import');
  assert.equal(vm.runInContext('typeof lume.ui.wrist', ui.ctx), 'object', 'wrist module present');
});

// 18. ADD fills one slot per press; fifth fill caps with SLOT FULL
check('ADD fills slots, sixth press reports SLOT FULL', () => {
  const p = probe();
  for (let i = 0; i < 5; i++) {
    press(p, 'ADD');
    assert.equal(current(p).length, i + 1);
    assert.equal(note(p), 'SLOT ' + Math.min(i + 2, 5) + '/5 = A');
  }
  press(p, 'ADD');
  assert.equal(current(p), 'aaaaa', 'slot capped at 5');
  assert.equal(note(p), 'SLOT FULL - TAP ENTER', 'full is explicit, not silent');
});

// 19. BKSP via the dedicated 4th button AND via long-press ADD (both variants)
check('BKSP deletes: dedicated button + long-press ADD', () => {
  const p = probe();
  press(p, 'ADD'); press(p, 'ADD'); press(p, 'ADD');
  assert.equal(current(p), 'aaa');
  press(p, 'BKSP');
  assert.equal(current(p), 'aa', 'dedicated BKSP button removes one');
  assert.equal(note(p), 'SLOT 3/5');
  const b = buttons(p);
  p.longpress(b.ADD);
  assert.equal(current(p), 'a', 'long-press ADD also removes one');
  assert.equal(note(p), 'SLOT 2/5');
  p.longpress(b.ADD);
  p.longpress(b.ADD);
  assert.equal(current(p), '', 'long-press at empty is harmless');
  assert.equal(note(p), 'SLOT EMPTY');
});

// 20. wheel PREV/NEXT wrap via button, swipe and card taps
check('wheel wraps via PREV, swipe and card tap', () => {
  const p = probe();
  assert.equal(wheelLetter(p), 'A');
  press(p, 'PREV');
  assert.equal(wheelLetter(p), 'Z', 'PREV wraps A -> Z');
  press(p, 'PREV');
  assert.equal(wheelLetter(p), 'Y');
  swipe(p, 200, 140);
  assert.equal(wheelLetter(p), 'Z', 'swipe left -> next');
  swipe(p, 140, 200);
  assert.equal(wheelLetter(p), 'Y', 'swipe right -> prev');
  p.tap(p.ctx.wordleWheel.card, 300, 200);
  assert.equal(wheelLetter(p), 'Z', 'tap right half -> next');
  p.tap(p.ctx.wordleWheel.card, 100, 200);
  assert.equal(wheelLetter(p), 'Y', 'tap left half -> prev');
  vm.runInContext('wordleWheel.wheel.set(25)', p.ctx);
  swipe(p, 200, 140);
  assert.equal(wheelLetter(p), 'A', 'swipe next wraps Z -> A');
});

// 21. submitted guess paints green/yellow/grey cells on the grid
check('feedback colors reach the grid draw stream', () => {
  const p = probe();
  const answer = vm.runInContext('wdGetGame().answer', p.ctx);
  const guess = answer === 'slate' ? 'crane' : 'slate';
  const before = p.messages.length;
  typeWord(p, guess);
  press(p, 'ENTER');
  const draws = p.messages.slice(before).filter(m => m[0] === 'draw');
  const inks = new Set(draws.map(m => m[7]));
  const rgb = h => parseInt(h.slice(1), 16); // host mirror of __canvasColor
  assert.ok(inks.has(rgb('#166B3E')) || inks.has(rgb('#8A6A12')),
    'a green or yellow cell fill was drawn');
  assert.ok(inks.has(rgb('#30343E')), 'a grey cell fill was drawn');
  assert.ok(inks.has(rgb('#4FE08A')) || inks.has(rgb('#F2CE45')),
    'grid verdict edges were drawn');
});

// 22. win / loss status lines (r149 note wording preserved verbatim)
check('win and loss show SOLVED / GAME OVER status lines', () => {
  const p = probe();
  const answer = vm.runInContext('wdGetGame().answer', p.ctx);
  typeWord(p, answer);
  press(p, 'ENTER');
  assert.equal(vm.runInContext('wdGetGame().status', p.ctx), 'win');
  assert.equal(note(p), 'SOLVED - TAP NEW');

  const q = probe();
  const words = ['slate','point','brown','fudge','mango','vivid','crane','notes']
    .filter(w => w !== vm.runInContext('wdGetGame().answer', q.ctx)).slice(0, 6);
  assert.equal(words.length, 6);
  for (const w of words) { typeWord(q, w); press(q, 'ENTER'); }
  assert.equal(vm.runInContext('wdGetGame().status', q.ctx), 'lose');
  assert.equal(note(q), 'GAME OVER - TAP NEW');
});

// 23. NEW via long-press ENTER and via the wdNewRound handle
check('NEW resets grid, slot and wheel', () => {
  const p = probe();
  const answer = vm.runInContext('wdGetGame().answer', p.ctx);
  typeWord(p, answer);
  press(p, 'ENTER');
  assert.equal(vm.runInContext('wdGetGame().status', p.ctx), 'win');
  const b = buttons(p);
  p.longpress(b.ENTER);
  const fresh = vm.runInContext('wdGetGame()', p.ctx);
  assert.equal(fresh.status, 'play');
  assert.equal(fresh.attempt, 0);
  assert.equal(fresh.current, '');
  assert.equal(fresh.rows.length, 0);
  assert.equal(wheelLetter(p), 'A', 'wheel resets to A');
  assert.equal(note(p), 'SLOT 1/5');
  press(p, 'ADD');
  vm.runInContext('wdNewRound()', p.ctx);
  assert.equal(current(p), '', 'wdNewRound handle still clears the slot');
});

// 24. keyStates tint the letter card: hit/present/miss, G > Y > X
check('letter card shows highest verdict: G > Y > X', () => {
  const p = probe();
  const w = p.ctx.wordleWheel;
  vm.runInContext('wdGetGame().answer = "crane"', p.ctx);
  typeWord(p, 'notes'); press(p, 'ENTER');    // e = Y
  vm.runInContext('wordleWheel.wheel.set(4)', p.ctx); // E
  assert.equal(w.verdict(), 'present');
  assert.equal(w.cardBg(), '#8A6A12');
  assert.equal(lastAttr(p, w.card, 1), 0x8A6A12, 'yellow tint reaches ATTR_BG_COLOR');
  typeWord(p, 'eerie'); press(p, 'ENTER');    // e = G, overrides earlier Y
  assert.equal(w.verdict(), 'hit', 'green outranks yellow');
  assert.equal(w.cardBg(), '#166B3E');
  assert.equal(lastAttr(p, w.card, 1), 0x166B3E);
  vm.runInContext('wordleWheel.wheel.set(25)', p.ctx); // Z, never guessed
  assert.equal(w.verdict(), '', 'unseen letter stays untinted');
  assert.equal(w.cardBg(), 'surfaceAlt');
});

// 25. ~60 s smoke: wheel/button traffic, bounded state, canvas-local paints
check('~60 s smoke: bounded state, draws and invalidates in canvas', () => {
  const p = probe();
  const before = p.messages.length;
  let adds = 0, bks = 0, wheels = 0, submits = 0, restarts = 0;
  let seed = 0x38800001;
  const nextRandom = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let t = 0; t < 1800; t++) {
    if (t % 15 === 0) {
      const r = nextRandom();
      if (r < 0.15) { press(p, 'BKSP'); bks++; }
      else if (r < 0.25) { press(p, 'PREV'); wheels++; }
      else { press(p, 'ADD'); adds++; }
    }
    if (t % 45 === 0 && t > 0) { press(p, 'ENTER'); submits++; }
    if (t % 120 === 0 && t > 0) { p.longpress(buttons(p).ENTER); restarts++; }
  }
  const fresh = p.messages.slice(before);
  const draws = fresh.filter(m => m[0] === 'draw');
  const invs = fresh.filter(m => m[0] === 'invalidate');
  assert.ok(draws.length > 1000, 'draw traffic ' + draws.length);
  const cid = p.ctx.wordleWheel.canvas;
  for (const m of invs) {
    assert.equal(m[1], cid);
    assert.ok(m[2] + m[4] <= 138 && m[3] + m[5] <= 166, 'invalidate inside canvas');
    assert.ok(m[4] * m[5] <= 138 * 166, 'invalidate within budget');
  }
  const st = vm.runInContext('wdGetGame()', p.ctx);
  assert.ok(st.current.length <= 5, 'slot bounded');
  assert.ok(st.attempt >= 0 && st.attempt <= 6, 'attempt bounded');
  assert.ok(st.rows.length <= 6, 'rows bounded');
  assert.ok(st.streak >= 0 && st.best >= 0, 'records bounded');
  console.log('PASS wordle ~60 s smoke (adds=' + adds + ', bksp=' + bks +
    ', wheels=' + wheels + ', submits=' + submits + ', restarts=' + restarts +
    ', draws=' + draws.length + ', paints=' + invs.length + ')');
});

// 26. r165 live: fixed clock -> same word twice; +1 day -> new word; DAY #N
check('r165 live: same clock same word, +1 day new word, DAY #N in HUD', () => {
  const p = probe(FIXED_DAY_MS);
  const w1 = vm.runInContext('wdGetGame().answer', p.ctx);
  assert.equal(w1, vm.runInContext('wdPick(' + FIXED_DAY + ')', p.ctx), 'boot word is day-indexed');
  p.longpress(buttons(p).ENTER);
  const w2 = vm.runInContext('wdGetGame().answer', p.ctx);
  assert.equal(w2, w1, 'same-day NEW -> same word');

  const hud = p.messages.filter(m => m[0] === 'attr' && m[2] === 0)
    .map(m => m[3]).filter(v => typeof v === 'string' && v.indexOf('DAY #') === 0);
  assert.ok(hud.length > 0, 'HUD carries DAY #N');
  assert.ok(hud.some(v => v.indexOf('DAY #' + FIXED_DAY) === 0), 'DAY # matches injected clock');

  vm.runInContext('lume._systemTime = function () { return ' + (FIXED_DAY_MS + 86400000) + '; };', p.ctx);
  p.longpress(buttons(p).ENTER);
  const w3 = vm.runInContext('wdGetGame().answer', p.ctx);
  assert.notEqual(w3, w2, 'one day later -> different word');
  assert.equal(w3, vm.runInContext('wdPick(' + (FIXED_DAY + 1) + ')', p.ctx));
  assert.ok(p.messages.filter(m => m[0] === 'attr' && m[2] === 0)
    .some(m => typeof m[3] === 'string' && m[3].indexOf('DAY #' + (FIXED_DAY + 1)) === 0),
    'HUD DAY # advances with the clock');
});

/* ------------------- part 3: static guards + mutations ----------------- */
const { ALLOWED: R166_ALLOWED, gitChanged } = require('./lib/r166_guard');
const fwChanged = gitChanged(BASE, ['firmware/', 'runtime/', 'tools/lume/']);
const preludeChanged = preludeChangesSince3514c76();

function literals(x) {
  return [...x.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)]
    .map(m => (m[1] !== undefined ? m[1] : m[2]));
}
const lits = literals(source);

const listBlock = (manifest.match(/const apps = \[([\s\S]*?)\];/) || [])[1];
assert.ok(listBlock, 'playground app list not found');
const apps = listBlock.split(',')
  .map(x => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
const labelString = Object.keys(buttons(probe())).join('');
const wiring = sliceBetween(source, 'function stepWheel(d) {', '\nfunction newRound() {');

const checks = [
  ['zero shell import / lume.ui.shell usage', [source, x =>
    !x.includes('runtime/shell.js') && !x.includes('lume.ui.shell')]],

  ['wheel actions forward to wdKey / wdBackspace / wdSubmit', [wiring, x =>
    x.includes('wdKey(state, ch)') && x.includes('wdBackspace(state)') &&
    x.includes('wdSubmit(state)')]],

  ['wheel wraps A<->Z with modulo 26', [source, x =>
    x.includes('function wdWheelStep(i, d) { return ((i + d) % 26 + 26) % 26; }')]],

  ['four 72px thumb buttons, width floor((CW-24)/4)', [source, x =>
    x.includes('lume.ui.wrist.buttonRow({') &&
    x.includes('cap: 4') &&
    ['PREV', 'ADD', 'BKSP', 'ENTER'].every(t => x.includes("title: '" + t + "'"))]],

  ['keyStates consume wdLetterMarks (G > Y > X via hit/present/miss)', [source, x =>
    x.includes('var marks = wdLetterMarks(state)') &&
    x.includes("marks[ch] === 'G' ? 'hit'") &&
    x.includes("'Y' ? 'present'") &&
    x.includes("'miss'")]],

  ['letter card tints from keyStates (hit/present/miss -> G/Y/X)', [source, x =>
    x.includes("v === 'hit' ? COL.GREEN :") &&
    x.includes("v === 'present' ? COL.YELLOW :") &&
    x.includes("v === 'miss' ? COL.GRAY :")]],

  ['native buttons are PREV / ADD / BKSP / ENTER', [labelString, x =>
    x === BTN_TITLES.join('')]],

  ['all UI string literals ASCII-only (r64)', [lits,
    arr => arr.length > 0 && arr.every(v => /^[\x00-\x7F]*$/.test(v))]],

  ['playground sources/wordle.js byte-identical to example', [playgroundSrc, x =>
    x === source]],

  ['wordle is in the playground manifest', [apps,
    list => list.length > 0 && list.includes('wordle')]],

  ['firmware/ runtime/ tools/lume/ identical to 3514c76', [fwChanged, c => c.every(f => R166_ALLOWED.includes(f))]],

  ['prelude lume_scripts.c unchanged since 3514c76', [preludeChanged, c => c.length === 0]],

  ['r165 wdDayIndex derives the ordinal from lume.system.time()', [source, x =>
    x.includes('function wdDayIndex()') &&
    x.includes('var t = lume.system.time();') &&
    x.includes('Math.floor(t / MS_PER_DAY)') &&
    x.includes('var MS_PER_DAY = 86400000;')]],

  ['r165 wdPick is deterministic day % WORDS.length, no random path', [source, x =>
    x.includes('var i = d % WORDS.length') &&
    !x.includes('Math.random') &&
    !/\brnd\b/.test(x)]],

  ['r165 KV_DAY key fits the 15-char NVS cap', [source, x =>
    x.includes("KV_DAY = 'wr.day'")]],

  ['r165 HUD renders DAY #N', [source, x =>
    x.includes("hudSig.set('DAY #' + state.day")]],
];

for (const [name, [src, test]] of checks) {
  assert.ok(test(src), 'FAIL wordle: ' + name);
  console.log('PASS wordle static: ' + name);
}

function must(name, mutation, checkName, sourceForCheck) {
  const mutated = mutation(sourceForCheck);
  assert.notEqual(mutated, sourceForCheck, 'mutation did not change source: ' + name);
  const found = checks.find(([n]) => n === checkName);
  assert.ok(found, 'unknown check: ' + checkName);
  assert.equal(found[1][1](mutated), false,
    'assertion is decorative; mutation did not FAIL: ' + name);
  console.log('PASS wordle mutation: ' + name + ' -> FAIL as expected');
}

const SHELL = 'zero shell import / lume.ui.shell usage';
const WIRE = 'wheel actions forward to wdKey / wdBackspace / wdSubmit';
const WRAP = 'wheel wraps A<->Z with modulo 26';
const GEOM = 'four 72px thumb buttons, width floor((CW-24)/4)';
const TINT = 'keyStates consume wdLetterMarks (G > Y > X via hit/present/miss)';
const CARD = 'letter card tints from keyStates (hit/present/miss -> G/Y/X)';
const LABELS = 'native buttons are PREV / ADD / BKSP / ENTER';
const ASCII = 'all UI string literals ASCII-only (r64)';
const SRC = 'playground sources/wordle.js byte-identical to example';
const MANIFEST = 'wordle is in the playground manifest';
const GUARD = 'firmware/ runtime/ tools/lume/ identical to 3514c76';
const PRELUDE = 'prelude lume_scripts.c unchanged since 3514c76';
const DAY_INDEX = 'r165 wdDayIndex derives the ordinal from lume.system.time()';
const DAILY_PICK = 'r165 wdPick is deterministic day % WORDS.length, no random path';
const DAY_KV = 'r165 KV_DAY key fits the 15-char NVS cap';
const HUD_DAY = 'r165 HUD renders DAY #N';

must('reintroduce a shell import',
  x => x + "\nimport '../../runtime/shell.js';", SHELL, source);
must('wheel ADD stops forwarding to game logic',
  x => x.replace('wdKey(state, ch)', 'null'), WIRE, wiring);
must('wheel no longer wraps',
  x => x.replace('((i + d) % 26 + 26) % 26', 'i + d'), WRAP, source);
must('crowd the thumb zone with 3 buttons',
  x => x.replace('cap: 4', 'cap: 3'), GEOM, source);
must('keyStates drop feedback marks',
  x => x.replace('var marks = wdLetterMarks(state)', 'var marks = {}'), TINT, source);
must('card loses its verdict tint',
  x => x.replace("v === 'hit' ? COL.GREEN :", "v === 'hit' ? COL.EMPTY :"), CARD, source);
must('a button label drifts from the action set',
  x => x.slice(0, -1) + 'X', LABELS, labelString);
must('a non-ASCII UI literal slips in',
  arr => arr.concat('中'), ASCII, lits);
must('playground generated source drifts from the example',
  x => x + '\n// drift', SRC, playgroundSrc);
must('playground manifest drops wordle',
  list => list.filter(x => x !== 'wordle'), MANIFEST, apps);
must('a firmware/runtime/CLI file changes after the feat commit',
  () => ['firmware/components/lume-engine/lume_math.c'], GUARD, fwChanged);
must('the prelude changes vs 3514c76',
  () => ['firmware/components/lume-engine/lume_scripts.c'], PRELUDE, preludeChanged);
must('wdPick falls back to random pick',
  x => x.replace('var i = d % WORDS.length;', 'var i = Math.floor(Math.random() * WORDS.length);'),
  DAILY_PICK, source);
must('wdDayIndex ignores the wall clock',
  x => x.replace('var t = lume.system.time();', 'var t = 1000;'), DAY_INDEX, source);
must('KV_DAY grows past the NVS cap',
  x => x.replace("KV_DAY = 'wr.day'", "KV_DAY = 'wordle.last.day.index'"), DAY_KV, source);
must('HUD drops the DAY #N label',
  x => x.replace("hudSig.set('DAY #' + state.day", "hudSig.set('TRY' + state.day"), HUD_DAY, source);

console.log('ALL WORDLE HARNESS CASES PASSED');
