const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const source = fs.readFileSync('examples/music_player/app.js', 'utf8');
let decoded = 0, sent = 0, blocked = 0, lastVol = -1;
const player = runApp(source, { audio: {
  setVolume: v => { lastVol = v; return 0; },
  playStream: () => { if (blocked++ % 3 === 1) return -3; sent++; return 0; },
  streamFinished: () => true,
  mp3: {
    list: path => path === '/music' ? ['song.mp3', 'notes.txt'] : -2,
    open: () => 0, close: () => 0,
    id3v1: () => ({title:'Song',artist:'Artist'}),
    id3v2: () => null,
    readText: () => '[00:00.00]Start\n[00:00.10]Middle\n[00:00.20]End',
    decode: () => decoded++ < 4 ? {pcm:new ArrayBuffer(4608),
      samples:1152,sampleRate:44100,channels:2,bitrateKbps:128,
      byteOffset:decoded*417,fileBytes:4096} : null,
  },
}});
function evalIn(code) { return vm.runInContext(code,player.ctx); }
const cases = [
  ['normal', '[01:02.34]Hello', 62340, 'Hello'],
  ['skip untimed', 'plain text\n[00:03.00]Timed', 3000, 'Timed'],
  ['sort', '[00:04.00]Later\n[00:02.00]Earlier', 2000, 'Earlier'],
  ['bad GBK bytes', '[00:01.00]broken', 1000, 'broken'],
];
for (const [name,input,ms,value] of cases) {
  const rows = evalIn('musicParseLrc(' + JSON.stringify(input) + ')');
  assert.equal(rows[0].ms,ms); assert.equal(rows[0].text,value);
  console.log('LRC ' + name + ': PASS');
}
assert.equal(evalIn('musicFiles.length'),1);
for (let i=0;i<7;i++) evalIn('musicTick()');
assert.equal(decoded,5); assert.equal(sent,4);
assert.equal(evalIn('musicPending'),null);
console.log('Scheduler: ticks=7 decoded=' + decoded + ' sent=' + sent +
            ' retry=' + (blocked-sent) + ' PASS');
/* r204 UI assertions: radial cover ring draw budget <= 240, touch targets >= 48px,
 * center play button ~1.3x side skip buttons, volume controls work. */
const ui = evalIn('musicUi');
assert.ok(ui.SKIP_BTN_PX >= 48, 'side transport keys >= 48px');
assert.ok(ui.PLAY_BTN_PX >= Math.round(ui.SKIP_BTN_PX * 1.25), 'center play button ~1.3x larger');
const draws = ui.getLastDrawCalls();
assert.ok(draws > 0 && draws <= ui.FRAME_DRAW_BUDGET, 'cover ring frame draw calls <= 240, got ' + draws);
const canvases = player.messages.filter(m => m[0] === 'create' && m[2] === 3);
const canvasArea = canvases.reduce((sum, m) => sum + m[4] * m[5], 0);
assert.ok(canvasArea > 0 && canvasArea <= 480 * 480, 'canvas area <= 230400, got ' + canvasArea);
player.press(ui.btnVolDown);
assert.equal(lastVol, 60, 'Vol- lowers volume to 60');
player.press(ui.btnVolUp);
assert.equal(lastVol, 70, 'Vol+ restores volume to 70');
console.log('Radial UI: draws=' + draws + '/240 canvasPx=' + canvasArea + ' skip=' + ui.SKIP_BTN_PX + ' play=' + ui.PLAY_BTN_PX + ' PASS');
evalIn('musicStop()');
assert.equal(evalIn('musicIndex'),-1);
evalIn('musicSelect(-3)');
assert.equal(evalIn('musicIndex'),0);
console.log('Scheduler: stop and negative-index wrap PASS');
// Five-line lyric window, manual timing correction and per-track persistence.
evalIn("musicLyrics=musicParseLrc('[00:00]A\\n[00:01]B\\n[00:02]C\\n[00:03]D\\n[00:04]E');musicOffsetMs=0;musicShowLyric(2000)");
assert.equal(evalIn('musicLineBefore2()'),'A');
assert.equal(evalIn('musicLineBefore()'),'B');
assert.equal(evalIn('musicLineNow()'),'C');
assert.equal(evalIn('musicLineAfter()'),'D');
assert.equal(evalIn('musicLineAfter2()'),'E');
evalIn('musicLyrics=[];musicShowLyric(0)');
assert.equal(evalIn('musicLineNow()'),'未找到歌词');
console.log('Lyrics: five-line window and missing LRC PASS');
const kvData = new Map([['music.last',JSON.stringify({file:'sub/second.mp3',positionMs:22000})]]);
const kv = {get:k=>kvData.get(k) ?? null,set:(k,v)=>(kvData.set(k,v),0)};
const opened = [];
const restored = runApp(source, {kv, audio:{mp3:{
  list: path => path === '/music' ? ['sub','first.mp3'] : path === '/music/sub' ? ['second.mp3'] : -2,
  open: path => (opened.push(path),0),close:()=>0,
  id3v2: path => ({title:path.includes('second')?'A second':'Z first',artist:'Tester'}),
  id3v1:()=>null,readText:()=>-2,decode:()=>null,
}}});
const check = code => vm.runInContext(code,restored.ctx);
assert.equal(opened[0],'/music/sub/second.mp3');
assert.equal(check('musicFiles[0]'),'sub/second.mp3');
check('musicOffset(500)');
assert.equal(JSON.parse(kvData.get('lrc.offsets'))['sub/second.mp3'],500);
assert.equal(check('musicOffsetMs'),500);
assert.equal(check('musicLineNow()'),'未找到歌词');
assert.equal(JSON.parse(kvData.get('music.last')).file,'sub/second.mp3');
console.log('Library: recursive scan, ID3 title order, last track and offset KV PASS');
const reopened = runApp(source, {kv, audio:{mp3:{
  list: path => path === '/music' ? ['sub','first.mp3'] : path === '/music/sub' ? ['second.mp3'] : -2,
  open:()=>0,close:()=>0,id3v2:()=>null,id3v1:()=>null,
  readText:()=>-2,decode:()=>null,
}}});
assert.equal(vm.runInContext('musicOffsetMs',reopened.ctx),500);
assert.equal(vm.runInContext('musicFiles[musicIndex]',reopened.ctx),'sub/second.mp3');
assert.equal(vm.runInContext('musicDecodedMs',reopened.ctx),0);
console.log('Restart: last track and LRC offset restored, playback starts at zero PASS');

