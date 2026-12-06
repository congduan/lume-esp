// r335 host harness for native DEFLATE compression:
//   lume.compress.deflate(src, out, level?, format?)
//
// Verifies the contract across:
//   1) Real firmware C source (firmware/components/lume-compress/lume_compress.c
//      which includes vendored miniz 3.1.0 miniz_tinfl.c + miniz_tdef.c)
//      compiled with QuickJS-NG via buildHostBinary() + createScratchDir();
//   2) Cross-verification against independent Node node:zlib inflateRawSync /
//      inflateSync (both raw RFC 1951 and zlib RFC 1950);
//   3) Browser playground stub (website/playground/runtime.js -> -3);
//   4) Host prelude stub (tests/lib/prelude_runner.js -> -3) and consumer app
//      examples/compress_roundtrip/app.js (injected real zlib, -3 stub, and
//      missing-function guard).
'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const { runApp } = require('./lib/prelude_runner');
const { buildHostBinary, createScratchDir } = require('./lib/qjs_host_build');

const root = path.resolve(__dirname, '..');

function check(name, fn) {
  fn();
  console.log('PASS ' + name);
}

// --- Part A: Real firmware C (lume_compress.c + miniz_tdef.c + QuickJS-NG) ---
const nativeScript = `
(function () {
  function fail(msg) { throw new Error('native: ' + msg); }
  function ok(cond, msg) { if (!cond) fail(msg); }
  function eq(a, b, msg) { if (a !== b) fail(msg + ' (got ' + a + ', expected ' + b + ')'); }

  function bytesEq(a, alen, b, blen) {
    if (alen !== blen) return false;
    for (var i = 0; i < alen; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  function toHex(u8, len) {
    var s = '';
    for (var i = 0; i < len; i++) {
      var h = u8[i].toString(16);
      s += (h.length < 2 ? '0' : '') + h;
    }
    return s;
  }

  function makeRandom(n, seed) {
    var out = new Uint8Array(n);
    var x = seed >>> 0;
    for (var i = 0; i < n; i++) {
      x = ((x * 1664525) + 1013904223) >>> 0;
      out[i] = (x >>> 24) & 0xff;
    }
    return out;
  }

  function makeRepetitiveText(n) {
    var out = new Uint8Array(n);
    var pat = 'Lume DEFLATE round-trip telemetry record temp=24.5C bat=96% status=OK\\n';
    for (var i = 0; i < n; i++) out[i] = pat.charCodeAt(i % pat.length) & 0x7f;
    return out;
  }

  function makeRle(n) {
    var out = new Uint8Array(n);
    out.fill(0x41);
    return out;
  }

  // 0. Surface check
  ok(lume && typeof lume.compress === 'object', 'lume.compress exists');
  eq(typeof lume.compress.inflate, 'function', 'inflate is function');
  eq(typeof lume.compress.deflate, 'function', 'deflate is function');

  // 1. Round-trip across empty, 1B, repetitive 2KB, RLE 32KB, random 4KB & 64KB
  //    in both raw (RFC 1951) and zlib (RFC 1950) formats, across levels 0/1/6/9.
  var inputs = [
    { name: 'empty', data: new Uint8Array(0) },
    { name: 'one',   data: new Uint8Array([0x5A]) },
    { name: 'rep2k', data: makeRepetitiveText(2048) },
    { name: 'rle32k', data: makeRle(32768) },
    { name: 'rand4k', data: makeRandom(4096, 0x12345678) },
    { name: 'rand64k', data: makeRandom(65536, 0xCAFEBABE) }
  ];
  var levels = [0, 1, 6, 9];
  var formats = ['raw', 'zlib'];
  var deflBuf = new Uint8Array(70000);
  var inflBuf = new Uint8Array(70000);

  for (var ii = 0; ii < inputs.length; ii++) {
    var inp = inputs[ii];
    for (var fi = 0; fi < formats.length; fi++) {
      var fmt = formats[fi];
      for (var li = 0; li < levels.length; li++) {
        var lv = levels[li];
        var dlen = lume.compress.deflate(inp.data, deflBuf, lv, fmt);
        ok(dlen > 0, inp.name + ' ' + fmt + ' L' + lv + ' dlen > 0 (got ' + dlen + ')');
        if (fmt === 'zlib') {
          ok(dlen >= 6, 'zlib wrapper >= 6 bytes');
          eq(deflBuf[0] & 0x0f, 8, 'zlib CM=8');
          eq(((deflBuf[0] << 8) | deflBuf[1]) % 31, 0, 'zlib FCHECK mod 31 == 0');
        }
        var ilen = lume.compress.inflate(deflBuf.subarray(0, dlen), inflBuf, fmt);
        eq(ilen, inp.data.length, inp.name + ' ' + fmt + ' L' + lv + ' inflate len');
        ok(bytesEq(inflBuf, ilen, inp.data, inp.data.length),
          inp.name + ' ' + fmt + ' L' + lv + ' byte-exact round-trip');
      }
    }
  }
  // Default args (level omitted -> 6, format omitted -> raw)
  var rep2k = inputs[2].data;
  var defDefault = new Uint8Array(4096);
  var defExplicit = new Uint8Array(4096);
  var nDef = lume.compress.deflate(rep2k, defDefault);
  var nExp = lume.compress.deflate(rep2k, defExplicit, 6, 'raw');
  eq(nDef, nExp, 'default args match (6, raw) length');
  ok(bytesEq(defDefault, nDef, defExplicit, nExp), 'default args match (6, raw) bytes');
  // null/undefined explicit defaults
  var nNull = lume.compress.deflate(rep2k, defDefault, null, null);
  eq(nNull, nExp, 'null args match (6, raw) length');
  var nUndef = lume.compress.deflate(rep2k, defDefault, undefined, undefined);
  eq(nUndef, nExp, 'undefined args match (6, raw) length');
  print('PASS native round-trip: empty / 1B / rep2k / rle32k / rand4k / rand64k x L0,1,6,9 x raw+zlib');

  // 2. Compressibility & level 0 vs 9 monotonicity
  var lenL0 = lume.compress.deflate(rep2k, deflBuf, 0, 'raw');
  var lenL1 = lume.compress.deflate(rep2k, deflBuf, 1, 'raw');
  var lenL6 = lume.compress.deflate(rep2k, deflBuf, 6, 'raw');
  var lenL9 = lume.compress.deflate(rep2k, deflBuf, 9, 'raw');
  ok(lenL0 > rep2k.length, 'L0 stored block expands slightly (' + lenL0 + ' > ' + rep2k.length + ')');
  ok(lenL1 < rep2k.length, 'L1 compresses rep2k (' + lenL1 + ' < ' + rep2k.length + ')');
  ok(lenL6 < rep2k.length, 'L6 compresses rep2k (' + lenL6 + ' < ' + rep2k.length + ')');
  ok(lenL9 < rep2k.length, 'L9 compresses rep2k (' + lenL9 + ' < ' + rep2k.length + ')');
  ok(lenL9 <= lenL0, 'L9 <= L0 (' + lenL9 + ' <= ' + lenL0 + ')');

  // Richer semi-repetitive text (4KB) to exercise probe depth across levels 0/1/6/9
  var rich = new Uint8Array(4096);
  var words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet'];
  var pos = 0, wIdx = 0;
  while (pos < rich.length) {
    var chunk = words[wIdx % words.length] + ':' + ((wIdx * 17) % 97) + '-' + words[(wIdx * 3) % words.length] + ';';
    for (var ci = 0; ci < chunk.length && pos < rich.length; ci++) rich[pos++] = chunk.charCodeAt(ci);
    wIdx++;
  }
  var rL0 = lume.compress.deflate(rich, deflBuf, 0, 'raw');
  var rL1 = lume.compress.deflate(rich, deflBuf, 1, 'raw');
  var rL6 = lume.compress.deflate(rich, deflBuf, 6, 'raw');
  var rL9 = lume.compress.deflate(rich, deflBuf, 9, 'raw');
  ok(rL9 <= rL6 && rL6 <= rL1 && rL1 < rL0,
    'rich 4KB monotonic: L9=' + rL9 + ' <= L6=' + rL6 + ' <= L1=' + rL1 + ' < L0=' + rL0);
  print('PASS native compressibility: rep2k L0=' + lenL0 + ' L1=' + lenL1 + ' L6=' + lenL6 + ' L9=' + lenL9 +
        '; rich4k L0=' + rL0 + ' L1=' + rL1 + ' L6=' + rL6 + ' L9=' + rL9);

  // 3. Determinism: identical input + level + format -> byte-identical output
  var runA = new Uint8Array(8192);
  var runB = new Uint8Array(8192);
  for (var di = 0; di < levels.length; di++) {
    var dlv = levels[di];
    for (var dfi = 0; dfi < formats.length; dfi++) {
      var dfmt = formats[dfi];
      runA.fill(0x11);
      runB.fill(0x22);
      var la = lume.compress.deflate(rich, runA, dlv, dfmt);
      var lb = lume.compress.deflate(rich, runB, dlv, dfmt);
      eq(la, lb, 'determinism len L' + dlv + ' ' + dfmt);
      ok(bytesEq(runA, la, runB, lb), 'determinism bytes L' + dlv + ' ' + dfmt);
    }
  }
  print('PASS native determinism: repeated calls byte-identical across L0,1,6,9 x raw+zlib');

  // 4. out too small -> -3 without out-of-bounds writes (single-block & multi-block)
  var exactLen = lume.compress.deflate(rep2k, deflBuf, 6, 'raw');
  eq(lume.compress.deflate(rep2k, new Uint8Array(0), 6, 'raw'), -3, 'out len 0 -> -3');
  eq(lume.compress.deflate(rep2k, new Uint8Array(1), 6, 'raw'), -3, 'out len 1 -> -3');
  eq(lume.compress.deflate(new Uint8Array(0), new Uint8Array(0), 6, 'raw'), -3, 'empty src + 0 out -> -3');
  eq(lume.compress.deflate(new Uint8Array(0), new Uint8Array(1), 6, 'raw'), -3, 'empty src + 1 out -> -3');
  eq(lume.compress.deflate(new Uint8Array(0), new Uint8Array(2), 6, 'raw'), 2, 'empty src + 2 out -> 2');

  var smallWrap = new Uint8Array(exactLen - 1 + 16);
  smallWrap.fill(0xA5);
  var smallSub = smallWrap.subarray(8, 8 + exactLen - 1);
  eq(lume.compress.deflate(rep2k, smallSub, 6, 'raw'), -3, 'out exactLen-1 -> -3');
  for (var si = 0; si < 8; si++) {
    eq(smallWrap[si], 0xA5, 'pre-sentinel intact on -3');
    eq(smallWrap[8 + exactLen - 1 + si], 0xA5, 'post-sentinel intact on -3');
  }
  // Exact-fit succeeds
  var exactWrap = new Uint8Array(exactLen + 16);
  exactWrap.fill(0x5A);
  var exactSub = exactWrap.subarray(8, 8 + exactLen);
  eq(lume.compress.deflate(rep2k, exactSub, 6, 'raw'), exactLen, 'exact-fit succeeds');
  for (var ei = 0; ei < 8; ei++) {
    eq(exactWrap[ei], 0x5A, 'pre-sentinel intact on exact-fit');
    eq(exactWrap[8 + exactLen + ei], 0x5A, 'post-sentinel intact on exact-fit');
  }
  // Multi-block (>64KB random) too small -> -3 with sentinels intact
  var bigRand = inputs[5].data;
  var mbWrap = new Uint8Array(40000 + 16);
  mbWrap.fill(0xCC);
  var mbSub = mbWrap.subarray(8, 8 + 40000);
  eq(lume.compress.deflate(bigRand, mbSub, 6, 'raw'), -3, 'multi-block 64KB too small -> -3');
  for (var mi = 0; mi < 8; mi++) {
    eq(mbWrap[mi], 0xCC, 'multi-block pre-sentinel intact');
    eq(mbWrap[8 + 40000 + mi], 0xCC, 'multi-block post-sentinel intact');
  }
  print('PASS native out-too-small: returns -3 with sentinels intact (0B / exact-1 / multi-block)');

  // 5. Validation: level out of range / non-integer / bad type / bad format / bad buffers / overlap
  var tmpOut = new Uint8Array(512);
  eq(lume.compress.deflate(), -1, '0 args -> -1');
  eq(lume.compress.deflate(rep2k), -1, '1 arg -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, -1), -1, 'level -1 -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, 10), -1, 'level 10 -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, 2.5), -1, 'level 2.5 -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, NaN), -1, 'level NaN -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, Infinity), -1, 'level Infinity -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, -Infinity), -1, 'level -Infinity -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, '6'), -1, 'level string -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, true), -1, 'level boolean -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, {}), -1, 'level object -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, 6, 'gzip'), -1, 'format gzip -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, 6, ''), -1, 'format empty -> -1');
  eq(lume.compress.deflate(rep2k, tmpOut, 6, 123), -1, 'format number -> -1');
  eq(lume.compress.deflate(null, tmpOut), -1, 'src null -> -1');
  eq(lume.compress.deflate('hello', tmpOut), -1, 'src string -> -1');
  eq(lume.compress.deflate([1, 2, 3], tmpOut), -1, 'src Array -> -1');
  eq(lume.compress.deflate(new ArrayBuffer(16), tmpOut), -1, 'src ArrayBuffer -> -1');
  eq(lume.compress.deflate(rep2k, new Int8Array(512)), -1, 'out Int8Array -> -1');
  eq(lume.compress.deflate(rep2k, new Uint16Array(256)), -1, 'out Uint16Array -> -1');
  eq(lume.compress.deflate(rep2k, new ArrayBuffer(512)), -1, 'out ArrayBuffer -> -1');
  eq(lume.compress.deflate(rep2k, null), -1, 'out null -> -1');

  // Overlapping views in same ArrayBuffer -> -2; disjoint subarrays -> OK
  var shared = new Uint8Array(256);
  for (var shi = 0; shi < 64; shi++) shared[shi] = 65 + (shi % 4);
  eq(lume.compress.deflate(shared.subarray(0, 64), shared.subarray(32, 160)), -2, 'partial overlap -> -2');
  eq(lume.compress.deflate(shared.subarray(0, 64), shared.subarray(0, 128)), -2, 'identical start overlap -> -2');
  var disjLen = lume.compress.deflate(shared.subarray(0, 64), shared.subarray(64, 256));
  ok(disjLen > 0, 'disjoint subarrays in same ArrayBuffer succeed (' + disjLen + ')');

  // Non-Uint8Array TypedArray src (Uint16Array, Int32Array)
  var u16 = new Uint16Array([0x0102, 0x0304, 0x0102, 0x0304, 0x0102, 0x0304]);
  var u16Defl = new Uint8Array(128);
  var u16Infl = new Uint8Array(64);
  var u16N = lume.compress.deflate(u16, u16Defl, 6, 'zlib');
  ok(u16N > 0, 'Uint16Array src succeeds');
  var u16Back = lume.compress.inflate(u16Defl.subarray(0, u16N), u16Infl, 'zlib');
  eq(u16Back, u16.byteLength, 'Uint16Array round-trip byteLength');
  var u16Raw = new Uint8Array(u16.buffer, u16.byteOffset, u16.byteLength);
  ok(bytesEq(u16Infl, u16Back, u16Raw, u16Raw.length), 'Uint16Array round-trip bytes');
  print('PASS native validation: level/format/src/out type checks (-1), overlap (-2), TypedArray src');

  // 6. subarray/byteOffset on both src and out with sentinel guards
  var srcPad = new Uint8Array(64 + 512 + 64);
  srcPad.fill(0xEE);
  var srcView = srcPad.subarray(37, 37 + 512);
  for (var vi = 0; vi < 512; vi++) srcView[vi] = rep2k[vi];
  var outPad = new Uint8Array(32 + 1024 + 32);
  outPad.fill(0x77);
  var outView = outPad.subarray(19, 19 + 1024);
  var subLen = lume.compress.deflate(srcView, outView, 6, 'zlib');
  ok(subLen > 0 && subLen < 512, 'subarray deflate succeeded (' + subLen + ')');
  for (var pi = 0; pi < 19; pi++) eq(outPad[pi], 0x77, 'out pre-sentinel intact');
  for (var qi = 19 + subLen; qi < outPad.length; qi++) eq(outPad[qi], 0x77, 'out post-sentinel intact');
  var backSub = new Uint8Array(512);
  eq(lume.compress.inflate(outView.subarray(0, subLen), backSub, 'zlib'), 512, 'subarray inflate len');
  ok(bytesEq(backSub, 512, srcView, 512), 'subarray round-trip exact');
  print('PASS native subarray/byteOffset: src & out offsets honoured, sentinels untouched');

  // Emit raw + zlib hex vectors for independent Node node:zlib cross-verification
  var vecRawLen = lume.compress.deflate(rep2k, deflBuf, 6, 'raw');
  print('VEC_RAW ' + toHex(deflBuf, vecRawLen));
  var vecZlibLen = lume.compress.deflate(rep2k, deflBuf, 6, 'zlib');
  print('VEC_ZLIB ' + toHex(deflBuf, vecZlibLen));
  var vecL0Len = lume.compress.deflate(rep2k, deflBuf, 0, 'zlib');
  print('VEC_ZLIB_L0 ' + toHex(deflBuf, vecL0Len));
  var vecEmptyRaw = lume.compress.deflate(new Uint8Array(0), deflBuf, 6, 'raw');
  print('VEC_EMPTY_RAW ' + toHex(deflBuf, vecEmptyRaw));
  var vecEmptyZlib = lume.compress.deflate(new Uint8Array(0), deflBuf, 6, 'zlib');
  print('VEC_EMPTY_ZLIB ' + toHex(deflBuf, vecEmptyZlib));
})();
`;

