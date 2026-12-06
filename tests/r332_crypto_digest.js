// r332 host harness for lume.crypto.md5 and lume.crypto.sha1.
// Verifies the contract across FOUR independent implementations:
//   1) Naive pure-JS RFC 1321 (MD5) & FIPS 180-4 (SHA-1) reference (no node:crypto),
//   2) tests/lib/prelude_runner.js host stub (backed by node:crypto),
//   3) website/playground/runtime.js browser stub (pure JS), and
//   4) real firmware C source (firmware/components/lume-crypto/lume_crypto.c)
//      compiled with QuickJS-NG + mbedTLS (both enabled and disabled builds).
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const nodeCrypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const root = path.resolve(__dirname, '..');

function check(name, fn) {
  fn();
  console.log('PASS ' + name);
}

// ---- Independent naive pure-JS reference implementations (no node:crypto) ----
// RFC 1321 MD5 reference
const REF_MD5_K = Array.from({ length: 64 }, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
);
const REF_MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
function refMd5Hex(bytes) {
  const len = bytes.length;
  const blocks = Math.floor((len + 8) / 64) + 1;
  const buf = new Uint8Array(blocks * 64);
  buf.set(bytes);
  buf[len] = 0x80;
  const lo = (len << 3) >>> 0;
  const hi = Math.floor(len / 0x20000000) >>> 0;
  for (let i = 0; i < 4; i++) {
    buf[buf.length - 8 + i] = (lo >>> (i * 8)) & 0xff;
    buf[buf.length - 4 + i] = (hi >>> (i * 8)) & 0xff;
  }
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const m = new Uint32Array(16);
  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      m[i] = (buf[j] | (buf[j + 1] << 8) | (buf[j + 2] << 16) | (buf[j + 3] << 24)) >>> 0;
    }
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = (a + f + REF_MD5_K[i] + m[g]) >>> 0;
      const s = REF_MD5_S[i];
      const rot = ((t << s) | (t >>> (32 - s))) >>> 0;
      a = d; d = c; c = b; b = (b + rot) >>> 0;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  let hex = '';
  for (const word of [a0, b0, c0, d0]) {
    for (let i = 0; i < 4; i++) {
      hex += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    }
  }
  return hex;
}

// FIPS 180-4 SHA-1 reference
function refSha1Hex(bytes) {
  const len = bytes.length;
  const blocks = Math.floor((len + 8) / 64) + 1;
  const buf = new Uint8Array(blocks * 64);
  buf.set(bytes);
  buf[len] = 0x80;
  const lo = (len << 3) >>> 0;
  const hi = Math.floor(len / 0x20000000) >>> 0;
  for (let i = 0; i < 4; i++) {
    buf[buf.length - 8 + i] = (hi >>> ((3 - i) * 8)) & 0xff;
    buf[buf.length - 4 + i] = (lo >>> ((3 - i) * 8)) & 0xff;
  }
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let off = 0; off < buf.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = ((x << 1) | (x >>> 31)) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
      else { f = b ^ c ^ d; k = 0xca62c1d6; }
      const t = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map(v => v.toString(16).padStart(8, '0')).join('');
}

// ---- Standard RFC test vectors ----
// MD5: RFC 1321 Appendix A.5
const RFC_MD5 = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e'],
  ['a', '0cc175b9c0f1b6a831c399e269772661'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72'],
  ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
  ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'],
  ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
   'd174ab98d277d9f5a5611c2c9f419d9f'],
  ['12345678901234567890123456789012345678901234567890123456789012345678901234567890',
   '57edf4a22be3c955ac49da2e2107b67a'],
];

