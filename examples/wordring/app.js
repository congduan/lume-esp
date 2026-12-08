/* r389 - Word Ring: tap-only wrist letter ring, five letters x six tries.
 * One selected 44px letter replaces the microscopic 26-glyph ring. Left and
 * right 72px zones rotate A<->Z; the center 72px zone confirms. The answer
 * list and all game rules remain unchanged. No daily clock or guess dictionary.
 * ASCII-only UI. Font tiers [20,28,44]; round and square use __lumeScreen.
 */
var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (__SW === 466 && __SH === 466);
var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
var CW = __SW - PAD * 2;
/* ------------------- logic (host harness splits at GAME UI marker) ----- */
var WORD_LEN = 5, ROWS = 6;
var CELL = __ROUND ? 19 : 26, GAP = __ROUND ? 1 : 2;
var IW = 5 * CELL + 4 * GAP, IH = 6 * CELL + 5 * GAP;
var GX = 0, GY = 0;
var ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
var KV_STREAK = 'wr.streak', KV_BEST = 'wr.best';
var COL = {
  BG:'#0D1420', EMPTY:'#16202E', EMPTY_B:'#5C7794',
  GREEN:'#166B3E', GREEN_B:'#4FE08A',
  YELLOW:'#8A6A12', YELLOW_B:'#F2CE45',
  GRAY:'#30343E', GRAY_B:'#6E7585', INK:'#F2F7FB'
};
/* Embedded answer list (all exactly five ASCII lowercase letters). */
var WORDS = [
  'about','above','actor','acute','adapt','admit','adopt','after','again','agent',
  'agree','ahead','alarm','album','alert','alike','alive','allow','alone','along',
  'alter','among','anger','angle','angry','apart','apple','apply','arena','argue',
  'arise','armed','array','arrow','aside','asset','audio','avoid','awake','award',
  'aware','badly','baker','basic','basin','basis','beast','begin','being','below',
  'bench','berry','birth','black','blade','blame','blank','blast','blaze','blend',
  'bless','blind','block','blood','bloom','blown','blues','blunt','board','bonus',
  'boost','booth','bound','brain','brake','brand','brass','brave','bread','break',
  'breed','brick','bride','brief','bring','broad','broke','brown','brush','build',
  'bunch','burst','cabin','cable','camel','canal','candy','canoe','carve','catch',
  'cause','chain','chair','chalk','charm','chase','cheap','check','cheek','cheer',
  'chess','chest','chief','child','chill','chose','civil','claim','clamp','clash',
  'clean','clear','clerk','click','cliff','climb','clock','clone','close','cloth',
  'cloud','clown','coach','coast','color','comet','comic','coral','count','court',
  'cover','crack','craft','crane','crash','crazy','cream','creek','creep','crept',
  'crown','crude','cruel','crush','curse','curve','cycle','daily','dance','dealt',
  'death','debut','decay','delay','depth','devil','diary','digit','dirty','doubt',
  'dough','dozen','draft','drain','drama','drank','dream','dress','dried','drink',
  'drive','drone','drove','drown','drums','eager','eagle','early','earth','eight',
  'elbow','elder','elect','elite','empty','enemy','enjoy','enter','entry','equal',
  'error','event','every','exact','exist','extra','fable','faith','false','fancy',
  'fatal','fault','favor','feast','fence','fever','field','fifth','fifty','fight',
  'final','first','fixed','flame','flash','fleet','flesh','flick','fling','float',
  'flock','flood','floor','flour','fluid','flush','focal','focus','foggy','force',
  'forge','forth','forty','found','frame','fresh','fried','front','frost','frown',
  'fruit','funny','ghost','giant','given','giver','glass','glide','globe','gloom',
  'glory','glove','going','grace','grade','grain','grand','grant','grape','graph',
  'grasp','grass','grave','great','green','greet','grief','grill','grind','groan',
  'groom','group','grove','growl','grown','guard','guess','guest','guide','guilt',
  'habit','happy','hardy','harsh','heart','heavy','hedge','hello','hence','hinge',
  'hobby','honey','honor','horse','hotel','house','human','humid','humor','hurry',
  'ideal','image','imply','index','inner','input','issue','ivory','jelly','jewel',
  'joint','joker','judge','juice','jumbo','karma','kayak','kneel','knife','knock',
  'known','label','labor','large','laser','later','laugh','layer','learn','lease',
  'least','leave','legal','lemon','level','light','limit','linen','liver','local',
  'logic','loose','lower','loyal','lucky','lunch','magic','major','maker','march',
  'match','maybe','mayor','meant','medal','media','mercy','merit','merry','metal',
  'meter','midst','might','minor','minus','mixed','model','money','month','moral',
  'motor','mount','mouse','mouth','movie','music','nasty','naval','needy','never',
  'newer','night','noble','noise','north','novel','nurse','ocean','offer','often',
  'olive','onion','order','other','ought','outer','owner','paint','panel','panic',
  'paper','party','paste','patch','pause','peace','peach','pearl','phase','photo',
  'piano','piece','pilot','pitch','pixel','pizza','place','plain','plane','plant',
  'plate','point','polar','porch','pound','power','press','price','pride','prime',
  'print','prior','prize','probe','proof','proud','prove','pulse','punch','pupil',
  'puppy','purge','purse','queen','query','quest','queue','quick','quiet','quite',
  'quota','quote','radar','radio','raise','rally','range','rapid','ratio','reach',
  'react','ready','realm','rebel','reign','relax','relay','renew','reply','rider',
  'ridge','rifle','right','rigid','rinse','risen','rival','river','roast','robot',
  'rough','round','route','royal','ruler','rumor','rural','sadly','safer','salad',
  'salon','salsa','salty','sandy','scale','scare','scarf','scene','scent','scope',
  'score','scout','screw','sense','serve','setup','seven','shade','shake','shall',
  'shame','shape','share','shark','sharp','sheep','sheer','sheet','shelf','shell',
  'shift','shine','shiny','shock','shoot','shore','short','shout','shown','sight',
  'silly','since','sixth','skill','skirt','skull','slate','sleep','slice','slide',
  'slope','small','smart','smash','smell','smile','smoke','snack','snake','sneak',
  'solar','solid','solve','sound','south','space','spare','speak','speed','spell',
  'spend','spice','spike','spine','spite','split','sport','spray','squad','stack',
  'staff','stage','stain','stair','stake','stale','stalk','stall','stamp','stand',
  'stare','start','state','steam','steel','steep','steer','stern','stick','stiff',
  'still','sting','stock','stone','stood','stool','store','storm','story','stove',
  'strap','straw','stray','strip','stuck','study','stuff','style','sugar','suite',
  'sunny','super','sweet','swift','swing','sword','table','taken','taste','teach',
  'tears','teeth','tempo','thank','theft','their','theme','there','these','thick',
  'thief','thing','think','third','those','three','threw','throw','thumb','tiger',
  'tight','timer','tired','title','today','token','tooth','topic','torch','total',
  'touch','tough','tower','track','trade','trail','train','trait','treat','trend',
  'trial','tribe','trick','tried','troop','truck','truly','trunk','trust','truth',
  'twice','twist','under','union','unite','unity','until','upper','upset','urban',
  'usage','usual','valid','value','vapor','vault','venue','verse','video','virus',
  'visit','vital','voice','voter','wagon','waist','waste','watch','water','weary',
  'weave','wedge','weigh','weird','whale','wheat','wheel','where','which','while',
  'white','whole','whose','widen','width','witch','woman','women','world','worry',
  'worse','worst','worth','would','wound','woven','write','wrong','wrote','yield',
  'young','youth','zebra'
];