/* r254: real APIC cover consumes the Image src path and releases old nodes. */
const apicCalls = [];
let coverMode = 'jpeg';
const coverCtx = runApp(source, {
  image: {
    sizeOf: () => ({ width: 48, height: 48 }),
    _setSource: () => 0,
  },
  audio: { mp3: {
    list: path => path === '/music' ? ['a.mp3', 'b.mp3'] : -2,
    open: () => 0, close: () => 0,
    id3v2: path => ({ title: path, artist: 'Tester' }), id3v1: () => null,
    apic: path => {
      apicCalls.push(path);
      if (coverMode === 'jpeg') return { mime: 'image/jpeg', data: new ArrayBuffer(64) };
      if (coverMode === 'png') return { mime: 'image/png', data: new ArrayBuffer(32) };
      if (typeof coverMode === 'number') return coverMode;
      return null;
    },
    readText: () => -2, decode: () => null,
  } },
});
const coverEval = code => vm.runInContext(code, coverCtx.ctx);
const coverUi = coverEval('musicUi');
const firstNode = coverUi.getCoverNode();
assert.ok(firstNode > 0, 'APIC cover creates an Image node');
assert.ok(apicCalls.includes('/music/a.mp3'), 'apic called with the TF-card track path');
assert.equal(coverCtx.messages.filter(m => m[0] === 'create' && m[2] === 4).length, 1,
  'exactly one Image node for one cover');
assert.ok(coverCtx.messages.some(m => m[0] === 'attr' && m[2] === 5 && m[3] === 0),
  'vinyl canvas hidden while a real cover is shown');
coverEval('musicSelect(1)');
const secondNode = coverUi.getCoverNode();
assert.ok(secondNode > 0 && secondNode !== firstNode, 'track change swaps the cover node');
assert.ok(coverCtx.messages.some(m => m[0] === 'remove' && m[1] === firstNode),
  'old Image node released on track change');
coverMode = null;
coverEval('musicSelect(0)');
assert.equal(coverUi.getCoverNode(), -1, 'no cover uses the vinyl fallback');
assert.ok(coverCtx.messages.some(m => m[0] === 'attr' && m[2] === 5 && m[3] === 1),
  'vinyl canvas restored when no cover is available');
coverMode = -3;
coverEval('musicSelect(1)');
assert.equal(coverUi.getCoverNode(), -1, 'negative apic code silently falls back');
console.log('APIC cover: Image src, node swap, fallback PASS');