// SHA-1: FIPS 180-4 / RFC 3174 + "message digest" + quick brown fox
const RFC_SHA1 = [
  ['', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
  ['abc', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
  ['message digest', 'c12252ceda8be8994d5fa0290a47231c1d16aae3'],
  ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
   '84983e441c3bd26ebaae4aa1f95129e5e54670f1'],
  ['abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
   'a49b2446a02c645bf419f995b67091253a04a259'],
  ['The quick brown fox jumps over the lazy dog',
   '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12'],
];

// Verify naive JS reference agrees with RFC vectors AND node:crypto oracle.
check('naive pure-JS MD5 & SHA-1 reference matches RFC 1321 / FIPS 180-4 and node:crypto', () => {
  for (const [text, want] of RFC_MD5) {
    const b = Buffer.from(text, 'ascii');
    assert.equal(refMd5Hex(b), want, 'refMd5 RFC: ' + text);
    assert.equal(nodeCrypto.createHash('md5').update(b).digest('hex'), want, 'node md5 RFC: ' + text);
  }
  for (const [text, want] of RFC_SHA1) {
    const b = Buffer.from(text, 'ascii');
    assert.equal(refSha1Hex(b), want, 'refSha1 RFC: ' + text);
    assert.equal(nodeCrypto.createHash('sha1').update(b).digest('hex'), want, 'node sha1 RFC: ' + text);
  }
});

// Deterministic PRNG (LCG) for 200 reproducible random vectors including block boundaries.
function makeRng(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x >>> 24) & 0xff;
  };
}
const rng = makeRng(0x52333332);
const boundaryLens = [0, 1, 2, 15, 16, 19, 20, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129];
const randomCases = [];
for (let i = 0; i < 200; i++) {
  const len = i < boundaryLens.length ? boundaryLens[i] : ((rng() << 2) | (rng() & 3)) % 320;
  const raw = Buffer.allocUnsafe(len);
  for (let j = 0; j < len; j++) raw[j] = rng();
  const refM = refMd5Hex(raw);
  const refS = refSha1Hex(raw);
  assert.equal(refM, nodeCrypto.createHash('md5').update(raw).digest('hex'), 'ref vs node md5 #' + i);
  assert.equal(refS, nodeCrypto.createHash('sha1').update(raw).digest('hex'), 'ref vs node sha1 #' + i);
  randomCases.push({ hex: raw.toString('hex'), md5: refM, sha1: refS });
}
console.log('PASS 200 deterministic random vectors: naive pure-JS reference agrees with node:crypto');

