/* r343 host harness for lume.storage.prefs: typed preference wrapper over
 * lume.storage.kv (pure JS in runtime/shell.js, zero C / firmware changes).
 * Standalone CommonJS.
 *
 *   node tests/r343_storage_prefs.js
 *
 * Injects a minimal in-memory KV stub via prelude_runner's options.kv without
 * altering tests/lib/prelude_runner.js semantics. Mirrors lume_kv.c limits:
 * key <= 15 UTF-8 bytes, value < 4000 UTF-8 bytes, no embedded NUL, idempotent
 * remove (0 on missing key). */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const shell = fs.readFileSync(path.join(ROOT, 'runtime/shell.js'), 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS r343_storage_prefs ' + name); }

/* Minimal NVS-like in-memory KV stub matching lume_kv.c error contract:
 *   0 ok, -1 invalid key/value, -2 driver error, -3 unavailable. */
function makeKvStub(opts) {
  opts = opts || {};
  const map = new Map();
  let ready = opts.ready !== undefined ? opts.ready : true;
  let forceErr = opts.forceErr || 0;
  function badKey(k) {
    if (typeof k !== 'string' || k.length === 0) return true;
    if (k.includes('\0')) return true;
    return Buffer.byteLength(k, 'utf8') > 15;
  }
  const kv = {
    set(k, v) {
      if (!ready) return -3;
      if (forceErr) return forceErr;
      if (badKey(k)) return -1;
      if (typeof v === 'string') {
        if (v.includes('\0') || Buffer.byteLength(v, 'utf8') >= 4000) return -1;
        map.set(k, v);
        return 0;
      }
      if (typeof v === 'boolean') { map.set(k, v); return 0; }
      if (typeof v === 'number') { map.set(k, v | 0); return 0; }
      return -1;
    },
    get(k) {
      if (!ready) return -3;
      if (forceErr) return forceErr;
      if (badKey(k)) return -1;
      return map.has(k) ? map.get(k) : null;
    },
    remove(k) {
      if (!ready) return -3;
      if (forceErr) return forceErr;
      if (badKey(k)) return -1;
      map.delete(k);
      return 0; /* idempotent, matches lume_kv.c:330-331 */
    },
    keys() {
      if (!ready) return -3;
      if (forceErr) return forceErr;
      /* Deliberately return keys in reverse insertion order to verify prefs.keys() sorts. */
      return [...map.keys()].reverse();
    },
    clear() {
      if (!ready) return -3;
      if (forceErr) return forceErr;
      map.clear();
      return 0;
    },
  };
  return {
    kv,
    map,
    setReady(v) { ready = v; },
    setForceErr(v) { forceErr = v; },
  };
}

function boot(kvObj, extraScript) {
  const stub = kvObj || makeKvStub();
  const s = runApp(shell + '\n' + (extraScript || ''), { kv: stub.kv || stub });
  return { s, stub };
}

check('lume.storage.prefs exists and exposes all 10 functions', () => {
  const { s } = boot();
  const fns = [
    'getString', 'getNumber', 'getBool',
    'setString', 'setNumber', 'setBool',
    'getJSON', 'setJSON', 'remove', 'keys',
  ];
  assert.equal(vm.runInContext('typeof lume.storage.prefs', s.ctx), 'object');
  for (const name of fns) {
    assert.equal(
      vm.runInContext('typeof lume.storage.prefs.' + name, s.ctx),
      'function',
      'lume.storage.prefs.' + name + ' must be a function'
    );
  }
  assert.equal(
    vm.runInContext('Object.keys(lume.storage.prefs).length', s.ctx),
    10,
    'exactly 10 public methods'
  );
});

check('round-trip for string, number (0/neg/float/large), bool, and JSON (obj/arr/nested)', () => {
  const { s, stub } = boot();
  vm.runInContext(`
    var P = lume.storage.prefs;
    globalThis.r = {
      rcStr1: P.setString('name', 'lume-os'),
      str1: P.getString('name', 'fallback'),
      rcStrEmpty: P.setString('empty', ''),
      strEmpty: P.getString('empty', 'nonempty'),
      rcZero: P.setNumber('n0', 0),
      nZero: P.getNumber('n0', 99),
      rcNeg: P.setNumber('nneg', -42),
      nNeg: P.getNumber('nneg', 1),
      rcFloat: P.setNumber('nfl', 3.14159),
      nFloat: P.getNumber('nfl', 0),
      rcNegFloat: P.setNumber('nnfl', -0.0025),
      nNegFloat: P.getNumber('nnfl', 1),
      rcBig: P.setNumber('nbig', 9007199254740991),
      nBig: P.getNumber('nbig', 0),
      rcB1: P.setBool('bt', true),
      b1: P.getBool('bt', false),
      rcB0: P.setBool('bf', false),
      b0: P.getBool('bf', true),
      rcObj: P.setJSON('obj', { mode: 'dark', level: 3, nested: { tags: ['a', 'b'], ok: true } }),
      obj: P.getJSON('obj', {}),
      rcArr: P.setJSON('arr', [1, 'two', { three: 3 }]),
      arr: P.getJSON('arr', [])
    };
  `, s.ctx);
  const r = s.ctx.r;
  assert.equal(r.rcStr1, 0);
  assert.equal(r.str1, 'lume-os');
  assert.equal(r.rcStrEmpty, 0);
  assert.equal(r.strEmpty, '');
  assert.equal(r.rcZero, 0);
  assert.equal(r.nZero, 0);
  assert.equal(r.rcNeg, 0);
  assert.equal(r.nNeg, -42);
  assert.equal(r.rcFloat, 0);
  assert.equal(r.nFloat, 3.14159);
  assert.equal(r.rcNegFloat, 0);
  assert.equal(r.nNegFloat, -0.0025);
  assert.equal(r.rcBig, 0);
  assert.equal(r.nBig, 9007199254740991);
  assert.equal(r.rcB1, 0);
  assert.equal(r.b1, true);
  assert.equal(r.rcB0, 0);
  assert.equal(r.b0, false);
  /* Verify canonical bool encoding in raw KV ("1"/"0") */
  assert.equal(stub.map.get('p:bt'), '1');
  assert.equal(stub.map.get('p:bf'), '0');
  /* Also verify "true"/"false" strings are accepted by getBool */
  stub.map.set('p:bt2', 'true');
  stub.map.set('p:bf2', 'false');
  assert.equal(vm.runInContext("lume.storage.prefs.getBool('bt2', false)", s.ctx), true);
  assert.equal(vm.runInContext("lume.storage.prefs.getBool('bf2', true)", s.ctx), false);
  assert.equal(r.rcObj, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(r.obj)), { mode: 'dark', level: 3, nested: { tags: ['a', 'b'], ok: true } });
  assert.equal(r.rcArr, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(r.arr)), [1, 'two', { three: 3 }]);
});