function wrEmit(s, msg) { s.events.push(msg); }

/* Seeded/injectable pick; clamps a bad rnd() back into range. */
function wrPick(rnd) {
  var r = rnd ? rnd() : Math.random();
  var i = Math.floor(r * WORDS.length);
  if (i < 0) i = 0;
  if (i >= WORDS.length) i = WORDS.length - 1;
  return WORDS[i];
}

/* Streak / fewest-tries records. NVS keys <= 15 chars. */
function wrStreak() { try { var n = lume.storage.kv.get(KV_STREAK); return typeof n === 'number' && n >= 0 ? n : 0; } catch (e) { return 0; } }
function wrBest() { try { var n = lume.storage.kv.get(KV_BEST); return typeof n === 'number' && n > 0 ? n : 0; } catch (e) { return 0; } }
function wrSaveStreak(v) { try { lume.storage.kv.set(KV_STREAK, v); } catch (e) {} return v; }
function wrSaveBest(v) { try { lume.storage.kv.set(KV_BEST, v); } catch (e) {} return v; }

/* Fresh round. Records are loaded from KV at game start. */
function wrNewGame(answer, rnd) {
  var s = {
    answer: answer || wrPick(rnd),
    rows: [], current: '', sel: 0, attempt: 0, status: 'play',
    streak: wrStreak(), best: wrBest(), events: []
  };
  wrEmit(s, 'new words=' + WORDS.length);
  return s;
}

/* Two-pass verdict: first fix greens and tally the remaining answer letters,
 * then hand yellows from that tally left-to-right. G=right slot, Y=present
 * wrong slot, X=absent. Handles repeated letters the conventional way. */