// Shared JS contract suite executed in prelude_runner, playground runtime, and QuickJS-NG C host.
function buildSuiteScript(tag, rfcMd5Json, rfcSha1Json, randJson) {
  return `
(function () {
  function fail(msg) { throw new Error(${JSON.stringify(tag)} + ': ' + msg); }
  function eq(a, b, msg) { if (a !== b) fail(msg + ' (got ' + a + ', expected ' + b + ')'); }
  function ok(cond, msg) { if (!cond) fail(msg); }
  function fromAscii(str) {
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }
  function fromHex(hex) {
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function toHex(bytes, len) {
    var s = '';
    for (var i = 0; i < len; i++) s += ('0' + bytes[i].toString(16)).slice(-2);
    return s;
  }

  // 1. Surface check
  ok(lume && typeof lume.crypto === 'object' && lume.crypto !== null, 'lume.crypto exists');
  eq(typeof lume.crypto.md5, 'function', 'lume.crypto.md5 is function');
  eq(typeof lume.crypto.sha1, 'function', 'lume.crypto.sha1 is function');
  eq(typeof lume.crypto.sha256, 'function', 'lume.crypto.sha256 is function');
  eq(typeof lume.crypto.hmacSha256, 'function', 'lume.crypto.hmacSha256 is function');
  eq(typeof lume.crypto.crc32, 'function', 'lume.crypto.crc32 is function');
  eq(typeof lume.crypto.aesCtr, 'function', 'lume.crypto.aesCtr is function');

  // 2. RFC test vectors
  var rfcMd5 = ${rfcMd5Json};
  for (var i = 0; i < rfcMd5.length; i++) {
    var data = fromAscii(rfcMd5[i][0]);
    var out = new Uint8Array(16);
    eq(lume.crypto.md5(data, out), 0, 'md5 rfc status #' + i);
    eq(toHex(out, 16), rfcMd5[i][1], 'md5 rfc digest #' + i);
  }
  var rfcSha1 = ${rfcSha1Json};
  for (var i = 0; i < rfcSha1.length; i++) {
    var data = fromAscii(rfcSha1[i][0]);
    var out = new Uint8Array(20);
    eq(lume.crypto.sha1(data, out), 0, 'sha1 rfc status #' + i);
    eq(toHex(out, 20), rfcSha1[i][1], 'sha1 rfc digest #' + i);
  }

  // 3. Zero-copy + subarray byteOffset on both data and out + sentinel guards + Uint16Array + in-place
  var srcBuf = new Uint8Array(32);
  srcBuf.fill(0xAA);
  srcBuf.set(fromAscii('message digest'), 5);
  var outBuf = new Uint8Array(40);
  outBuf.fill(0x55);

  var subData = srcBuf.subarray(5, 19);
  var subMd5Out = outBuf.subarray(4, 20);
  eq(lume.crypto.md5(subData, subMd5Out), 0, 'md5 subarray status');
  eq(toHex(subMd5Out, 16), 'f96b697d7cb7938d525a2f31aaf161d0', 'md5 subarray digest');
  eq(outBuf[3], 0x55, 'md5 sentinel before out untouched');
  eq(outBuf[20], 0x55, 'md5 sentinel after out untouched');

  outBuf.fill(0x66);
  var subSha1Out = outBuf.subarray(7, 27);
  eq(lume.crypto.sha1(subData, subSha1Out), 0, 'sha1 subarray status');
  eq(toHex(subSha1Out, 20), 'c12252ceda8be8994d5fa0290a47231c1d16aae3', 'sha1 subarray digest');
  eq(outBuf[6], 0x66, 'sha1 sentinel before out untouched');
  eq(outBuf[27], 0x66, 'sha1 sentinel after out untouched');

  // Oversized out leaves trailing bytes untouched
  var bigMd5 = new Uint8Array(24); bigMd5.fill(0x99);
  eq(lume.crypto.md5(fromAscii('abc'), bigMd5), 0, 'md5 oversized out');
  eq(toHex(bigMd5, 16), '900150983cd24fb0d6963f7d28e17f72', 'md5 oversized digest');
  eq(bigMd5[16], 0x99, 'md5 trailing byte untouched');

  var bigSha1 = new Uint8Array(28); bigSha1.fill(0x88);
  eq(lume.crypto.sha1(fromAscii('abc'), bigSha1), 0, 'sha1 oversized out');
  eq(toHex(bigSha1, 20), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'sha1 oversized digest');
  eq(bigSha1[20], 0x88, 'sha1 trailing byte untouched');

  // Multi-byte TypedArray (Uint16Array) input: LE bytes 'a', 'b'
  var u16 = new Uint16Array([0x6261]);
  var u16Md5 = new Uint8Array(16);
  var u16Sha1 = new Uint8Array(20);
  eq(lume.crypto.md5(u16, u16Md5), 0, 'md5 Uint16Array status');
  eq(toHex(u16Md5, 16), '187ef4436122d1cc2f40dc2b92f0eba0', 'md5 Uint16Array "ab"');
  eq(lume.crypto.sha1(u16, u16Sha1), 0, 'sha1 Uint16Array status');
  eq(toHex(u16Sha1, 20), 'da23614e02469a0d7c7bd1bdab5c9c474b1904dc', 'sha1 Uint16Array "ab"');

  // In-place overlapping data/out (safe because digest is buffered before copy)
  var inplace = new Uint8Array(20);
  inplace.set(fromAscii('abc'), 0);
  eq(lume.crypto.md5(inplace.subarray(0, 3), inplace), 0, 'md5 in-place');
  eq(toHex(inplace, 16), '900150983cd24fb0d6963f7d28e17f72', 'md5 in-place digest');
  inplace.set(fromAscii('abc'), 0);
  eq(lume.crypto.sha1(inplace.subarray(0, 3), inplace), 0, 'sha1 in-place');
  eq(toHex(inplace, 20), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'sha1 in-place digest');

  // 4. Error codes: -1 bad type, -2 short out, 0 exact length
  var abc = fromAscii('abc');
  var ok16 = new Uint8Array(16);
  var ok20 = new Uint8Array(20);
  eq(lume.crypto.md5(), -1, 'md5() -> -1');
  eq(lume.crypto.md5(null, ok16), -1, 'md5(null, out) -> -1');
  eq(lume.crypto.md5('abc', ok16), -1, 'md5(string, out) -> -1');
  eq(lume.crypto.md5([1, 2, 3], ok16), -1, 'md5(array, out) -> -1');
  eq(lume.crypto.md5(new DataView(new ArrayBuffer(4)), ok16), -1, 'md5(DataView, out) -> -1');
  eq(lume.crypto.md5(abc, null), -1, 'md5(abc, null) -> -1');
  eq(lume.crypto.md5(abc, new ArrayBuffer(16)), -1, 'md5(abc, ArrayBuffer) -> -1');
  eq(lume.crypto.md5(abc, new Uint16Array(16)), -1, 'md5(abc, Uint16Array) -> -1');
  eq(lume.crypto.md5(abc, new DataView(new ArrayBuffer(16))), -1, 'md5(abc, DataView) -> -1');
  var short15 = new Uint8Array(15); short15.fill(0xCC);
  eq(lume.crypto.md5(abc, short15), -2, 'md5 short out 15 -> -2');
  eq(short15[0], 0xCC, 'md5 -2 does not touch out');
  eq(lume.crypto.md5(abc, new Uint8Array(0)), -2, 'md5 empty out -> -2');
  eq(lume.crypto.md5(abc, new Uint8Array(16)), 0, 'md5 exact 16 -> 0');

  eq(lume.crypto.sha1(), -1, 'sha1() -> -1');
  eq(lume.crypto.sha1(null, ok20), -1, 'sha1(null, out) -> -1');
  eq(lume.crypto.sha1('abc', ok20), -1, 'sha1(string, out) -> -1');
  eq(lume.crypto.sha1([1, 2, 3], ok20), -1, 'sha1(array, out) -> -1');
  eq(lume.crypto.sha1(new DataView(new ArrayBuffer(4)), ok20), -1, 'sha1(DataView, out) -> -1');
  eq(lume.crypto.sha1(abc, null), -1, 'sha1(abc, null) -> -1');
  eq(lume.crypto.sha1(abc, new ArrayBuffer(20)), -1, 'sha1(abc, ArrayBuffer) -> -1');
  eq(lume.crypto.sha1(abc, new Uint16Array(20)), -1, 'sha1(abc, Uint16Array) -> -1');
  eq(lume.crypto.sha1(abc, new DataView(new ArrayBuffer(20))), -1, 'sha1(abc, DataView) -> -1');
  var short19 = new Uint8Array(19); short19.fill(0xDD);
  eq(lume.crypto.sha1(abc, short19), -2, 'sha1 short out 19 -> -2');
  eq(short19[0], 0xDD, 'sha1 -2 does not touch out');
  eq(lume.crypto.sha1(abc, new Uint8Array(0)), -2, 'sha1 empty out -> -2');
  eq(lume.crypto.sha1(abc, new Uint8Array(20)), 0, 'sha1 exact 20 -> 0');

  // 5. 200 deterministic random vectors against naive pure-JS reference
  var cases = ${randJson};
  var mOut = new Uint8Array(16);
  var sOut = new Uint8Array(20);
  for (var c = 0; c < cases.length; c++) {
    var raw = fromHex(cases[c].hex);
    eq(lume.crypto.md5(raw, mOut), 0, 'rand md5 status #' + c);
    eq(toHex(mOut, 16), cases[c].md5, 'rand md5 match #' + c);
    eq(lume.crypto.sha1(raw, sOut), 0, 'rand sha1 status #' + c);
    eq(toHex(sOut, 20), cases[c].sha1, 'rand sha1 match #' + c);
  }
})();
`;
}