check('missing keys return fallback; written values override fallback', () => {
  const { s } = boot();
  vm.runInContext(`
    var P = lume.storage.prefs;
    globalThis.d = {
      s0: P.getString('missing', 'def-str'),
      n0: P.getNumber('missing', 123),
      b0: P.getBool('missing', true),
      o0: P.getJSON('missing', { a: 1 }),
      a0: P.getJSON('missing', [7])
    };
    P.setString('k1', 'written');
    P.setNumber('k2', 0);
    P.setBool('k3', false);
    P.setJSON('k4', { a: 2 });
    globalThis.w = {
      s1: P.getString('k1', 'def-str'),
      n1: P.getNumber('k2', 123),
      b1: P.getBool('k3', true),
      o1: P.getJSON('k4', { a: 1 })
    };
  `, s.ctx);
  assert.equal(s.ctx.d.s0, 'def-str');
  assert.equal(s.ctx.d.n0, 123);
  assert.equal(s.ctx.d.b0, true);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.d.o0)), { a: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.d.a0)), [7]);
  assert.equal(s.ctx.w.s1, 'written');
  assert.equal(s.ctx.w.n1, 0);
  assert.equal(s.ctx.w.b1, false);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.w.o1)), { a: 2 });
});

check('corrupt data and KV failure degrade to fallback without throwing', () => {
  const stub = makeKvStub();
  stub.map.set('p:num_abc', 'abc');
  stub.map.set('p:num_empty', '');
  stub.map.set('p:num_space', '   ');
  stub.map.set('p:num_inf', 'Infinity');
  stub.map.set('p:num_nan', 'NaN');
  stub.map.set('p:json_bad', '{bad');
  stub.map.set('p:json_null', 'null');
  stub.map.set('p:json_arr', '[1,2]');
  stub.map.set('p:json_obj', '{"x":1}');
  stub.map.set('p:bool_bad', 'maybe');
  stub.map.set('p:bool_num', '2');
  stub.map.set('p:bool_case', 'TRUE');
  const { s } = boot(stub);

  vm.runInContext(`
    var P = lume.storage.prefs;
    globalThis.c = {
      n1: P.getNumber('num_abc', 77),
      n2: P.getNumber('num_empty', 78),
      n3: P.getNumber('num_space', 79),
      n4: P.getNumber('num_inf', 80),
      n5: P.getNumber('num_nan', 81),
      j1: P.getJSON('json_bad', { ok: false }),
      j2: P.getJSON('json_null', { ok: false }),
      j3: P.getJSON('json_arr', { ok: false }),
      j4: P.getJSON('json_obj', [9]),
      b1: P.getBool('bool_bad', true),
      b2: P.getBool('bool_num', false),
      b3: P.getBool('bool_case', true)
    };
  `, s.ctx);
  assert.equal(s.ctx.c.n1, 77);
  assert.equal(s.ctx.c.n2, 78);
  assert.equal(s.ctx.c.n3, 79);
  assert.equal(s.ctx.c.n4, 80);
  assert.equal(s.ctx.c.n5, 81);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.c.j1)), { ok: false });
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.c.j2)), { ok: false });
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.c.j3)), { ok: false });
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.c.j4)), [9]);
  assert.equal(s.ctx.c.b1, true);
  assert.equal(s.ctx.c.b2, false);
  assert.equal(s.ctx.c.b3, true);

  /* Underlying KV unavailable (-3) and throwing stub must never throw */
  stub.setReady(false);
  assert.equal(vm.runInContext("lume.storage.prefs.getString('num_abc', 'fb')", s.ctx), 'fb');
  assert.equal(vm.runInContext("lume.storage.prefs.setString('k', 'v')", s.ctx), -3);
  assert.equal(vm.runInContext("lume.storage.prefs.remove('k')", s.ctx), -3);
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('lume.storage.prefs.keys()', s.ctx))), []);

  const { s: st } = boot({
    set() { throw new Error('boom'); },
    get() { throw new Error('boom'); },
    remove() { throw new Error('boom'); },
    keys() { throw new Error('boom'); },
    clear() { throw new Error('boom'); },
  });
  assert.equal(vm.runInContext("lume.storage.prefs.getString('a', 'safe')", st.ctx), 'safe');
  assert.equal(vm.runInContext("lume.storage.prefs.setString('a', 'v')", st.ctx), -2);
  assert.equal(vm.runInContext("lume.storage.prefs.remove('a')", st.ctx), -2);
  assert.deepEqual(JSON.parse(JSON.stringify(vm.runInContext('lume.storage.prefs.keys()', st.ctx))), []);
});

