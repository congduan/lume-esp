/*
 * Host harness for examples/ws_echo (r243 playground registration).
 *
 *   node tests/ws_echo.js
 *
 * Runs website/playground/runtime.js in a Node vm with the real firmware
 * prelude, so the lume.net.ws wrappers and __lume_dispatchWS are the same code
 * the browser uses. Pins:
 *   1. The in-memory ws stub API exists and its return codes match the
 *      firmware contract (0 / negative, at most 2 connections, text or
 *      ArrayBuffer frames only).
 *   2. Honest default: no preset -> _connect returns -3 and the global network
 *      state stays DISCONNECTED (voice_assistant's DEMO badge is untouched).
 *   3. The scoped LUME_DEMO_PRESETS.ws_echo turns the echo engine on: prelude
 *      onOpen/callback, async onMessage echo (text + binary), and onClose.
 *   4. The real app script reaches GOT_IP, connects, sends and renders the
 *      echoed string in `received`; without the preset it never attempts a
 *      connection.
 *   5. Registration metadata / generated bundles / ASCII discipline.
 *
 * No firmware build, no sockets, no public echo service, no board metrics.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { prelude } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const SOURCE = read('examples/ws_echo/app.js');
const RUNTIME = read('website/playground/runtime.js');
const PAGE = read('website/playground/page.js');
const BUILD = read('tools/playground/build.mjs');
const INDEX = read('website/playground/index.html');

// Host stub layer with the real prelude, loaded once for all checks.
function browserStub() {
  const sandbox = {
    window: { LUME_PRELUDE: prelude },
    setInterval, clearInterval, setTimeout, clearTimeout, console,
    document: { querySelector: () => null },
    TextDecoder, Image: function () {},
    Math, Date, JSON, String, Number, Boolean, Array, Object, Map,
    ArrayBuffer, DataView, Uint8Array, Uint16Array, Float32Array,
  };
  vm.createContext(sandbox);
  vm.runInContext(RUNTIME, sandbox, { filename: 'playground-runtime.js' });
  return sandbox;
}

const textAttrs = s => s.messages
  .filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string')
  .map(m => m[3]);

function session(sandbox, script, options = {}) {
  let error = null;
  const s = sandbox.window.LumePlaygroundSession(script, {
    screen: { w: options.w || 480, h: options.h || 480 },
    onError: e => { error = e; },
    ...options.stubs,
  });
  return { s, error: () => error };
}

// Run a synchronous probe in the real prelude + browser stub scope and return
// __res through a Text node (the same trick as tests/ai_chat.js).
function evaluateScript(sandbox, script, stubs) {
  const { s, error } = session(sandbox,
    script + '\nText({text:"RES=" + JSON.stringify(__res)});', { stubs });
  assert.equal(error(), null, `probe threw: ${error() && error().stack}`);
  const line = textAttrs(s).find(t => t.startsWith('RES='));
  assert(line !== undefined, `probe produced no result: ${JSON.stringify(textAttrs(s))}`);
  s.destroy();
  return JSON.parse(line.slice(4));
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
const sandbox = browserStub();
const preset = sandbox.window.LUME_DEMO_PRESETS.ws_echo;
assert(preset, 'LUME_DEMO_PRESETS.ws_echo missing from browser stub');

// 1. stub API existence (native surface + demo introspection).
{
  const paths = ['net.ws._connect', 'net.ws._send', 'net.ws._close',
    'net.ws._dispatch', 'net.ws._size', 'net.connect', 'net.status',
    'system.setInterval'];
  const probe = 'var __p=' + JSON.stringify(paths) + ';' +
    '__p.forEach(function(p){var v=lume,a=p.split(".");' +
    'for(var i=0;i<a.length;i++){v=v&&v[a[i]];}' +
    'Text({text:p+"="+(typeof v==="function"?"fn":"missing")});});';
  const { s, error } = session(sandbox, probe);
  assert.equal(error(), null, `probe threw: ${error() && error().stack}`);
  const seen = {};
  for (const t of textAttrs(s)) {
    const i = t.indexOf('=');
    if (i > 0 && paths.includes(t.slice(0, i))) seen[t.slice(0, i)] = t.slice(i + 1);
  }
  for (const p of paths) assert.equal(seen[p], 'fn', `${p} missing in browser stub: ${seen[p]}`);
  assert.equal(evaluateScript(sandbox, 'var __res={ip:lume.net.GOT_IP};').ip, 3, 'net.GOT_IP must be 3');
  s.destroy();
  console.log(`PASS stub API existence (${paths.length}/${paths.length} lume.* paths + GOT_IP)`);
}

// 2. honest default: no browser TCP, no seeded IP, no cross-app preset.
{
  const rc = evaluateScript(sandbox,
    'var __res={c:lume.net.ws._connect("ws://x",""),state:lume.net.status().state};');
  assert.equal(rc.c, -3, '_connect without a demo preset must return -3');
  assert.equal(rc.state, 0, 'global net.status must stay DISCONNECTED');
  assert.equal(sandbox.window.LUME_DEMO_PRESETS.voice_assistant, undefined,
    'no voice_assistant preset may be injected');
  assert.equal(preset.net.status().state, 3, 'ws_echo preset must inject GOT_IP');
  assert.equal(preset.net.wsEcho, true, 'ws_echo preset must enable the echo engine');
  console.log('PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)');
}

// 3. stub return codes: URL validation, 2-connection cap, frame/data gates.
{
  const rc = evaluateScript(sandbox, `
    var __res = {};
    __res.id1 = lume.net.ws._connect('ws://a', '');
    __res.badUrl = lume.net.ws._connect('http://bad', '');
    __res.badUrl2 = lume.net.ws._connect('ftp://bad', '');
    __res.id2 = lume.net.ws._connect('wss://b', '');
    __res.third = lume.net.ws._connect('ws://c', '');
    __res.size = lume.net.ws._size();
    __res.badSendNum = lume.net.ws._send(__res.id1, 42);
    __res.badSendNull = lume.net.ws._send(__res.id1, null);
    __res.okSend = lume.net.ws._send(__res.id1, 'hi');
    __res.badClose = lume.net.ws._close(999);
    __res.okClose = lume.net.ws._close(__res.id1);
    __res.sizeAfter = lume.net.ws._size();
  `, preset);
  assert.ok(rc.id1 >= 0 && rc.id2 >= 0, 'valid ws/wss URLs must allocate ids >= 0');
  assert.equal(rc.badUrl, -1, 'non ws/wss URL must return -1');
  assert.equal(rc.badUrl2, -1, 'non ws/wss URL must return -1');
  assert.equal(rc.third, -1, 'the third connection must be rejected (firmware cap = 2)');
  assert.equal(rc.size, 2, 'connection table must hold exactly 2 entries');
  assert.equal(rc.badSendNum, -1, 'non-string / non-ArrayBuffer data must return -1');
  assert.equal(rc.badSendNull, -1, 'non-string / non-ArrayBuffer data must return -1');
  assert.equal(rc.okSend, 0, 'text frame send must return 0');
  assert.equal(rc.badClose, -1, 'closing an unknown id must return -1');
  assert.equal(rc.okClose, 0, 'close must return 0');
  assert.equal(rc.sizeAfter, 1, 'close must free its table entry');
  console.log('PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)');
}

// 4. prelude callback wiring: open, async text+binary echo, and close.
{
  const { s, error } = session(sandbox, `
    var __state = signal('start');
    lume.net.ws.connect('ws://localhost:8765/echo', {
      onOpen: function () { __state.set('OPEN'); },
      onMessage: function (d) { __state.set(typeof d === 'string' ? 'MSG:' + d : 'BINARY'); },
      onClose: function () { __state.set('CLOSE'); },
      onError: function (e) { __state.set('ERR:' + e); }
    }, function (err, handle) {
      if (err) { __state.set('CBERR:' + err); return; }
      window.__wsHandle = handle;
      __state.set('CBOK');
      handle.send('ping');
      setTimeout(function () {
        var b = new ArrayBuffer(2);
        new Uint8Array(b).set([7, 9]);
        handle.send(b);
      }, 60);
      setTimeout(function () { handle.close(); }, 120);
    });
    Text({ text: __state });
  `, { stubs: preset });
  await sleep(500);
  assert.equal(error(), null, `callback probe threw: ${error() && error().stack}`);
  const seen = [...new Set(textAttrs(s))];
  for (const expected of ['CBOK', 'OPEN', 'MSG:ping', 'BINARY', 'CLOSE']) {
    assert(seen.includes(expected), `missing callback state ${expected}: ${JSON.stringify(seen)}`);
  }
  assert(!seen.some(t => t.startsWith('ERR:') || t.startsWith('CBERR:')),
    `unexpected error callback: ${JSON.stringify(seen)}`);
  s.destroy();
  console.log('PASS prelude callbacks: open -> async text echo -> binary echo -> close');
}

// 5. the real app: GOT_IP -> connect -> send -> echo in `received`.
{
  const { s, error } = session(sandbox, SOURCE, { stubs: preset });
  await sleep(900);
  assert.equal(error(), null, `app poll threw: ${error() && error().stack}`);
  const seen = [...new Set(textAttrs(s))];
  assert(seen.includes('WebSocket echo'), 'app title missing');
  assert(seen.includes('Connected'), `app did not reach Connected: ${JSON.stringify(seen)}`);
  assert(seen.includes('Hello from Lume'), `echo did not update received: ${JSON.stringify(seen)}`);
  assert(!seen.some(t => t.indexOf('Connect failed') === 0 || t.indexOf('WebSocket error') === 0),
    `unexpected app error: ${JSON.stringify(seen)}`);
  s.destroy();
  console.log('PASS app full flow (GOT_IP -> connect -> send -> echo -> received)');
}

// 6. honest app without the preset: never attempts a connection.
{
  const { s, error } = session(sandbox, SOURCE);
  await sleep(700);
  assert.equal(error(), null, `app poll threw: ${error() && error().stack}`);
  const seen = [...new Set(textAttrs(s))];
  assert(!seen.includes('Connecting WebSocket'), 'app must not connect without GOT_IP');
  assert(!seen.includes('Connected'), 'app must not claim a connection without GOT_IP');
  assert(!seen.includes('Hello from Lume'), 'no echo without a connection');
  s.destroy();
  console.log('PASS honest app without preset (no GOT_IP -> no connection attempt)');
}

// 7. registration metadata + generated artifacts.
{
  const appsBlock = (BUILD.match(/const apps = \[([\s\S]*?)\];/) || [])[1];
  assert(appsBlock, 'build.mjs apps array not found');
  const apps = appsBlock.split(',').map(x => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  assert.equal(apps.length, 122, 'playground manifest must have 122 apps');
  assert(apps.includes('ws_echo'), 'ws_echo missing from build.mjs manifest');
  const line = PAGE.split('\n').find(l => l.includes("['ws_echo'"));
  assert(line, 'ws_echo not registered in website/playground/page.js');
  const fields = line.match(/'((?:[^'\\]|\\.)*)'/g).map(s => s.slice(1, -1));
  assert.equal(fields[0], 'ws_echo');
  assert(/^[\x21-\x7E]+$/.test(fields[1]), 'icon must be ASCII: ' + fields[1]);
  assert.equal(fields[2], 'WebSocket Echo');
  assert(/[^\x00-\x7F]/.test(fields[3]), 'cn field must carry the Chinese title');
  assert.equal(fields[6], 'square', 'ws_echo must register as a square app');
  assert(INDEX.includes('<script defer src="apps/ws_echo.js"></script>'),
    'index.html missing the ws_echo bundle script tag');
  assert(fs.existsSync(path.join(ROOT, 'website/playground/apps/ws_echo.js')),
    'generated ws_echo bundle missing');
  assert(fs.existsSync(path.join(ROOT, 'website/playground/sources/ws_echo.js')),
    'generated ws_echo source missing');
  assert(read('website/examples.html').includes('examples/ws_echo/app.js'),
    'ws_echo gallery card missing');
  console.log('PASS registration metadata (122 apps / square / ASCII icon / generated artifacts)');
}

// 8. ASCII discipline on the app source and the new browser literals.
assert(!/[^\x00-\x7F]/.test(SOURCE), 'examples/ws_echo/app.js contains non-ASCII text');
for (const literal of ['wsEcho', '_dispatch', '_size', '_connect']) {
  assert(RUNTIME.includes(literal), `runtime.js must carry ASCII literal ${literal}`);
}
console.log('PASS ASCII-only UI literals');
})().catch(error => { console.error(error); process.exitCode = 1; });
