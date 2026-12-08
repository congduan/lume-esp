/* r388 - Wordle: 5 letters x 6 tries, wrist-native letter wheel, pure app JS.
 *
 * REDESIGN of the r149/r153 app: the 29-key shell QWERTY (44px keys, four
 * tapered rows) is gone. Empirically 26 keys at >=72px cannot fit the 466
 * round safe square (330px): floor(330/72)=4 columns -> 7 rows -> 504px.
 * Instead one letter at a time is shown as a 44px glyph on a big card; the
 * wheel wraps A<->Z and is driven by swipe, card taps or the PREV button,
 * with ADD / BKSP / ENTER as 72px thumb-zone actions. No shell import.
 *
 * Core game semantics are preserved verbatim from r149: the 300-word
 * dictionary, wdDayIndex()/wdPick() daily pick, the two-pass verdict with the
 * standard repeated-letter rule (G > Y > X), streak/NVS records
 * (hisc.wordle / wordle.cur / wr.day) and the host handles.
 *
 * All UI copy is ASCII (r64). Font tiers [20, 28, 44]; every literal padding
 * is 0 or on the 8px grid; __lumeScreen adapts 466 round / 480 square.
 * Touch feel and legibility stay deferred to board bring-up.
 */

var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (__SW === 466 && __SH === 466);
var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
var CW = __SW - PAD * 2;
/* ------------------- logic (host harness splits at GAME UI marker) ----- */

var CELL = __ROUND ? 16 : 26, GAP = 2;
var IW = 5 * CELL + 4 * GAP, CANVAS_H = 6 * CELL + 5 * GAP;
var CANVAS_Y = 0, GX = 0, GY = 0;
var WORD_LEN = 5, ROWS = 6;
var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
var KV_BEST = 'hisc.wordle', KV_CUR = 'wordle.cur', KV_DAY = 'wr.day'; /* 11 / 10 / 7 chars */
var MS_PER_DAY = 86400000;

var COL = {
  BG:'#0D1420', EMPTY:'#16202E', EMPTY_B:'#5C7794',
  PEND:'#1F2C3D', PEND_B:'#9EB3C6',
  GREEN:'#166B3E', GREEN_B:'#4FE08A',
  YELLOW:'#8A6A12', YELLOW_B:'#F2CE45',
  GRAY:'#30343E', GRAY_B:'#6E7585',
  INK:'#F2F7FB'
};

/* 5x7 hand-drawn glyphs, '#' = ink. Precomputed to run-length spans once. */
var GLYPHS = {
  A:['.###.','#...#','#...#','#####','#...#','#...#','#...#'],
  B:['####.','#...#','#...#','####.','#...#','#...#','####.'],
  C:['.###.','#...#','#....','#....','#....','#...#','.###.'],
  D:['####.','#...#','#...#','#...#','#...#','#...#','####.'],
  E:['#####','#....','#....','####.','#....','#....','#####'],
  F:['#####','#....','#....','####.','#....','#....','#....'],
  G:['.###.','#...#','#....','#.###','#...#','#...#','.###.'],
  H:['#...#','#...#','#...#','#####','#...#','#...#','#...#'],
  I:['#####','..#..','..#..','..#..','..#..','..#..','#####'],
  J:['..###','...#.','...#.','...#.','...#.','#..#.','.##..'],
  K:['#...#','#..#.','#.#..','##...','#.#..','#..#.','#...#'],
  L:['#....','#....','#....','#....','#....','#....','#####'],
  M:['#...#','##.##','#.#.#','#.#.#','#...#','#...#','#...#'],
  N:['#...#','##..#','#.#.#','#..##','#...#','#...#','#...#'],
  O:['.###.','#...#','#...#','#...#','#...#','#...#','.###.'],
  P:['####.','#...#','#...#','####.','#....','#....','#....'],
  Q:['.###.','#...#','#...#','#...#','#.#.#','#..#.','.##.#'],
  R:['####.','#...#','#...#','####.','#.#..','#..#.','#...#'],
  S:['.####','#....','#....','.###.','....#','....#','####.'],
  T:['#####','..#..','..#..','..#..','..#..','..#..','..#..'],
  U:['#...#','#...#','#...#','#...#','#...#','#...#','.###.'],
  V:['#...#','#...#','#...#','#...#','#...#','.#.#.','..#..'],
  W:['#...#','#...#','#...#','#.#.#','#.#.#','##.##','#...#'],
  X:['#...#','#...#','.#.#.','..#..','.#.#.','#...#','#...#'],
  Y:['#...#','#...#','.#.#.','..#..','..#..','..#..','..#..'],
  Z:['#####','....#','...#.','..#..','.#...','#....','#####']
};