check('invalid values and keys return negative error, never throw, and preserve original data', () => {
  const { s } = boot();
  vm.runInContext(`
    var P = lume.storage.prefs;
    P.setNumber('n', 42);
    P.setJSON('j', { keep: 1 });
    P.setString('s', 'orig');
    P.setBool('b', true);
    var cyc = {};
    cyc.self = cyc;
    var badToJson = { toJSON: function () { throw new Error('toJSON boom'); } };
    var big = '';
    for (var i = 0; i < 4000; i++) big += 'x';

    globalThis.inv = {
      nanRc: P.setNumber('n', NaN),
      infRc: P.setNumber('n', Infinity),
      ninfRc: P.setNumber('n', -Infinity),
      strNumRc: P.setNumber('n', '12'),
      nAfter: P.getNumber('n', -1),

      undefJsonRc: P.setJSON('j', undefined),
      fnJsonRc: P.setJSON('j', function () {}),
      cycJsonRc: P.setJSON('j', cyc),
      throwJsonRc: P.setJSON('j', badToJson),
      bigJsonRc: P.setJSON('j', { pad: big }),
      jAfter: P.getJSON('j', {}),

      badStrType: P.setString('s', 123),
      bigStr: P.setString('s', big),
      nulStr: P.setString('s', 'a\\0b'),
      sAfter: P.getString('s', 'lost'),

      badBoolType: P.setBool('b', '1'),
      bAfter: P.getBool('b', false),

      emptyKeySet: P.setString('', 'v'),
      emptyKeyGet: P.getString('', 'fb'),
      longKeySet: P.setString('12345678901234', 'v'), /* 14 chars -> p:+14 = 16 > 15 */
      maxKeySet: P.setString('1234567890123', 'ok'),  /* 13 chars -> p:+13 = 15 == 15 */
      maxKeyGet: P.getString('1234567890123', 'fb'),
      nulKeySet: P.setString('a\\0b', 'v'),
      nonStrKeySet: P.setString(123, 'v'),
      nonStrKeyGet: P.getString(123, 'fb')
    };
  `, s.ctx);
  const inv = s.ctx.inv;
  assert.ok(inv.nanRc < 0);
  assert.ok(inv.infRc < 0);
  assert.ok(inv.ninfRc < 0);
  assert.ok(inv.strNumRc < 0);
  assert.equal(inv.nAfter, 42, 'original number preserved');

  assert.ok(inv.undefJsonRc < 0);
  assert.ok(inv.fnJsonRc < 0);
  assert.ok(inv.cycJsonRc < 0);
  assert.ok(inv.throwJsonRc < 0);
  assert.ok(inv.bigJsonRc < 0);
  assert.deepEqual(JSON.parse(JSON.stringify(inv.jAfter)), { keep: 1 }, 'original JSON preserved');

  assert.ok(inv.badStrType < 0);
  assert.ok(inv.bigStr < 0);
  assert.ok(inv.nulStr < 0);
  assert.equal(inv.sAfter, 'orig', 'original string preserved');

  assert.ok(inv.badBoolType < 0);
  assert.equal(inv.bAfter, true, 'original bool preserved');

  assert.equal(inv.emptyKeySet, -1);
  assert.equal(inv.emptyKeyGet, 'fb');
  assert.equal(inv.longKeySet, -1);
  assert.equal(inv.maxKeySet, 0);
  assert.equal(inv.maxKeyGet, 'ok');
  assert.equal(inv.nulKeySet, -1);
  assert.equal(inv.nonStrKeySet, -1);
  assert.equal(inv.nonStrKeyGet, 'fb');
});

