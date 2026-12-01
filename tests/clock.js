/*
 * r271 host harness for examples/clock (analog dial + time-sync coverage gap).
 * Standalone CommonJS: node tests/clock.js
 *
 * Runs the real app through the firmware prelude host runner. Host evidence
 * only: the SNTP primitive and httpGet are stubs; real WiFi/RTC remain
 * deferred to board bring-up.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/clock/app.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS clock ' + name); }
function app(options) { return runApp(source, options); }
function primitives(messages) {
  return messages.reduce((n, m) => n + (m[0] === 'draw' ? 1 : m[0] === 'pathDraw' ? 1
    : m[0] === 'batch' ? m[2].length / 6 : 0), 0);
}

check('pure dial helpers and zero-padded digital time', () => {
  const s = app();
  const pjson = (deg) => JSON.parse(JSON.stringify(s.ctx.polar(0, 0, 10, deg)));
  assert.deepEqual(pjson(0), [0, -10]);
  assert.deepEqual(pjson(90), [10, 0]);
  assert.deepEqual(pjson(180), [0, 10]);
  assert.equal(s.ctx.pad2(3), '03');
  assert.equal(s.ctx.pad2(12), '12');
  vm.runInContext('todSig.set(3661)', s.ctx);
  assert.equal(s.ctx.digital(), '01:01:01');
  vm.runInContext('todSig.set(86399)', s.ctx);
  assert.equal(s.ctx.digital(), '23:59:59');
  assert.match(s.ctx.dateLine(), /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) [A-Z][a-z]{2} \d{1,2} \d{4}$/);
});

check('one canvas repaints once per tick within the draw budget and has no NaN', () => {
  const s = app();
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length, 1);
  const before = s.messages.length;
  vm.runInContext('todSig.set(12345)', s.ctx);
  const frame = s.messages.slice(before);
  const count = primitives(frame);
  assert.ok(count > 0 && count <= 240, 'dial primitive count ' + count);
  assert.ok(frame.some(m => m[0] === 'invalidate'), 'dirty rect published');
  assert.ok(!frame.some(m => JSON.stringify(m).includes('NaN')));
});

check('all three HTTP time sources parse valid bodies and reject junk', () => {
  const s = app();
  const sources = s.ctx.TIME_SOURCES;
  assert.equal(sources.length, 3);
  const a = sources[0].parse(JSON.stringify({ data: { t: '1700000000123' } }));
  assert.equal(a.ms, 1700000000123 + 480 * 60000);
  const b = sources[1].parse(JSON.stringify({ sysTime2: '2023-11-15 06:13:20' }));
  assert.equal(b.tz, 480);
  assert.ok(b.ms > 0);
  const c = sources[2].parse(JSON.stringify({ unixtime: 1700000000, utc_offset: '-05:00' }));
  assert.equal(c.tz, -300);
  assert.equal(c.ms, 1700000000000 - 300 * 60000);
  assert.equal(sources[0].parse('{"data":{}}'), null, 'missing timestamp is rejected');
  assert.equal(sources[1].parse('{"sysTime2":"junk"}'), null, 'bad date is rejected');
});

check('HTTP fallback walks sources, applies success and persists a source tz offset', () => {
  const sets = [];
  let calls = 0;
  const body = JSON.stringify({ unixtime: 1700000000, utc_offset: '-05:00' });
  const s = app({
    net: {
      status: () => ({ state: 3, ip: '10.0.0.2' }),
      httpGet: () => { calls++; return { status: 200, body }; },
    },
    kv: { get: () => null, set: (k, v) => { sets.push([k, v]); return 0; } },
  });
  assert.equal(calls, 3, 'two parsers reject the foreign body, third succeeds');
  assert.equal(s.ctx.tzMin, -300);
  assert.deepEqual(sets, [['clock.tzMin', -300]]);
  assert.ok(Number.isFinite(s.ctx.epochOffsetMs) && s.ctx.epochOffsetMs !== 0);
  assert.ok(s.ctx.nextSyncMs >= s.lume._nowMs() + 600000 - 5);
});

check('no IP defers retry; SNTP success skips HTTP entirely', () => {
  const offline = app({ net: { status: () => ({ state: 0, ip: null }) } });
  assert.equal(offline.ctx.epochOffsetMs, 0, 'device time left untouched');
  assert.ok(offline.ctx.nextSyncMs >= offline.lume._nowMs() + 30000 - 5);
  const snmp = 'lume._systemSetTimeNtp = function () { return 0; };\n' + source;
  let httpCalls = 0;
  const sntp = runApp(snmp, {
    net: { status: () => ({ state: 3, ip: '10.0.0.3' }),
      httpGet: () => { httpCalls++; return { status: 200, body: '{}' }; } },
  });
  assert.equal(httpCalls, 0, 'SNTP success skips the HTTP list');
  assert.equal(sntp.ctx.epochOffsetMs, 0, 'wall clock already corrected natively');
  assert.ok(sntp.ctx.nextSyncMs >= sntp.lume._nowMs() + 600000 - 5);
});

console.log('ALL CLOCK CASES PASSED (' + cases + ')');