var SPANS = {}, spanBuilds = 0;
(function () {
  for (var k in GLYPHS) {
    spanBuilds++;
    var rows = GLYPHS[k], out = [];
    for (var y = 0; y < rows.length; y++) {
      var line = rows[y], x = 0;
      while (x < line.length) {
        var ink = line.charAt(x), st = x;
        while (x < line.length && line.charAt(x) === ink) x++;
        if (ink === '#') out.push([st, y, x - st]);
      }
    }
    SPANS[k] = out;
  }
})();

/* 300 embedded answer words (also the accepted guess list). All exactly five
 * lowercase ASCII letters, unique, spread across the alphabet. */
var WORDS = [
  'about','slate','point','brown','fudge','mango','vivid','notes','eerie','agent',
  'angry','apply','argue','array','aside','avoid','award','baker','basin','begin',
  'below','birth','blade','blank','blend','blind','bloom','blues','bonus','booth',
  'brake','brass','break','brick','bring','broke','build','burst','camel','candy',
  'catch','chain','charm','cheap','cheek','chest','child','civil','clamp','clear',
  'click','clock','close','clown','coast','comic','count','crack','crane','cream',
  'creep','crude','crush','cycle','dance','death','delay','devil','dirty','dough',
  'drain','drank','dried','drive','drown','eager','earth','elbow','elite','enemy',
  'entry','error','exact','extra','false','fatal','favor','fever','fifth','final',
  'fixed','fleet','flick','flock','floor','flush','focus','forge','forty','fresh',
  'front','fruit','ghost','giver','glide','glory','going','grain','grant','graph',
  'grave','green','grill','groan','grove','grown','guest','guilt','hardy','heart',
  'hello','hinge','honor','hotel','humid','hurry','imply','inner','ivory','jewel',
  'joker','jumbo','kayak','knock','label','laser','laugh','lease','leave','level',
  'limit','local','loose','lucky','magic','march','maybe','medal','mercy','metal',
  'midst','minor','model','month','mount','mouth','nasty','needy','night','noise',
  'nurse','offer','onion','other','owner','panel','party','patch','peach','phase',
  'piece','pitch','pizza','plane','plate','porch','power','pride','print','probe',
  'proud','punch','puppy','queen','quest','quiet','quota','radio','rally','ratio',
  'react','rebel','relax','renew','ridge','right','risen','river','rough','route',
  'rumor','sadly','salon','salty','scare','scene','score','screw','setup','shade',
  'shame','share','sheep','sheet','shift','shiny','shoot','shout','sight','sixth',
  'skirt','sleep','slide','smart','smell','snack','sneak','solve','south','speak',
  'spell','spike','spite','spray','stack','stain','stake','stalk','stand','start',
  'steel','steer','stiff','sting','stood','store','stove','straw','stuck','stuff',
  'suite','super','swing','table','teach','teeth','theft','theme','these','thing',
  'third','threw','thumb','timer','title','tooth','torch','tough','track','train',
  'treat','tribe','tried','truly','trust','twist','union','until','upset','usage',
  'value','vault','video','visit','voter','waist','water','weave','weird','wheat',
  'which','white','widen','witch','world','worse','would','woven','wrote','young'
];

function wdEmit(s, msg) { s.events.push(msg); }

/* r165: UTC day ordinal from the wall clock. time() is a number by contract
 * and never throws, but a defensive check keeps a broken host stub harmless.
 * A cold boot before SNTP yields a small -> dayIndex 0 (honest, see header). */
function wdDayIndex() {
  var t = lume.system.time();
  if (typeof t !== 'number' || !isFinite(t)) return 0;
  return Math.floor(t / MS_PER_DAY);
}

/* r165: deterministic daily pick -- same dayIndex always maps to the same
 * word. No random path remains. Negative dayIndex (not expected) wraps in. */