function wrJudge(guess, answer) {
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

/* Ring rotation: dir -1 = left arc (back), +1 = right arc (on), wrap 0..25. */
function wrRotate(s, dir) {
  if (s.status !== 'play') return 'done';
  s.sel = (s.sel + dir + 26) % 26;
  return 'rotated';
}

/* Ring centre: place the selected letter into the next free slot. */
function wrConfirm(s) {
  if (s.status !== 'play') return 'done';
  if (s.current.length >= WORD_LEN) return 'full';
  var ch = ALPHABET.charAt(s.sel).toLowerCase();
  s.current += ch;
  wrEmit(s, 'add ' + ch + ' current=' + s.current);
  return 'added';
}

function wrBackspace(s) {
  if (s.status !== 'play') return 'done';
  if (s.current.length === 0) return 'empty';
  s.current = s.current.substring(0, s.current.length - 1);
  wrEmit(s, 'del current=' + s.current);
  return 'deleted';
}

/* Submit the 5-letter guess. Rejects short rows and repeat guesses without
 * consuming an attempt, and locks the board after a win or a loss. */
function wrSubmit(s) {
  if (s.status !== 'play') return 'done';
  if (s.current.length !== WORD_LEN) return 'short';
  for (var i = 0; i < s.rows.length; i++)
    if (s.rows[i].word === s.current) return 'duplicate';
  var guess = s.current;
  var marks = wrJudge(guess, s.answer);
  s.rows.push({ word: guess, marks: marks });
  s.attempt++;
  s.current = '';
  wrEmit(s, 'submit ' + guess + ' -> ' + marks.join(''));
  if (guess === s.answer) {
    s.status = 'win';
    s.streak = wrSaveStreak(wrStreak() + 1);
    if (s.best === 0 || s.attempt < s.best) s.best = wrSaveBest(s.attempt);
    wrEmit(s, 'WIN attempt=' + s.attempt + ' streak=' + s.streak);
  } else if (s.attempt >= ROWS) {
    s.status = 'lose';
    s.streak = wrSaveStreak(0);
    wrEmit(s, 'LOSE answer=' + s.answer);
  }
  return 'submitted';
}

/* ------------------------------ GAME UI ------------------------------ */
var state = wrNewGame(null, null);
var frame = signal(0), hudSig = signal(''), noteSig = signal('');
lume.theme.set({ colors: { bg:'#0D1420', primary:'#0D1420', surface:'#16202E',
  surfaceAlt:'#1F2C3D', text:'#F2F7FB', textDim:'#9EB3C6', accent:'#117B69',
  danger:'#FF6B79', success:'#40D8B0' }, radius: 12, spacing: 8 });
var BTN_W = Math.floor((CW - 16) / 3);
var RING_W = Math.floor((CW - 16) / 3);
function logEvent(msg) { lume.log('WR ' + msg); }
function box(x, y, w, h) { return { x:x, y:y, w:w, h:h }; }
function drawGrid(ctx) {
  for (var r = 0; r < ROWS; r++) {
    var row = r < state.rows.length ? state.rows[r] : null;
    for (var c = 0; c < WORD_LEN; c++) {
      var x = c * (CELL + GAP), y = r * (CELL + GAP);
      var mark = row ? row.marks[c] : '';
      var bg = mark === 'G' ? COL.GREEN : mark === 'Y' ? COL.YELLOW :
        mark === 'X' ? COL.GRAY : COL.EMPTY;
      var edge = mark === 'G' ? COL.GREEN_B : mark === 'Y' ? COL.YELLOW_B :
        mark === 'X' ? COL.GRAY_B : COL.EMPTY_B;
      ctx.fillColor(bg); ctx.fillRect(x, y, CELL, CELL);
      ctx.fillColor(edge); ctx.fillRect(x, y, CELL, 1);
      ctx.fillRect(x, y + CELL - 1, CELL, 1);
      ctx.fillRect(x, y, 1, CELL); ctx.fillRect(x + CELL - 1, y, 1, CELL);
    }
  }
}
var grid = View({ style:{ width:IW, height:IH, padding:0, scroll:'none' } });
var canvas = Canvas({ parent:grid, width:IW, height:IH, style:{ scroll:'none', borderRadius:0 },
  onDraw:function(ctx) {
    frame(); ctx.clear(); drawGrid(ctx); return [box(0, 0, IW, IH)];
  } });
/* Native 20px labels sit over the canvas verdict cells. Canvas text only
 * supports 14px, so native Text keeps submitted letters readable. */
for (var gr = 0; gr < ROWS; gr++) for (var gc = 0; gc < WORD_LEN; gc++) {
  (function(r, c) {
    Text({ parent:grid, text:function() { frame(); return r < state.rows.length ?
      state.rows[r].word.charAt(c).toUpperCase() : ''; },
      style:{ position:'absolute', x:c*(CELL+GAP), y:r*(CELL+GAP),
        width:CELL, height:CELL, fontSize:20, color:'text', textAlign:'center',
        borderRadius:0, scroll:'none' } });
  })(gr, gc);
}
function slots() {
  var out = [];
  for (var i = 0; i < WORD_LEN; i++) out.push(i < state.current.length ? state.current.charAt(i).toUpperCase() : '_');
  return out.join(' ');
}
function statusText() {
  frame();
  if (state.status === 'win') return 'WIN IN ' + state.attempt + ' TRIES';
  if (state.status === 'lose') return 'LOST ' + state.answer.toUpperCase();
  return noteSig() || slots();
}
function statusSize() { frame(); return noteSig() || state.status !== 'play' ? 28 : 44; }
function updateHud() {
  hudSig.set('TRY ' + Math.min(state.attempt + 1, ROWS) + '/' + ROWS +
    '  STREAK ' + state.streak + '  BEST ' + (state.best > 0 ? state.best : '-'));
}
function flush() { while (state.events.length) logEvent(state.events.shift()); updateHud(); }
function changed(r) {
  if (r === 'full') noteSig.set('SLOT FULL - ENTER');
  else if (r !== 'done') noteSig.set('');
  if (r !== 'done') frame.set(frame() + 1);
  flush();
}
function rotate(d) { changed(wrRotate(state, d)); }
function confirm() { changed(wrConfirm(state)); }
function backspace() { changed(wrBackspace(state)); }
function submit() {
  var r = wrSubmit(state);
  if (r === 'short') noteSig.set('NEED 5 LETTERS');
  else if (r === 'duplicate') noteSig.set('ALREADY TRIED');
  else if (r === 'submitted') noteSig.set('');
  frame.set(frame() + 1); flush();
}
function newRound() {
  state = wrNewGame(null, null); noteSig.set('');
  frame.set(frame() + 1); flush();
}
var ring = View({ style:{ width:CW, height:72, display:'flex', flexDirection:'row',
  justifyContent:'space-between', alignItems:'center', gap:8, padding:0, scroll:'none' } }, [
  Button({ title:'<', onPress:function(){ rotate(-1); }, style:{ width:RING_W, height:72,
    background:'surfaceAlt', borderRadius:12, fontSize:28 } }),
  View({ style:{ width:RING_W, height:72, background:'accent', borderRadius:12,
    display:'flex', alignItems:'center', justifyContent:'center', padding:0, scroll:'none' } }, [
    Text({ text:function(){ frame(); return ALPHABET.charAt(state.sel); },
      style:{ width:RING_W, height:48, fontSize:44, color:'text', textAlign:'center',
        borderRadius:0, scroll:'none' } })
  ]),
  Button({ title:'>', onPress:function(){ rotate(1); }, style:{ width:RING_W, height:72,
    background:'surfaceAlt', borderRadius:12, fontSize:28 } })
]);
/* The ring accepts gestures directly; each third is a large tap zone. */
lume.gesture.on(ring, 'tap', function(e) {
  if (e.x < PAD + RING_W + 8) rotate(-1);
  else if (e.x >= PAD + CW - RING_W - 8) rotate(1);
  else confirm();
});
var root = View({ style:{ width:'100%', height:'100%', background:'bg', scroll:'none',
  padding:PAD, display:'flex', flexDirection:'column', justifyContent:'space-between',
  alignItems:'center' } }, [
  Text({ text:function(){ return hudSig(); }, style:{ width:CW, height:20, fontSize:20,
    color:'text', textAlign:'center', longMode:'dots', borderRadius:0, scroll:'none' } }),
  grid,
  Text({ text:statusText, style:{ width:CW, height:44, fontSize:statusSize, color:'text',
    textAlign:'center', longMode:'dots', borderRadius:0, scroll:'none' } }),
  ring,
  View({ style:{ width:CW, height:72, display:'flex', flexDirection:'row',
    justifyContent:'space-between', alignItems:'center', gap:8, padding:0, scroll:'none' } }, [
    Button({ title:'DEL', onPress:backspace, style:{ width:BTN_W, height:72,
      background:'danger', borderRadius:12, fontSize:20 } }),
    Button({ title:'ENTER', onPress:submit, style:{ width:BTN_W, height:72,
      background:'accent', borderRadius:12, fontSize:20 } }),
    Button({ title:'NEW', onPress:newRound, style:{ width:BTN_W, height:72,
      background:'accent', borderRadius:12, fontSize:20 } })
  ])
]);
lume.app.onPause(function(){});
lume.app.onResume(function(){ frame.set(frame() + 1); });
updateHud();
logEvent('boot words=' + WORDS.length + ' keys=' + KV_STREAK + '/' + KV_BEST);
frame.set(frame() + 1);