const rfcMd5Json = JSON.stringify(RFC_MD5);
const rfcSha1Json = JSON.stringify(RFC_SHA1);
const randJson = JSON.stringify(randomCases);

// --- Part A: Host prelude_runner.js ---
check('prelude_runner: md5 & sha1 RFC vectors + byteOffset + error codes + 200 random vectors', () => {
  runApp(buildSuiteScript('host-prelude', rfcMd5Json, rfcSha1Json, randJson));
});

// --- Part B: Browser playground runtime.js (pure JS implementation) ---
check('website/playground/runtime.js: md5 & sha1 pure-JS stub matches full contract + 200 random vectors', () => {
  const rtSrc = fs.readFileSync(path.join(root, 'website/playground/runtime.js'), 'utf8');
  const preludeSrc = fs.readFileSync(
    path.join(root, 'firmware/components/lume-engine/prelude/prelude.js'), 'utf8'
  );
  const sandbox = {
    window: {},
    console,
    LUME_PRELUDE: preludeSrc,
    Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array,
    ArrayBuffer, DataView, Map, Set, Math, Date, Object, Array, String, Number, Error, JSON, parseInt,
    setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
  };
  sandbox.window = sandbox;
  vm.runInNewContext(rtSrc, sandbox, { filename: 'website/playground/runtime.js' });
  assert.equal(typeof sandbox.LumePlaygroundSession, 'function', 'LumePlaygroundSession exported');
  const sess = sandbox.LumePlaygroundSession(
    buildSuiteScript('playground-runtime', rfcMd5Json, rfcSha1Json, randJson),
    () => {},
    {}
  );
  if (sess && typeof sess.stop === 'function') sess.stop();
});