function wdPick(day) {
  var d = typeof day === 'number' ? day : wdDayIndex();
  var i = d % WORDS.length;
  if (i < 0) i += WORDS.length;
  return WORDS[i];
}

/* Streak records. get() may return null / negative error code; only a
 * nonnegative number is accepted. Every access is guarded (NVS may be off). */
function wdCur() { try { var n = lume.storage.kv.get(KV_CUR); return typeof n === 'number' && n >= 0 ? n : 0; } catch (e) { return 0; } }
function wdBest() { try { var n = lume.storage.kv.get(KV_BEST); return typeof n === 'number' && n >= 0 ? n : 0; } catch (e) { return 0; } }
function wdDay() { try { var n = lume.storage.kv.get(KV_DAY); return typeof n === 'number' && n >= 0 ? n : -1; } catch (e) { return -1; } }
function wdSaveCur(v) { try { lume.storage.kv.set(KV_CUR, v); } catch (e) {} return v; }
function wdSaveBest(v) { try { lume.storage.kv.set(KV_BEST, v); } catch (e) {} return v; }
function wdSaveDay(v) { try { lume.storage.kv.set(KV_DAY, v); } catch (e) {} return v; }

function wdNewGame(answer) {
  var day = wdDayIndex();
  var last = wdDay();
  /* r165: streak means consecutive days won. A gap of 2+ days since the last
   * win breaks it; same-day replays and the next day carry it forward. */
  if (last >= 0 && day - last >= 2) wdSaveCur(0);
  var s = {
    day: day,
    answer: answer || wdPick(day),
    rows: [], current: '', attempt: 0, status: 'play',
    streak: wdCur(), best: wdBest(), events: []
  };
  wdEmit(s, 'new words=' + WORDS.length + ' day=' + day);
  return s;
}

/* Two-pass verdict: fix greens and tally the remaining answer letters, then
 * spend that tally on non-green guess letters left to right. Repeated letters
 * are never over-awarded. G = right slot, Y = present wrong slot, X = absent. */
function wdJudge(guess, answer) {
  var res = [], counts = {}, i, ch;
  for (i = 0; i < WORD_LEN; i++) res.push('X');
  for (i = 0; i < WORD_LEN; i++) {
    if (guess.charAt(i) === answer.charAt(i)) res[i] = 'G';
    else { ch = answer.charAt(i); counts[ch] = (counts[ch] || 0) + 1; }
  }
  for (i = 0; i < WORD_LEN; i++) {
    if (res[i] === 'G') continue;
    ch = guess.charAt(i);
    if (counts[ch] > 0) { res[i] = 'Y'; counts[ch]--; }
  }
  return res;
}

/* One lowercase letter from the wheel; 'full' caps at five. */
function wdKey(s, ch) {
  if (s.status !== 'play') return 'done';
  if (ch === ' ') return 'space';
  if (typeof ch !== 'string' || ch.length !== 1) return 'ignore';
  ch = ch.toLowerCase();
  if (ch < 'a' || ch > 'z') return 'ignore';
  if (s.current.length >= WORD_LEN) return 'full';
  s.current += ch;
  wdEmit(s, 'add ' + ch + ' current=' + s.current);
  return 'added';
}

function wdBackspace(s) {
  if (s.status !== 'play') return 'done';
  if (s.current.length === 0) return 'empty';
  s.current = s.current.substring(0, s.current.length - 1);
  wdEmit(s, 'del current=' + s.current);
  return 'deleted';
}

/* Submit a full in-dictionary guess. Short / unknown / duplicate guesses spend
 * no attempt. Win grows and persists the streak; loss resets it to zero. */
function wdSubmit(s) {
  if (s.status !== 'play') return 'done';
  if (s.current.length !== WORD_LEN) return 'short';
  if (WORDS.indexOf(s.current) < 0) return 'invalid';
  for (var i = 0; i < s.rows.length; i++)
    if (s.rows[i].word === s.current) return 'duplicate';
  var guess = s.current, marks = wdJudge(guess, s.answer);
  s.rows.push({ word: guess, marks: marks });
  s.attempt++;
  s.current = '';
  wdEmit(s, 'submit ' + guess + ' -> ' + marks.join(''));
  if (guess === s.answer) {
    s.status = 'win';
    s.streak = wdSaveCur(wdCur() + 1);
    wdSaveDay(s.day);
    if (s.best < s.streak) s.best = wdSaveBest(s.streak);
    wdEmit(s, 'WIN attempt=' + s.attempt + ' streak=' + s.streak);
  } else if (s.attempt >= ROWS) {
    s.status = 'lose';
    s.streak = wdSaveCur(0);
    wdEmit(s, 'LOSE answer=' + s.answer);
  }
  return 'submitted';
}

