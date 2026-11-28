/*
 * Host harness for examples/web_config (r242 playground registration).
 *
 *   node tests/web_config.js
 *
 * Pins four things without a board:
 *   1. The real browser stub layer (website/playground/runtime.js) carries a
 *      lume.net.web namespace whose start/stop/on/url return codes match
 *      runtime/types/lume.d.ts (0/-1/-2/-3/-4; last-wins routes; GOT_IP-gated
 *      url()). The demo HTTP engine reaches the 403 / 404 / handler paths.
 *   2. Every lume.* entry point examples/web_config/app.js calls exists in that
 *      same browser stub layer (run with the real firmware prelude).
 *   3. The scoped demo preset makes the actual app reach GOT_IP, start the web
 *      server, render the config form at GET /, and persist a POST to kv;
 *      global defaults stay honest (no seeded IP -> url() null, start -2).
 *   4. UI string literals are ASCII-only (r64 red line) and the registration
 *      metadata is a square app with an ASCII icon and a Chinese cn field.
 *
 * No firmware build, no sockets, no network, no hardware metrics.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { prelude } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'examples/web_config/app.js'), 'utf8');
const RUNTIME = fs.readFileSync(path.join(ROOT, 'website/playground/runtime.js'), 'utf8');
const PAGE = fs.readFileSync(path.join(ROOT, 'website/playground/page.js'), 'utf8');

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

// Run a multi-statement script in the real prelude + browser stub scope and
// return __res through a Text node (the same trick as tests/ai_chat.js).
function evaluateScript(sandbox, script, stubs) {
  const { s, error } = session(sandbox,
    script + '\nText({text:"RES=" + JSON.stringify(__res)});', { stubs });
  assert.equal(error(), null, `probe threw: ${error() && error().stack}`);
  const line = textAttrs(s).find(t => t.startsWith('RES='));
  assert(line !== undefined, `probe produced no result: ${JSON.stringify(textAttrs(s))}`);
  s.destroy();
  return JSON.parse(line.slice(4));
}

(async () => {
const sandbox = browserStub();
const preset = sandbox.window.LUME_DEMO_PRESETS.web_config;
assert(preset, 'LUME_DEMO_PRESETS.web_config missing from browser stub');

// 1. stub API existence.
{
  const paths = ['net.web.start', 'net.web.stop', 'net.web.on', 'net.web.url',
    'net.web._request', 'net.connect', 'net.status', 'storage.kv.set',
    'storage.kv.get', 'storage.kv.keys', 'system.setInterval'];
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

// 2. start() return codes and GOT_IP-gated url().
{
  const rc = evaluateScript(sandbox, `
    var __res = {};
    __res.noIp = lume.net.web.start({token:'tk'});
    __res.urlNoIp = lume.net.web.url();
  `);
  assert.equal(rc.noIp, -2, 'start without a WiFi IP must return -2');
  assert.equal(rc.urlNoIp, null, 'url() before start must be null');
  const withIp = evaluateScript(sandbox, `
    var __res = {};
    __res.badToken = lume.net.web.start({token:''});
    __res.badPort = lume.net.web.start({token:'tk', port:80});
    __res.ok = lume.net.web.start({token:'tk'});
    __res.url = lume.net.web.url();
    __res.again = lume.net.web.start({token:'tk'});
    __res.stop = lume.net.web.stop();
    __res.urlAfterStop = lume.net.web.url();
  `, preset);
  assert.equal(withIp.badToken, -1, 'empty token must return -1');
  assert.equal(withIp.badPort, -1, 'port outside 1024-65535 must return -1');
  assert.equal(withIp.ok, 0, 'start with a token and GOT_IP must return 0');
  assert.equal(withIp.url, 'http://127.0.0.1:8080/?key=tk', 'url() must carry ip/port/key');
  assert.equal(withIp.again, -3, 'second start must return -3');
  assert.equal(withIp.stop, 0, 'stop must return 0');
  assert.equal(withIp.urlAfterStop, null, 'url() after stop must be null');
  console.log('PASS start codes (-1/-1/-2/0/-3/0) + GOT_IP-gated url()');
}

// 3. on() validation, last-wins, and the 403 / 404 / handler demo engine.
{
  const routing = evaluateScript(sandbox, `
    var __res = {};
    __res.onBad = lume.net.web.on('GET', 'bad', function(){});
    __res.onMissingHandler = lume.net.web.on('GET', '/x', null);
    __res.onFirst = lume.net.web.on('GET','/dup',function(){return {status:200,body:'FIRST'};});
    __res.onLast = lume.net.web.on('GET','/dup',function(req){
      return {status:201,headers:{'Content-Type':'text/plain'},
        body:req.path+'|'+req.query.k+'|'+req.body};
    });
    lume.net.web.start({token:'tk'});
    __res.forbidden = lume.net.web._request('GET','/dup').status;
    var nf = lume.net.web._request('GET','/missing',{queryRaw:'key=tk'});
    __res.notFound = nf.status;
    __res.has404 = nf.body.indexOf('404 Not Found') >= 0;
    var h = lume.net.web._request('GET','/dup',{queryRaw:'key=tk&k=v%20w'});
    __res.handler = h.status;
    __res.body = h.body;
    __res.hdr = h.headers['Content-Type'];
    var w = lume.net.web._request('GET','/',{queryRaw:'key=tk'});
    __res.welcome = w.status;
    __res.hasRoutes = w.body.indexOf('Registered routes:') >= 0;
    __res.hasDup = w.body.indexOf('GET /dup') >= 0;
  `, preset);
  assert.equal(routing.onBad, -1, 'path not starting with / must return -1');
  assert.equal(routing.onMissingHandler, -1, 'non-function handler must return -1');
  assert.equal(routing.onFirst, 0);
  assert.equal(routing.onLast, 0, 'last registration wins: on() must return 0');
  assert.equal(routing.forbidden, 403, 'request without a key must be 403');
  assert.equal(routing.notFound, 404, 'unmatched path must be 404');
  assert(routing.has404);
  assert.equal(routing.handler, 201, 'handler status must be honored');
  assert.equal(routing.body, '/dup|v w|', 'last-wins handler + decoded query');
  assert.equal(routing.hdr, 'text/plain');
  assert.equal(routing.welcome, 200, 'GET / without a route shows the welcome page');
  assert(routing.hasRoutes && routing.hasDup);
  console.log('PASS on() validation + last-wins + 403 / 404 / handler / welcome');
}

// 4. the actual app: GET / renders the config form, POST persists to kv.
{
  const page = evaluateScript(sandbox, SOURCE + `
    var __res = {};
    __res.started = lume.net.web.start({token:'change-this-token'});
    __res.url = lume.net.web.url();
    var p = lume.net.web._request('GET','/',{queryRaw:'key=change-this-token'});
    __res.status = p.status;
    __res.hasForm = p.body.indexOf('<form method="post" action="/api/config">') >= 0;
    __res.hasMode = p.body.indexOf('name="mode"') >= 0;
    __res.hasStart = p.body.indexOf('name="start"') >= 0;
  `, preset);
  assert.equal(page.started, 0, 'app token start must succeed under the scoped preset');
  assert(page.url.startsWith('http://127.0.0.1:8080/?key=change-this-token'), page.url);
  assert.equal(page.status, 200);
  assert(page.hasForm && page.hasMode && page.hasStart, 'GET / must render the config form');

  const save = evaluateScript(sandbox, SOURCE + `
    var __res = {};
    lume.net.web.start({token:'change-this-token'});
    var ok = lume.net.web._request('POST','/api/config',{
      queryRaw:'key=change-this-token', body:'mode=random&start=Q'});
    __res.status = ok.status;
    __res.body = ok.body;
    __res.mode = lume.storage.kv.get('card.mode');
    __res.start = lume.storage.kv.get('card.start');
    __res.bad = lume.net.web._request('POST','/api/config',{
      queryRaw:'key=change-this-token', body:'mode=bogus&start=Q'}).status;
    __res.noKey = lume.net.web._request('POST','/api/config',{
      body:'mode=random&start=Q'}).status;
  `, preset);
  assert.equal(save.status, 200);
  assert.equal(save.body, 'Saved: random / Q');
  assert.equal(save.mode, 'random', 'POST must persist card.mode');
  assert.equal(save.start, 'Q', 'POST must persist card.start');
  assert.equal(save.bad, 400, 'invalid mode must be rejected');
  assert.equal(save.noKey, 403, 'unauthenticated POST must be 403 before the handler');
  console.log('PASS app demo page (GET / form) + POST /api/config writes kv + 400/403 gates');
}

// 5. the app's own 500 ms poll reaches GOT_IP and renders the URL.
{
  const { s, error } = session(sandbox, SOURCE, { stubs: preset });
  await new Promise(resolve => setTimeout(resolve, 650));
  assert.equal(error(), null, `app poll threw: ${error() && error().stack}`);
  const texts = textAttrs(s);
  assert(texts.some(t => t === 'http://127.0.0.1:8080/?key=change-this-token'),
    `app did not render the web URL: ${JSON.stringify(texts)}`);
  s.destroy();
  console.log('PASS app 500 ms WiFi poll reaches GOT_IP and renders the web URL');
}

// 6. global defaults stay honest (protects voice_assistant's DEMO badge).
{
  assert.equal(sandbox.window.LUME_DEMO_PRESETS.voice_assistant, undefined,
    'no global voice_assistant preset may be injected');
  assert.equal(evaluateScript(sandbox, 'var __res={state:lume.net.status().state};').state, 0,
    'global net.status must stay DISCONNECTED');
  console.log('PASS honest global defaults (no seeded IP / no preset for other apps)');
}

// 7. registration metadata: square app, ASCII icon, Chinese cn field.
{
  const line = PAGE.split('\n').find(l => l.includes("['web_config'"));
  assert(line, 'web_config not registered in website/playground/page.js');
  const fields = line.match(/'((?:[^'\\]|\\.)*)'/g).map(s => s.slice(1, -1));
  assert.equal(fields[0], 'web_config');
  assert(/^[\x21-\x7E]+$/.test(fields[1]), 'icon must be ASCII: ' + fields[1]);
  assert(/[^\x00-\x7F]/.test(fields[3]), 'cn field must carry the Chinese title');
  assert.equal(fields[6], 'square', 'web_config must register as a square app');
  console.log('PASS registration metadata (square / ASCII icon / cn field)');
}

// 8. ASCII discipline on the app source and the new browser literals.
assert(!/[^\x00-\x7F]/.test(SOURCE), 'examples/web_config/app.js contains non-ASCII text');
for (const literal of ['http://', 'Forbidden', '404 Not Found']) {
  assert(RUNTIME.includes(literal), `runtime.js must carry ASCII literal ${literal}`);
}
console.log('PASS ASCII-only UI literals');
})().catch(error => { console.error(error); process.exitCode = 1; });