// --- Part C: Real firmware C (lume_crypto.c + QuickJS-NG + ESP-IDF mbedTLS) ---
function compileAndRunC(tag, enableMd5Sha1, jsBody) {
  const qjs = path.join(root, 'firmware/components/quickjs-ng');
  const mb = process.env.LUME_MBEDTLS_ROOT || '/opt/esp/esp-idf/components/mbedtls/mbedtls';
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-r332-digest-'));
  try {
    const driverC = `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"

extern void lume_crypto_register(JSContext *, JSValue);

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    FILE *f = fopen(argv[1], "rb");
    if (!f) { perror(argv[1]); return 2; }
    fseek(f, 0, SEEK_END);
    long len = ftell(f);
    rewind(f);
    char *src = malloc((size_t)len + 1);
    if (!src || fread(src, 1, (size_t)len, f) != (size_t)len) return 2;
    fclose(f);
    src[len] = 0;

    JSRuntime *rt = JS_NewRuntime();
    JSContext *ctx = JS_NewContext(rt);
    JSValue global = JS_GetGlobalObject(ctx);
    JSValue lume = JS_NewObject(ctx);
    lume_crypto_register(ctx, lume);
    JS_SetPropertyStr(ctx, global, "lume", lume);
    JS_FreeValue(ctx, global);

    JSValue res = JS_Eval(ctx, src, (size_t)len, "r332_digest_c.js", JS_EVAL_TYPE_GLOBAL);
    if (JS_IsException(res)) {
        JSValue ex = JS_GetException(ctx);
        const char *msg = JS_ToCString(ctx, ex);
        fprintf(stderr, "C DIGEST harness (%s) error: %s\\n", ${JSON.stringify(tag)}, msg ? msg : "unknown");
        JS_FreeCString(ctx, msg);
        JS_FreeValue(ctx, ex);
        JS_FreeContext(ctx);
        JS_FreeRuntime(rt);
        free(src);
        return 1;
    }
    JS_FreeValue(ctx, res);
    JS_FreeContext(ctx);
    JS_FreeRuntime(rt);
    free(src);
    return 0;
}
`;
    const driverPath = path.join(scratch, 'digest_host.c');
    const jsPath = path.join(scratch, 'digest_cases.js');
    const binPath = path.join(scratch, 'digest_host');
    fs.writeFileSync(driverPath, driverC);
    fs.writeFileSync(jsPath, jsBody);

    let cfgFlag = '-DMBEDTLS_CONFIG_FILE="r91_crypto_mbedtls_config.h"';
    const extraIncludes = [`-I${path.join(__dirname, 'lib')}`];
    const mbSources = ['sha256.c', 'md.c', 'aes.c', 'platform_util.c', 'constant_time.c'];
    if (enableMd5Sha1) {
      const cfgPath = path.join(scratch, 'r332_crypto_mbedtls_config.h');
      fs.writeFileSync(cfgPath,
        '#include "r91_crypto_mbedtls_config.h"\n' +
        '#define MBEDTLS_MD5_C\n' +
        '#define MBEDTLS_SHA1_C\n'
      );
      cfgFlag = '-DMBEDTLS_CONFIG_FILE="r332_crypto_mbedtls_config.h"';
      extraIncludes.unshift(`-I${scratch}`);
      mbSources.push('md5.c', 'sha1.c');
    }

    const cc = process.env.CC || 'cc';
    const args = [
      '-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char',
      cfgFlag,
      ...extraIncludes,
      `-I${qjs}`,
      `-I${path.join(mb, 'include')}`,
      driverPath,
      path.join(root, 'firmware/components/lume-crypto/lume_crypto.c'),
      ...mbSources.map(p => path.join(mb, 'library', p)),
      ...['quickjs.c', 'dtoa.c', 'libregexp.c', 'libunicode.c'].map(p => path.join(qjs, p)),
      '-o', binPath, '-lm', '-lpthread', '-ldl',
    ];
    let r = spawnSync(cc, args, { stdio: 'inherit' });
    assert.equal(r.status, 0, 'compile native C digest host binary (' + tag + ')');
    r = spawnSync(binPath, [jsPath], { stdio: 'inherit' });
    assert.equal(r.status, 0, 'run native C digest host cases (' + tag + ')');
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

check('native C (MBEDTLS_MD5_C + MBEDTLS_SHA1_C enabled): full contract + 200 random vectors + existing crypto smoke', () => {
  const existingSmoke = `
(function () {
  function fromAscii(s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function toHex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += ('0' + b[i].toString(16)).slice(-2); return s; }
  // sha256 smoke
  var s256 = new Uint8Array(32);
  if (lume.crypto.sha256(fromAscii('abc'), s256) !== 0) throw new Error('sha256 smoke rc');
  if (toHex(s256) !== 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad') throw new Error('sha256 smoke val');
  // hmacSha256 smoke (RFC 4231 case 2)
  var hm = new Uint8Array(32);
  if (lume.crypto.hmacSha256(fromAscii('Jefe'), fromAscii('what do ya want for nothing?'), hm) !== 0) throw new Error('hmac smoke rc');
  if (toHex(hm) !== '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843') throw new Error('hmac smoke val');
  // crc32 smoke
  if (lume.crypto.crc32(fromAscii('123456789')) !== 0xCBF43926) throw new Error('crc32 smoke val');
  // aesCtr smoke (roundtrip)
  var k = new Uint8Array(16), iv = new Uint8Array(16), pt = fromAscii('Lume-r332'), ct = new Uint8Array(pt.length), dec = new Uint8Array(pt.length);
  if (lume.crypto.aesCtr(k, iv, pt, ct) !== 0) throw new Error('aesCtr enc rc');
  if (lume.crypto.aesCtr(k, iv, ct, dec) !== 0) throw new Error('aesCtr dec rc');
  for (var i = 0; i < pt.length; i++) if (dec[i] !== pt[i]) throw new Error('aesCtr roundtrip mismatch');
})();
`;
  compileAndRunC('enabled', true,
    buildSuiteScript('native-c-enabled', rfcMd5Json, rfcSha1Json, randJson) + existingSmoke);
});

check('native C (MBEDTLS_MD5_C & MBEDTLS_SHA1_C disabled): returns -4 without throwing', () => {
  compileAndRunC('disabled', false, `
(function () {
  var data = new Uint8Array([97, 98, 99]);
  var out16 = new Uint8Array(16);
  var out20 = new Uint8Array(20);
  if (typeof lume.crypto.md5 !== 'function') throw new Error('md5 stub should be registered');
  if (typeof lume.crypto.sha1 !== 'function') throw new Error('sha1 stub should be registered');
  if (lume.crypto.md5(data, out16) !== -4) throw new Error('disabled md5 expected -4');
  if (lume.crypto.sha1(data, out20) !== -4) throw new Error('disabled sha1 expected -4');
  // Existing sha256 still works when md5/sha1 disabled
  var s256 = new Uint8Array(32);
  if (lume.crypto.sha256(data, s256) !== 0) throw new Error('sha256 regressed when md5/sha1 disabled');
})();
`);
});

// --- Part D: Static registration & .d.ts non-regression ---
check('regression: .d.ts, lume_crypto.c, prelude_runner, and playground runtime expose md5/sha1 and existing members', () => {
  const dts = fs.readFileSync(path.join(root, 'runtime/types/lume.d.ts'), 'utf8');
  for (const sym of [
    'declare namespace lume.crypto',
    'function sha256(', 'function md5(', 'function sha1(',
    'function hmacSha256(', 'function crc32(', 'function aesCtr(',
  ]) {
    assert.ok(dts.includes(sym), 'lume.d.ts contains ' + sym);
  }
  const cSrc = fs.readFileSync(path.join(root, 'firmware/components/lume-crypto/lume_crypto.c'), 'utf8');
  for (const sym of ['"sha256"', '"md5"', '"sha1"', '"hmacSha256"', '"crc32"', '"aesCtr"', 'MBEDTLS_MD5_C', 'MBEDTLS_SHA1_C']) {
    assert.ok(cSrc.includes(sym), 'lume_crypto.c contains ' + sym);
  }
});

// --- Part E: Consumer examples/crypto_check MD5 / SHA-1 + missing-function guard ---
check('examples/crypto_check: renders MD5/SHA-1 digests, handles -4, and guards missing functions with n/a', () => {
  const appSrc = fs.readFileSync(path.join(root, 'examples/crypto_check/app.js'), 'utf8');
  // Default prelude_runner has working md5 & sha1
  const ui1 = runApp(appSrc);
  const st1 = ui1.ctx.measure();
  const expMd5 = nodeCrypto.createHash('md5').update(Buffer.from('Lume', 'ascii')).digest('hex');
  const expSha1 = nodeCrypto.createHash('sha1').update(Buffer.from('Lume', 'ascii')).digest('hex');
  assert.equal(st1.md5, expMd5, 'crypto_check md5 full 16B hex');
  assert.equal(st1.sha1, expSha1.slice(0, 32) + '...', 'crypto_check sha1 truncated 16B hex + ...');

  // Compile-time disabled (-4) renders ERR -4 without throwing
  const ui4 = runApp(appSrc, { crypto: { md5: () => -4, sha1: () => -4 } });
  const st4 = ui4.ctx.measure();
  assert.equal(st4.md5, 'ERR -4');
  assert.equal(st4.sha1, 'ERR -4');

  // Missing functions (pre-r332 firmware / stripped stub) render 'md5 n/a' / 'sha1 n/a' without throwing
  const uiNa = runApp(appSrc, { crypto: { md5: undefined, sha1: undefined } });
  const stNa = uiNa.ctx.measure();
  assert.equal(stNa.md5, 'md5 n/a');
  assert.equal(stNa.sha1, 'sha1 n/a');
});

console.log('ALL R332 CRYPTO DIGEST HARNESS CASES PASSED');
