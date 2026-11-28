/*
 * Host harness for examples/ai_chat (r241 playground registration).
 *
 *   node tests/ai_chat.js
 *
 * Pins four things without a board:
 *   1. The real browser stub layer (website/playground/runtime.js) carries a
 *      lume.ai namespace with the same return-code semantics as the firmware
 *      contract exercised by tests/ai.js: no key -> -1, success parses the
 *      OpenAI-compatible body, non-200 -> -3, bad JSON / truncation -> -4,
 *      negative transport codes pass through unchanged.
 *   2. Every lume.* entry point examples/ai_chat/app.js calls exists in that
 *      same browser stub layer (run with the real firmware prelude).
 *   3. The scoped demo preset makes the actual app render a labelled
 *      "demo answer" instead of an NVS/WiFi provisioning error, while the
 *      global defaults stay honest (voice_assistant keeps its DEMO badge).
 *   4. UI string literals are ASCII-only (r64 red line).
 *
 * No firmware build, no network, no hardware metrics.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { prelude } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'examples/ai_chat/app.js'), 'utf8');
const RUNTIME = fs.readFileSync(path.join(ROOT, 'website/playground/runtime.js'), 'utf8');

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

// Evaluate an expression inside the real prelude + browser stub scope and
// return its JSON value through a Text node (the same trick as device_monitor).
function evaluate(sandbox, expression, stubs) {
  const { s, error } = session(sandbox,
    'Text({text:"RES=" + JSON.stringify(' + expression + ')});', { stubs });
  assert.equal(error(), null, `probe threw: ${error() && error().stack}`);
  const line = textAttrs(s).find(t => t.startsWith('RES='));
  assert(line !== undefined, `probe produced no result: ${JSON.stringify(textAttrs(s))}`);
  s.destroy();
  return JSON.parse(line.slice(4));
}

const sandbox = browserStub();
const preset = sandbox.window.LUME_DEMO_PRESETS.ai_chat;
assert(preset, 'LUME_DEMO_PRESETS.ai_chat missing from browser stub');

// 1. stub API existence.
{
  const paths = ['ai.setKey', 'ai.chat', 'storage.kv.get', 'storage.kv.set',
    'net.connect', 'net.status', 'theme.set', 'system.setInterval'];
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
  assert.equal(evaluate(sandbox, 'lume.net.GOT_IP'), 3, 'net.GOT_IP must be 3');
  s.destroy();
  console.log(`PASS stub API existence (${paths.length}/${paths.length} lume.* paths + GOT_IP)`);
}

// 2. no key -> -1, and setKey() persists a key through stub kv.
{
  const store = new Map();
  const stubs = { kv: {
    set: (k, v) => { assert.equal(k, 'ai_api_key'); store.set(k, v); return 0; },
    get: k => { assert.equal(k, 'ai_api_key'); return store.get(k) ?? null; },
  } };
  const chat = 'lume.ai.chat({messages:[{role:"user",content:"hi"}]})';
  assert.equal(evaluate(sandbox, chat, stubs), -1, 'chat without a key must return -1');
  assert.equal(evaluate(sandbox, 'lume.ai.setKey("test-placeholder")', stubs), 0);
  assert.equal(store.get('ai_api_key'), 'test-placeholder');
  assert.equal(evaluate(sandbox, 'lume.ai.setKey(42)', stubs), -1, 'non-string key must return -1');
  console.log('PASS no-key -1 / setKey stores ai_api_key / invalid key -1');
}

// 3. success: parse body and construct the request exactly like tests/ai.js.
{
  const requests = [];
  const stubs = {
    kv: { get: () => 'test-placeholder', set: () => 0 },
    net: { httpRequest: r => {
      requests.push(r);
      return { status: 200, body: JSON.stringify({ choices: [
        { message: { content: 'hello' }, finish_reason: 'stop' },
      ], usage: { total_tokens: 2 } }), truncated: false };
    } },
  };
  const result = evaluate(sandbox,
    'lume.ai.chat({messages:[{role:"user",content:"hi"}],maxTokens:12,temperature:0.7})', stubs);
  assert.deepEqual(result, { content: 'hello', usage: { total_tokens: 2 }, finishReason: 'stop' });
  const r = requests[0];
  assert.equal(r.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(r.method, 'POST');
  assert.equal(r.headers.Authorization, 'Bearer test-placeholder');
  assert.equal(r.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(r.body), { model: 'deepseek-flash',
    messages: [{ role: 'user', content: 'hi' }], stream: false,
    max_tokens: 12, temperature: 0.7 });
  console.log('PASS success parse + request construction (model/stream/max_tokens/temperature)');
}

// 4-6. transport failures, malformed bodies and truncation.
{
  const base = { kv: { get: () => 'k', set: () => 0 } };
  const chat = 'lume.ai.chat({messages:[{role:"user",content:"x"}]})';
  const withHttp = response => ({ ...base, net: { httpRequest: () => response } });
  assert.equal(evaluate(sandbox, chat,
    withHttp({ status: 401, body: '{}', truncated: false })), -3, 'non-200 must be -3');
  assert.equal(evaluate(sandbox, chat, withHttp(-5)), -5, 'negative transport code must pass through');
  assert.equal(evaluate(sandbox, chat,
    withHttp({ status: 200, body: '{bad', truncated: false })), -4, 'bad JSON must be -4');
  assert.equal(evaluate(sandbox, chat,
    withHttp({ status: 200, body: '{}', truncated: true })), -4, 'truncated response must be -4');
  assert.equal(evaluate(sandbox, chat,
    withHttp({ status: 200, body: '{"choices":[]}', truncated: false })), -4, 'empty choices must be -4');
  console.log('PASS -3 / -5 passthrough / -4 bad JSON / -4 truncated / -4 empty choices');
}

// 7. default httpRequest demo reply: the app shows a labelled ASCII answer.
{
  const { s, error } = session(sandbox, SOURCE, { stubs: preset });
  assert.equal(error(), null, `app threw in browser stub: ${error() && error().stack}`);
  const before = textAttrs(s);
  assert(before.includes('Ready'), 'demo preset did not clear the NVS provisioning message');
  const pressIds = s.messages.filter(m => m[0] === 'press').map(m => m[1]);
  assert.equal(pressIds.length, 2, `expected 2 pressable nodes, got ${pressIds.length}`);
  for (const id of pressIds) s.press(id);
  assert.equal(error(), null, `press dispatch threw: ${error() && error().stack}`);
  const after = textAttrs(s);
  const demo = after.find(t => t.startsWith('demo answer: '));
  assert(demo, `no labelled demo answer in rendered text: ${JSON.stringify(after)}`);
  assert(demo.includes('Summarize what an ESP32-S3 can do in two sentences.'),
    'demo answer did not echo the user prompt');
  assert(after.includes('Done'), 'app did not transition to Done');
  s.destroy();
  console.log('PASS app demo reply (labelled "demo answer" + echoed prompt, Done state)');
}

// 8. global defaults stay honest (protects voice_assistant's DEMO badge).
{
  assert.equal(evaluate(sandbox, "lume.storage.kv.get('ai_api_key')"), null,
    'global kv must not seed an API key');
  assert.equal(evaluate(sandbox, 'lume.net.status().state'), 0,
    'global net.status must stay DISCONNECTED');
  console.log('PASS honest global defaults (no seeded key / no fake IP)');
}

// 9. ASCII discipline on the app source and the new demo literals.
assert(!/[^\x00-\x7F]/.test(SOURCE), 'examples/ai_chat/app.js contains non-ASCII text');
assert(RUNTIME.includes("'demo answer: '"), 'runtime.js must carry the ASCII demo-reply prefix');
console.log('PASS ASCII-only UI literals');