const scratch = createScratchDir('r335-deflate-');
try {
  const scriptPath = path.join(scratch, 'native_deflate.js');
  fs.writeFileSync(scriptPath, nativeScript);

  const built = buildHostBinary({
    name: 'r335_compress_host',
    driverPath: path.join(__dirname, 'compress_host.c'),
    sources: [path.join(root, 'firmware/components/lume-compress/lume_compress.c')],
    cflags: ['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char'],
    includeDirs: [path.join(__dirname, 'lib')],
    ldflags: ['-lm', '-lpthread', '-ldl'],
  });

  let stdout = '';
  try {
    const res = spawnSync(built.binPath, [scriptPath], { encoding: 'utf8' });
    if (res.stderr) process.stderr.write(res.stderr);
    assert.equal(res.status, 0, 'native QuickJS deflate harness exited ' + res.status);
    stdout = res.stdout;
  } finally {
    built.cleanup();
  }

  const vecs = {};
  for (const line of stdout.split('\n')) {
    if (!line) continue;
    const m = line.match(/^(VEC_\w+) ([0-9a-f]+)$/);
    if (m) {
      vecs[m[1]] = Buffer.from(m[2], 'hex');
    } else {
      console.log(line);
    }
  }

  // --- Part B: Independent Node node:zlib cross-verification ---
  check('node:zlib independently decodes native raw/zlib/L0/empty streams byte-exact', () => {
    const pat = 'Lume DEFLATE round-trip telemetry record temp=24.5C bat=96% status=OK\n';
    const expected = Buffer.alloc(2048);
    for (let i = 0; i < 2048; i++) expected[i] = pat.charCodeAt(i % pat.length) & 0x7f;

    assert.ok(vecs.VEC_RAW && vecs.VEC_ZLIB && vecs.VEC_ZLIB_L0 && vecs.VEC_EMPTY_RAW && vecs.VEC_EMPTY_ZLIB);
    assert.deepEqual(zlib.inflateRawSync(vecs.VEC_RAW), expected, 'node:zlib inflateRawSync(native raw)');
    assert.deepEqual(zlib.inflateSync(vecs.VEC_ZLIB), expected, 'node:zlib inflateSync(native zlib)');
    assert.deepEqual(zlib.inflateSync(vecs.VEC_ZLIB_L0), expected, 'node:zlib inflateSync(native zlib L0)');
    assert.deepEqual(zlib.inflateRawSync(vecs.VEC_EMPTY_RAW), Buffer.alloc(0), 'node:zlib empty raw');
    assert.deepEqual(zlib.inflateSync(vecs.VEC_EMPTY_ZLIB), Buffer.alloc(0), 'node:zlib empty zlib');
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

// --- Part C: Browser playground stub (website/playground/runtime.js) ---
check('website/playground/runtime.js: lume.compress.deflate returns -3 and compress_roundtrip does not crash', () => {
  const runtimeSrc = fs.readFileSync(path.join(root, 'website/playground/runtime.js'), 'utf8');
  const preludeSrc = fs.readFileSync(
    path.join(root, 'firmware/components/lume-engine/prelude/prelude.js'), 'utf8');
  const appSrc = fs.readFileSync(path.join(root, 'examples/compress_roundtrip/app.js'), 'utf8');

  const sandbox = {
    window: {},
    console: { log() {}, warn() {}, error() {} },
    LUME_PRELUDE: preludeSrc,
    Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Float64Array,
    ArrayBuffer, DataView, Map, Set, Math, Date, Object, Array, String, Number, Boolean, Error, JSON, parseInt,
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(runtimeSrc, sandbox, { filename: 'website/playground/runtime.js' });
  assert.equal(typeof sandbox.LumePlaygroundSession, 'function');

  // 1) Direct deflate & inflate stub return-code check (-3)
  const warns = [];
  const probeSess = sandbox.LumePlaygroundSession(`
    var rcDefl = lume.compress.deflate(new Uint8Array(16), new Uint8Array(32), 6, 'raw');
    var rcInfl = lume.compress.inflate(new Uint8Array(16), new Uint8Array(32), 'raw');
    if (rcDefl !== -3) throw new Error('expected deflate -3, got ' + rcDefl);
    if (rcInfl !== -3) throw new Error('expected inflate -3, got ' + rcInfl);
  `, { onWarn: (m) => warns.push(String(m)) });
  if (probeSess && typeof probeSess.destroy === 'function') probeSess.destroy();
  assert.ok(warns.some((w) => w.includes('lume.compress.deflate unsupported in browser')),
    'browser stub warns on deflate');

  // 2) Run examples/compress_roundtrip/app.js under browser stub (must not throw)
  let appSess = null;
  assert.doesNotThrow(() => {
    appSess = sandbox.LumePlaygroundSession(appSrc, { onWarn() {} });
  });
  if (appSess && typeof appSess.destroy === 'function') appSess.destroy();
});

// --- Part D: Host prelude_runner stub + examples/compress_roundtrip consumer ---
check('tests/lib/prelude_runner.js stub (-3) + examples/compress_roundtrip consumer (real zlib, stub, n/a guard)', () => {
  const appSrc = fs.readFileSync(path.join(root, 'examples/compress_roundtrip/app.js'), 'utf8');

  // 1) Default host stub returns -3 and app renders cleanly without throwing
  const hostWarns = [];
  const uiStub = runApp(appSrc, { onWarn: (m) => hostWarns.push(String(m)) });
  assert.equal(uiStub.ctx.lume.compress.deflate(new Uint8Array(4), new Uint8Array(16)), -3);
  assert.equal(uiStub.ctx.lastState.deflLen, -3);
  assert.equal(uiStub.ctx.bottomText(), 'LEVEL 1  MATCH  ERR -3');
  assert.ok(hostWarns.some((w) => w.includes('lume.compress.deflate unsupported in host')));

  // 2) Missing deflate guard -> "deflate n/a"
  const uiNa = runApp(appSrc, { compress: { deflate: undefined } });
  assert.equal(uiNa.ctx.lastState.available, false);
  assert.equal(uiNa.ctx.bottomText(), 'deflate n/a');
  assert.equal(uiNa.ctx.ratioLabel(), 'deflate n/a');

  // 3) Injected real node:zlib compress -> cycles levels 1 -> 6 -> 9 -> 1 with MATCH OK
  const u8 = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  const injected = {
    deflate(src, out, level, format) {
      const lv = (level === undefined || level === null) ? 6 : level;
      const fmt = (format === undefined || format === null) ? 'raw' : format;
      const buf = fmt === 'zlib'
        ? zlib.deflateSync(u8(src), { level: lv })
        : zlib.deflateRawSync(u8(src), { level: lv });
      if (buf.length > out.byteLength) return -3;
      out.set(buf);
      return buf.length;
    },
    inflate(src, out, format) {
      const fmt = (format === undefined || format === null) ? 'raw' : format;
      const buf = fmt === 'zlib' ? zlib.inflateSync(u8(src)) : zlib.inflateRawSync(u8(src));
      if (buf.length > out.byteLength) return -3;
      out.set(buf);
      return buf.length;
    },
  };

  const uiReal = runApp(appSrc, { compress: injected });
  assert.equal(uiReal.ctx.lastState.level, 1);
  assert.equal(uiReal.ctx.lastState.match, 'OK');
  assert.ok(uiReal.ctx.lastState.deflLen > 0 && uiReal.ctx.lastState.deflLen < 2048);
  assert.equal(uiReal.ctx.bottomText(), 'LEVEL 1  MATCH  OK');

  const s6 = uiReal.ctx.nextLevel();
  assert.equal(s6.level, 6);
  assert.equal(s6.match, 'OK');
  assert.equal(uiReal.ctx.bottomText(), 'LEVEL 6  MATCH  OK');

  const s9 = uiReal.ctx.nextLevel();
  assert.equal(s9.level, 9);
  assert.equal(s9.match, 'OK');
  assert.equal(uiReal.ctx.bottomText(), 'LEVEL 9  MATCH  OK');

  const sWrap = uiReal.ctx.nextLevel();
  assert.equal(sWrap.level, 1);
  assert.equal(sWrap.match, 'OK');
});

console.log('ALL r335_compress_deflate CHECKS PASSED');