check('prefix isolation from raw kv and sorted keys() with prefix filter', () => {
  const { s } = boot();
  vm.runInContext(`
    var KV = lume.storage.kv;
    var P = lume.storage.prefs;
    KV.set('theme', 'raw-theme');
    KV.set('ai_api_key', 'secret');
    KV.set('x:other', '1');
    P.setString('z_last', '1');
    P.setString('a_two', '2');
    P.setString('a_one', '3');
    P.setString('theme', 'pref-theme');
    P.setString('b_mid', '4');

    globalThis.iso = {
      rawKeys: KV.keys(),
      rawTheme: KV.get('theme'),
      prefTheme: P.getString('theme', 'fb'),
      allPrefs: P.keys(),
      aPrefs: P.keys('a_'),
      nonePrefs: P.keys('missing_'),
      badPfx: P.keys(123)
    };
  `, s.ctx);
  const iso = s.ctx.iso;
  const rawKeys = JSON.parse(JSON.stringify(iso.rawKeys));
  assert.ok(rawKeys.includes('p:theme'), 'prefs writes under p: prefix');
  assert.ok(rawKeys.includes('theme'), 'raw kv bare key untouched');
  assert.ok(!rawKeys.includes('z_last'), 'prefs key does not appear bare in kv.keys()');
  assert.equal(iso.rawTheme, 'raw-theme', 'raw kv value isolated from prefs');
  assert.equal(iso.prefTheme, 'pref-theme', 'prefs value isolated from raw kv');
  assert.deepEqual(
    JSON.parse(JSON.stringify(iso.allPrefs)),
    ['a_one', 'a_two', 'b_mid', 'theme', 'z_last'],
    'prefs.keys() strips p:, excludes non-prefs keys, and is lexicographically sorted'
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(iso.aPrefs)),
    ['a_one', 'a_two'],
    'prefs.keys(prefix) filters and stays sorted'
  );
  assert.deepEqual(JSON.parse(JSON.stringify(iso.nonePrefs)), []);
  assert.deepEqual(JSON.parse(JSON.stringify(iso.badPfx)), []);
});

check('remove() restores fallback and repeated remove() is idempotent (returns 0)', () => {
  const { s, stub } = boot();
  vm.runInContext(`
    var P = lume.storage.prefs;
    P.setString('k', 'hello');
    globalThis.rem = {
      before: P.getString('k', 'fb'),
      rc1: P.remove('k'),
      after: P.getString('k', 'fb'),
      rc2: P.remove('k'),
      rcNever: P.remove('never_set'),
      keysAfter: P.keys()
    };
  `, s.ctx);
  assert.equal(s.ctx.rem.before, 'hello');
  assert.equal(s.ctx.rem.rc1, 0);
  assert.equal(s.ctx.rem.after, 'fb');
  assert.equal(s.ctx.rem.rc2, 0, 'repeated remove is idempotent (matches lume_kv.c:330-331)');
  assert.equal(s.ctx.rem.rcNever, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(s.ctx.rem.keysAfter)), []);
  stub.setForceErr(-2);
  assert.equal(vm.runInContext("lume.storage.prefs.remove('k')", s.ctx), -2);
});