/* Highest feedback per letter over all submitted rows, G > Y > X. */
function wdLetterMarks(s) {
  var m = {}, rank = { X: 1, Y: 2, G: 3 }, r, c, ch, mark;
  for (r = 0; r < s.rows.length; r++)
    for (c = 0; c < WORD_LEN; c++) {
      ch = s.rows[r].word.charAt(c);
      mark = s.rows[r].marks[c];
      if (!m[ch] || rank[mark] > rank[m[ch]]) m[ch] = mark;
    }
  return m;
}

/* Wheel wraps in both directions; pure so the logic harness can test it. */
function wdWheelLetter(i) { return ALPHABET.charAt(((i % 26) + 26) % 26); }
function wdWheelStep(i, d) { return ((i + d) % 26 + 26) % 26; }

/* ------------------------------ GAME UI ------------------------------ */

var state = wdNewGame();
var frame = signal(0), hudSig = signal(''), noteSig = signal('SLOT 1/5');
var wheel = signal(0);              /* 0..25 -> A..Z, wraps */
/* r153 semantics reused: highest verdict per letter -> hit/present/miss. */
var keyStatesSig = signal({});
function refreshKeyStates() {
  var marks = wdLetterMarks(state), out = {}, ch;
  for (ch in marks) out[ch] = marks[ch] === 'G' ? 'hit' : marks[ch] === 'Y' ? 'present' : 'miss';
  keyStatesSig.set(out);
}

lume.theme.set({ colors: { bg:'#0D1420', primary:'#0D1420', surface:'#16202E',
  surfaceAlt:'#1F2C3D', text:'#F2F7FB', textDim:'#9EB3C6', accent:'#117B69',
  danger:'#FF6B79', success:'#40D8B0' }, radius: 12, spacing: 8 });

var CARD_H = 96;
var BTN_W = Math.floor((CW - 24) / 4);   /* four 72px thumbs, 8px gaps */

function logEvent(msg) { lume.log('WD ' + msg); }
function box(x, y, w, h) { return { x: Math.floor(x), y: Math.floor(y), w: w, h: h }; }
function clip(r) {
  var x = Math.max(0, r.x), y = Math.max(0, r.y);
  var rx = Math.min(IW, r.x + r.w), by = Math.min(CANVAS_H, r.y + r.h);
  return rx > x && by > y ? box(x, y, rx - x, by - y) : null;
}
function drawRect(ctx, color, r, a) {
  var x = Math.max(r.x, a.x), y = Math.max(r.y, a.y);
  var x2 = Math.min(r.x + r.w, a.x + a.w), y2 = Math.min(r.y + r.h, a.y + a.h);
  if (x2 > x && y2 > y) { ctx.fillColor(color); ctx.fillRect(x, y, x2 - x, y2 - y); }
}
function drawGlyph(ctx, key, cx, cy, scale, color, a) {
  var list = SPANS[key]; if (!list) return;
  for (var i = 0; i < list.length; i++) {
    var sp = list[i];
    drawRect(ctx, color, box(cx + sp[0] * scale, cy + sp[1] * scale, sp[2] * scale, scale), a);
  }
}
var GLYPH_SCALE = __ROUND ? 2 : 3;