/* r255: resume seeks to the saved position before the first decode. */
const seekCalls = [];
let resumeDecoded = 0;
const resumeKvData = new Map([['music.last', JSON.stringify({file:'song.mp3',positionMs:12000})]]);
const resumeKv = {get:k=>resumeKvData.get(k) ?? null,set:(k,v)=>(resumeKvData.set(k,v),0)};
const resumed = runApp(source, {kv:resumeKv, audio:{mp3:{
  list: path => path === '/music' ? ['song.mp3'] : -2,
  open:()=>0, close:()=>0,
  seekMs: ms => (seekCalls.push(ms),0),
  id3v2:()=>null, id3v1:()=>null, readText:()=>-2,
  decode:()=>{ resumeDecoded++; return {pcm:new ArrayBuffer(4608),samples:1152,
    sampleRate:44100,channels:2,bitrateKbps:128,
    byteOffset:resumeDecoded*417,fileBytes:300000}; },
}}});
const rEval = code => vm.runInContext(code,resumed.ctx);
assert.deepEqual(seekCalls,[12000],'resume calls seekMs(saved.positionMs) once');
assert.equal(rEval('musicBaseMs'),12000,'resume base is the saved position');
rEval('musicTick()');
const resumedMs = rEval('musicPosition()');
assert.ok(Math.abs(resumedMs-12000) <= 30,
  'first decode positionMs within one frame of saved, got ' + resumedMs);
assert.equal(resumeDecoded,1,'decode still runs after resume');
console.log('Resume: seekMs saved position, first decode ' + resumedMs + 'ms PASS');

/* r255: ring pan previews then panend seeks to the previewed landing point. */
const ringUi = rEval('musicUi');
const ringNode = ringUi.coverTap;
const durationMs = rEval('musicDurationMs');
assert.ok(durationMs > 0, 'duration estimated from decoded frame');
/* DOWN on the ring at frac=0.25, MOVE past the 12px pan threshold to
 * frac=0.5 (bottom of the disc), then UP there. */
resumed.gesture(ringNode,0,302,146,1000);
resumed.gesture(ringNode,1,240,208,1016);
assert.equal(rEval('musicScrubbing'),true,'pan sets scrubbing state');
const frozenPos = rEval('musicPosition()'), frozenDecoded = resumeDecoded;
rEval('musicTick(); musicTick()');
assert.equal(resumeDecoded,frozenDecoded,'decode tick frozen during drag');
assert.equal(rEval('musicPosition()'),frozenPos,'position frozen during drag');
resumed.gesture(ringNode,2,240,208,1032);
const landing = Math.round(0.5*durationMs);
assert.equal(seekCalls.length,2,'panend issued exactly one seekMs');
assert.equal(seekCalls[1],landing,'panend seekMs lands at dragged fraction');
assert.equal(rEval('musicBaseMs'),landing,'base updated to landing point');
assert.equal(rEval('musicScrubbing'),false,'scrubbing cleared on panend');
assert.ok(Math.abs(rEval('musicPosition()')-landing) <= 30,'position resumes at landing');
console.log('Scrub: pan preview + panend seekMs ' + landing + 'ms PASS');

/* r255: a negative seekMs code keeps playback at the start, silently. */
const failCalls = [];
let failDecoded = 0;
const failKvData = new Map([['music.last', JSON.stringify({file:'song.mp3',positionMs:9000})]]);
const failed = runApp(source, {kv:{get:k=>failKvData.get(k) ?? null,set:(k,v)=>(failKvData.set(k,v),0)},
  audio:{mp3:{
    list: path => path === '/music' ? ['song.mp3'] : -2,
    open:()=>0, close:()=>0,
    seekMs: ms => (failCalls.push(ms),-2),
    id3v2:()=>null, id3v1:()=>null, readText:()=>-2,
    decode:()=>{ failDecoded++; return {pcm:new ArrayBuffer(4608),samples:1152,
      sampleRate:44100,channels:2,bitrateKbps:128,byteOffset:failDecoded*417,fileBytes:300000}; },
  }}});
const fEval = code => vm.runInContext(code,failed.ctx);
assert.deepEqual(failCalls,[9000],'failed resume attempted the saved position');
assert.equal(fEval('musicBaseMs'),0,'failed resume falls back to zero');
assert.equal(fEval('musicStatus()'),'Playing 1/1','failure is silent in the status line');
fEval('musicTick()');
assert.equal(failDecoded,1,'playback still decodes from the start after failure');
const failRing = fEval('musicUi').coverTap;
failed.gesture(failRing,0,302,146,2000);
failed.gesture(failRing,1,240,208,2016);
failed.gesture(failRing,2,240,208,2032);
assert.equal(failCalls.length,2,'failed drag still attempts a seek');
assert.equal(fEval('musicBaseMs'),0,'failed drag leaves the old position intact');
console.log('Seek failure: silent fallback for resume and drag PASS');