check('registry non-regression: lume.storage.kv and lume.storage.Fs remain in .d.ts, prelude, and runtime', () => {
  const dts = fs.readFileSync(path.join(ROOT, 'runtime/types/lume.d.ts'), 'utf8');
  const preludeSrc = fs.readFileSync(
    path.join(ROOT, 'firmware/components/lume-engine/prelude/prelude.js'), 'utf8'
  );
  assert.ok(dts.includes('declare namespace lume.storage.kv {'), '.d.ts keeps lume.storage.kv');
  assert.ok(dts.includes('declare namespace lume.storage.Fs {'), '.d.ts keeps lume.storage.Fs');
  assert.ok(dts.includes('declare namespace lume.storage.prefs {'), '.d.ts declares lume.storage.prefs');
  for (const fn of ['function set(', 'function get(', 'function remove(', 'function keys(', 'function clear(']) {
    assert.ok(dts.includes(fn), '.d.ts keeps kv ' + fn);
  }
  for (const fn of ['function mounted(', 'function write(', 'function read(', 'function list(', 'function exists(']) {
    assert.ok(dts.includes(fn), '.d.ts keeps Fs ' + fn);
  }
  assert.ok(preludeSrc.includes('lume.storage.kv.set'), 'prelude still binds lume.storage.kv');
  assert.ok(preludeSrc.includes('lume.storage.Fs'), 'prelude still aliases lume.storage.Fs');

  const { s } = boot();
  for (const fn of ['set', 'get', 'remove', 'keys', 'clear']) {
    assert.equal(vm.runInContext('typeof lume.storage.kv.' + fn, s.ctx), 'function');
  }
  for (const fn of ['mounted', 'write', 'read', 'remove', 'mkdir', 'list', 'exists']) {
    assert.equal(vm.runInContext('typeof lume.storage.Fs.' + fn, s.ctx), 'function');
  }
});

check('consumer app examples/prefs_demo: cycle, same-tick readback, reset, and missing-prefs guard', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'examples/prefs_demo/app.js'), 'utf8');
  assert.ok(!/[^\x00-\x7F]/.test(appSrc), 'prefs_demo must be pure ASCII');
  const body = appSrc.replace(/^\s*import\s+['"][^'"]+['"];\s*\n/, '');

  /* Normal mode with in-memory KV stub */
  const stub = makeKvStub();
  const s = runApp(shell + '\n' + body, { kv: stub.kv });
  assert.equal(s.ctx.prefsDemo.available, true);
  assert.equal(s.ctx.prefsDemo.str(), '(default)');
  assert.equal(s.ctx.prefsDemo.num(), '(default)');
  assert.equal(s.ctx.prefsDemo.bool(), '(default)');
  assert.equal(s.ctx.prefsDemo.rc(), 'rc 0');

  /* Press CYCLE twice and verify same-tick write + readback */
  s.press(s.ctx.prefsDemo.cycleBtn);
  assert.equal(s.ctx.prefsDemo.str(), 'alpha');
  assert.equal(s.ctx.prefsDemo.num(), '1');
  assert.equal(s.ctx.prefsDemo.bool(), 'true');
  assert.equal(s.ctx.prefsDemo.rc(), 'rc 0');

  s.press(s.ctx.prefsDemo.cycleBtn);
  assert.equal(s.ctx.prefsDemo.str(), 'beta');
  assert.equal(s.ctx.prefsDemo.num(), '2');
  assert.equal(s.ctx.prefsDemo.bool(), 'false');
  assert.equal(s.ctx.prefsDemo.rc(), 'rc 0');

  /* Press RESET and verify fallback */
  s.press(s.ctx.prefsDemo.resetBtn);
  assert.equal(s.ctx.prefsDemo.str(), '(default)');
  assert.equal(s.ctx.prefsDemo.num(), '(default)');
  assert.equal(s.ctx.prefsDemo.bool(), '(default)');
  assert.equal(s.ctx.prefsDemo.rc(), 'rc 0');

  /* Guard mode without shell/prefs: renders 'prefs n/a' and does not throw */
  const sGuard = runApp(body);
  assert.equal(sGuard.ctx.prefsDemo.available, false);
  const texts = sGuard.messages.filter(m => m[0] === 'attr' && m[2] === 0).map(m => m[3]);
  assert.ok(texts.includes('PREFS DEMO'), 'title still rendered in guard mode');
  assert.ok(texts.includes('prefs n/a'), 'guard renders prefs n/a');
  sGuard.press(sGuard.ctx.prefsDemo.cycleBtn);
  assert.equal(sGuard.ctx.prefsDemo.rc(), 'rc -3');
});

console.log('PASS ' + cases + ' r343 storage.prefs cases');