function paintGrid(ctx, a) {
  var r, c, cx, cy, row, mark, bg, edge, ch;
  for (r = 0; r < ROWS; r++) {
    row = r < state.rows.length ? state.rows[r] : null;
    for (c = 0; c < WORD_LEN; c++) {
      cx = GX + c * (CELL + GAP); cy = GY + r * (CELL + GAP);
      bg = COL.EMPTY; edge = COL.EMPTY_B; ch = '';
      if (row) {
        mark = row.marks[c];
        bg = mark === 'G' ? COL.GREEN : mark === 'Y' ? COL.YELLOW : COL.GRAY;
        edge = mark === 'G' ? COL.GREEN_B : mark === 'Y' ? COL.YELLOW_B : COL.GRAY_B;
        ch = row.word.charAt(c);
      } else if (r === state.attempt && state.status === 'play' && c < state.current.length) {
        bg = COL.PEND; edge = COL.PEND_B; ch = state.current.charAt(c);
      }
      drawRect(ctx, bg, box(cx, cy, CELL, CELL), a);
      drawRect(ctx, edge, box(cx, cy, CELL, 1), a);
      drawRect(ctx, edge, box(cx, cy, 1, CELL), a);
      drawRect(ctx, edge, box(cx, cy + CELL - 1, CELL, 1), a);
      drawRect(ctx, edge, box(cx + CELL - 1, cy, 1, CELL), a);
      if (ch) drawGlyph(ctx, ch.toUpperCase(), cx + 3, cy + 1, GLYPH_SCALE, COL.INK, a);
    }
  }
}

var painted = false;
var canvas = Canvas({ width: IW, height: CANVAS_H,
  style: { scroll: 'none', borderRadius: 0 }, onDraw: function (ctx) {
    frame();
    var a = !painted ? box(0, 0, IW, CANVAS_H) :
      clip(box(0, GY - 2, IW, CANVAS_H - (GY - 2)));
    if (!a) return undefined;
    ctx.fillColor(COL.BG); ctx.fillRect(a.x, a.y, a.w, a.h);
    paintGrid(ctx, a);
    painted = true;
    return [a];
  } });

/* One card = one letter. Its background and verdict line track the highest
 * verdict already seen for that letter (G > Y > X), reusing keyStates. */
function verdict() { return keyStatesSig()[wdWheelLetter(wheel()).toLowerCase()] || ''; }
function cardBg() {
  var v = verdict();
  return v === 'hit' ? COL.GREEN : v === 'present' ? COL.YELLOW :
    v === 'miss' ? COL.GRAY : 'surfaceAlt';
}
function verdictText() {
  var v = verdict();
  return v === 'hit' ? 'HIT' : v === 'present' ? 'PRESENT' : v === 'miss' ? 'MISS' : 'NEW LETTER';
}
function verdictColor() {
  var v = verdict();
  return v === 'hit' ? COL.GREEN_B : v === 'present' ? COL.YELLOW_B :
    v === 'miss' ? COL.GRAY_B : 'textDim';
}

/* letter wheel: one 44px glyph + position + highest-verdict line */
var card = View({
  style: {
    width: CW, height: CARD_H, background: cardBg, borderRadius: 12,
    padding: 0, scroll: 'none', display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 0
  }
}, [
  Text({ text: function () { return wdWheelLetter(wheel()); },
    style: { width: CW - 16, height: 48, fontSize: 44, color: 'text',
      textAlign: 'center', borderRadius: 0 } }),
  Text({ text: function () { return wdWheelLetter(wheel()) + ' / 26'; },
    style: { width: CW - 16, height: 20, fontSize: 20, color: 'textDim',
      textAlign: 'center', borderRadius: 0 } }),
  Text({ text: verdictText,
    style: { width: CW - 16, height: 20, fontSize: 28, color: verdictColor,
      textAlign: 'center', borderRadius: 0 } })
]);

var root = View({
  style: {
    width: '100%', height: '100%', background: 'bg', scroll: 'none',
    padding: PAD, display: 'flex', flexDirection: 'column',
    justifyContent: 'space-between', alignItems: 'center'
  }
}, [
  /* HUD + 20px status line */
  View({
    style: {
      width: CW, height: 48, display: 'flex', flexDirection: 'column',
      justifyContent: 'center', alignItems: 'center', gap: 0, padding: 0, scroll: 'none'
    }
  }, [
    Text({ text: function () { return hudSig(); },
      style: { width: CW, height: 24, fontSize: 20, color: 'text', textAlign: 'center',
        longMode: 'dots', borderRadius: 0, scroll: 'none' } }),
    Text({ text: function () { return noteSig(); },
      style: { width: CW, height: 24, fontSize: 20, color: 'accent', textAlign: 'center',
        longMode: 'dots', borderRadius: 0, scroll: 'none' } })
  ]),

  /* 5x6 verdict grid, drawn on one compact canvas inside the safe square */
  canvas,

  /* letter wheel card (44px glyph + position + verdict line) */
  card,

  /* thumb zone: four 72px targets; BKSP on long-press ADD mirrors the 4th */
  View({
    style: {
      width: CW, height: 72, display: 'flex', flexDirection: 'row',
      justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 0, scroll: 'none'
    }
  }, [
    Button({ title: 'PREV', onPress: function () { stepWheel(-1); },
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 } }),
    (function () {
      var b = Button({ title: 'ADD', onPress: addLetter,
        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'accent', fontSize: 20 } });
      lume.gesture.on(b, 'longpress', backspace);
      return b;
    })(),
    Button({ title: 'BKSP', onPress: backspace,
      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'danger', fontSize: 20 } }),
    (function () {
      var b = Button({ title: 'ENTER', onPress: submit,
        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'success', fontSize: 20 } });
      lume.gesture.on(b, 'longpress', newRound);
      return b;
    })()
  ])
]);

/* Swipe left/right flips the wheel. Tap the card's left half for PREV,
 * right half for NEXT (absolute screen coordinates). */
lume.gesture.on(root, 'swipe', function (e) {
  stepWheel((e.dir === 1 || e.dir === 'right') ? -1 : 1);
});
lume.gesture.on(card, 'tap', function (e) {
  stepWheel(e.x < PAD + CW / 2 ? -1 : 1);
});

function updateHud() {
  hudSig.set('DAY #' + state.day + ' ' + Math.min(state.attempt + 1, ROWS) + '/' + ROWS +
    ' S:' + state.streak + ' B:' + state.best);
}
function slotNote() { return 'SLOT ' + Math.min(state.current.length + 1, WORD_LEN) + '/5'; }
function flush() { while (state.events.length) logEvent(state.events.shift()); updateHud(); }

function stepWheel(d) {
  wheel.set(wdWheelStep(wheel(), d));
  noteSig.set(slotNote() + ' = ' + wdWheelLetter(wheel()));
}
function addLetter() {
  var ch = wdWheelLetter(wheel());
  var r = wdKey(state, ch);
  if (r === 'full') noteSig.set('SLOT FULL - TAP ENTER');
  else if (r === 'added') noteSig.set(slotNote() + ' = ' + ch);
  if (r !== 'done' && r !== 'ignore') frame.set(frame() + 1);
  flush();
}
function backspace() {
  var r = wdBackspace(state);
  if (r === 'deleted') { noteSig.set(slotNote()); frame.set(frame() + 1); }
  else if (r === 'empty') noteSig.set('SLOT EMPTY');
  flush();
}
function submit() {
  var r = wdSubmit(state);
  if (r === 'submitted') refreshKeyStates();
  if (r === 'short') noteSig.set('NEED 5 LETTERS');
  else if (r === 'invalid') noteSig.set('NOT IN WORD LIST');
  else if (r === 'duplicate') noteSig.set('ALREADY TRIED');
  else if (r === 'submitted') {
    noteSig.set(state.status === 'win' ? 'SOLVED - TAP NEW' :
      state.status === 'lose' ? 'GAME OVER - TAP NEW' : slotNote());
    frame.set(frame() + 1);
  }
  flush();
}
function newRound() {
  state = wdNewGame();
  wheel.set(0);
  refreshKeyStates();
  noteSig.set('SLOT 1/5');
  painted = false;
  frame.set(frame() + 1);
  flush();
}

lume.app.onPause(function () {});
lume.app.onResume(function () { frame.set(frame() + 1); });
lume.app.onBack(function () { return true; });

/* Handles for the host harness / dev console; no device-side effect. */
globalThis.wdGetGame = function () { return state; };
globalThis.wdNewRound = newRound;
globalThis.wdCanvas = canvas;
globalThis.wdKeyStates = keyStatesSig;
globalThis.wordleWheel = {
  root: root, canvas: canvas, card: card, wheel: wheel, hudSig: hudSig, noteSig: noteSig,
  stepWheel: stepWheel, addLetter: addLetter, backspace: backspace, submit: submit,
  newRound: newRound, verdict: verdict, cardBg: cardBg,
  wheelLetter: function () { return wdWheelLetter(wheel()); }
};

updateHud();
logEvent('boot words=' + WORDS.length + ' keys=' + KV_BEST + '/' + KV_CUR + '/' + KV_DAY);
frame.set(frame() + 1);
