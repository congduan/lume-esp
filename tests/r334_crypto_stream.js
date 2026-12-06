// r334 host harness for streaming digest API:
//   lume.crypto.digestInit / digestUpdate / digestFinal (sha256, md5, sha1).
// Verifies the contract across:
//   1) Real firmware C source (firmware/components/lume-crypto/lume_crypto.c)
//      compiled with QuickJS-NG + ESP-IDF mbedTLS (enabled + disabled builds),
//      with MBEDTLS_PLATFORM_MEMORY counting calloc/free hooks to prove zero
//      malloc during update/final, verbatim mbedTLS error pass-through, and
//      zero leak after runtime reset (lume_crypto_digest_reset);
//   2) tests/lib/prelude_runner.js host stub (node:crypto);
//   3) website/playground/runtime.js browser stub (pure JS);
//   4) examples/crypto_check/app.js 64KB streaming comparison consumer.
'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const nodeCrypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const { buildHostBinary, createScratchDir, resolveMbedtlsRoot } = require('./lib/qjs_host_build');

const root = path.resolve(__dirname, '..');

function check(name, fn) {
  fn();
  console.log('PASS ' + name);
}

// Compute expected 64KB deterministic buffer (buf[i] = i & 0xff) digests via node:crypto.
const BUF_64K = Buffer.alloc(65536);
for (let i = 0; i < 65536; i++) BUF_64K[i] = i & 0xff;
const EXP_64K = {
  sha256: nodeCrypto.createHash('sha256').update(BUF_64K).digest('hex'),
  md5: nodeCrypto.createHash('md5').update(BUF_64K).digest('hex'),
  sha1: nodeCrypto.createHash('sha1').update(BUF_64K).digest('hex'),
};

// Boundary lengths spanning mbedTLS 64-byte block padding thresholds.
const BOUNDARY_LENS = [0, 1, 55, 56, 63, 64, 65, 119, 128, 129];
const BOUNDARY_VECTORS = BOUNDARY_LENS.map((len) => {
  const b = Buffer.alloc(len);
  for (let i = 0; i < len; i++) b[i] = (i * 37 + 13) & 0xff;
  return {
    len,
    hex: b.toString('hex'),
    sha256: nodeCrypto.createHash('sha256').update(b).digest('hex'),
    md5: nodeCrypto.createHash('md5').update(b).digest('hex'),
    sha1: nodeCrypto.createHash('sha1').update(b).digest('hex'),
  };
});

function buildContractScript(tag, opts) {
  const hasOneShotSha256 = !!(opts && opts.hasOneShotSha256);
  const hasNativeHooks = !!(opts && opts.hasNativeHooks);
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

  // 1. Surface check (streaming + existing members)
  ok(lume && typeof lume.crypto === 'object' && lume.crypto !== null, 'lume.crypto exists');
  eq(typeof lume.crypto.digestInit, 'function', 'digestInit is function');
  eq(typeof lume.crypto.digestUpdate, 'function', 'digestUpdate is function');
  eq(typeof lume.crypto.digestFinal, 'function', 'digestFinal is function');
  eq(typeof lume.crypto.sha256, 'function', 'sha256 exists');
  eq(typeof lume.crypto.md5, 'function', 'md5 exists');
  eq(typeof lume.crypto.sha1, 'function', 'sha1 exists');
  eq(typeof lume.crypto.hmacSha256, 'function', 'hmacSha256 exists');
  eq(typeof lume.crypto.crc32, 'function', 'crc32 exists');
  eq(typeof lume.crypto.aesCtr, 'function', 'aesCtr exists');

  var ALGS = [
    { name: 'sha256', size: 32, empty: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', abc: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
    { name: 'md5',    size: 16, empty: 'd41d8cd98f00b204e9800998ecf8427e',                                 abc: '900150983cd24fb0d6963f7d28e17f72' },
    { name: 'sha1',   size: 20, empty: 'da39a3ee5e6b4b0d3255bfef95601890afd80709',                         abc: 'a9993e364706816aba3e25717850c26c9cd0d89d' }
  ];

  // 2. Empty input (0 updates) & known "abc" test vectors (fed 1 byte at a time)
  for (var ai = 0; ai < ALGS.length; ai++) {
    var a = ALGS[ai];
    var hEmpty = lume.crypto.digestInit(a.name);
    ok(typeof hEmpty !== 'number' && hEmpty.length === 4, a.name + ' empty handle shape');
    var outEmpty = new Uint8Array(a.size);
    eq(lume.crypto.digestFinal(hEmpty, outEmpty), 0, a.name + ' empty final rc');
    eq(toHex(outEmpty, a.size), a.empty, a.name + ' empty digest');

    // "abc" fed byte-by-byte with subarray byteOffset
    var abcBacking = new Uint8Array([0xFF, 97, 98, 99, 0xEE]);
    var hAbc = lume.crypto.digestInit(a.name);
    ok(typeof hAbc !== 'number', a.name + ' abc handle');
    eq(lume.crypto.digestUpdate(hAbc, abcBacking.subarray(1, 2)), 0, a.name + ' update a');
    eq(lume.crypto.digestUpdate(hAbc, new Uint8Array(0)), 0, a.name + ' update 0-byte chunk');
    eq(lume.crypto.digestUpdate(hAbc, abcBacking.subarray(2, 3)), 0, a.name + ' update b');
    eq(lume.crypto.digestUpdate(hAbc, abcBacking.subarray(3, 4)), 0, a.name + ' update c');
    var outWrap = new Uint8Array(a.size + 8);
    outWrap.fill(0x5A);
    var outSub = outWrap.subarray(4, 4 + a.size);
    eq(lume.crypto.digestFinal(hAbc, outSub), 0, a.name + ' abc final rc');
    eq(toHex(outSub, a.size), a.abc, a.name + ' abc digest');
    eq(outWrap[3], 0x5A, a.name + ' sentinel before out');
    eq(outWrap[4 + a.size], 0x5A, a.name + ' sentinel after out');
  }

  // Multi-byte TypedArray chunk (Uint16Array LE bytes 'a','b' + 'c')
  var u16 = new Uint16Array([0x6261]);
  var hU16 = lume.crypto.digestInit('sha256');
  eq(lume.crypto.digestUpdate(hU16, u16), 0, 'u16 update');
  eq(lume.crypto.digestUpdate(hU16, fromAscii('c')), 0, 'c update');
  var u16Out = new Uint8Array(32);
  eq(lume.crypto.digestFinal(hU16, u16Out), 0, 'u16 final');
  eq(toHex(u16Out, 32), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'u16 sha256("abc")');

  // 3. Boundary vectors (0, 1, 55, 56, 63, 64, 65, 119, 128, 129 bytes) chunked in uneven steps
  var bVecs = ${JSON.stringify(BOUNDARY_VECTORS)};
  var chunkSteps = [1, 7, 13, 29];
  for (var bi = 0; bi < bVecs.length; bi++) {
    var bv = bVecs[bi];
    var raw = fromHex(bv.hex);
    for (var ai = 0; ai < ALGS.length; ai++) {
      var alg = ALGS[ai];
      var h = lume.crypto.digestInit(alg.name);
      ok(typeof h !== 'number', 'boundary handle ' + alg.name + ' len=' + bv.len);
      var off = 0, si = 0;
      while (off < raw.length) {
        var step = chunkSteps[si % chunkSteps.length];
        si++;
        var end = off + step < raw.length ? off + step : raw.length;
        eq(lume.crypto.digestUpdate(h, raw.subarray(off, end)), 0, 'boundary update');
        off = end;
      }
      var dOut = new Uint8Array(alg.size);
      eq(lume.crypto.digestFinal(h, dOut), 0, 'boundary final');
      eq(toHex(dOut, alg.size), bv[alg.name], 'boundary oracle ' + alg.name + ' len=' + bv.len);

      // Compare byte-for-byte against one-shot primitive
      if (alg.name !== 'sha256' || ${hasOneShotSha256}) {
        var oneOut = new Uint8Array(alg.size);
        eq(lume.crypto[alg.name](raw, oneOut), 0, 'oneshot ' + alg.name + ' len=' + bv.len);
        for (var k = 0; k < alg.size; k++) {
          eq(dOut[k], oneOut[k], 'stream==oneshot ' + alg.name + ' len=' + bv.len + ' byte ' + k);
        }
      }
    }
  }

  // 4. 64KB buffer: 1KB x 64 chunks + prime-sized 137B chunks + interleaved concurrent handles
  var big = new Uint8Array(65536);
  for (var i = 0; i < 65536; i++) big[i] = i & 0xff;
  var exp64k = ${JSON.stringify(EXP_64K)};

  var hS256 = lume.crypto.digestInit('sha256');
  var hMd5  = lume.crypto.digestInit('md5');
  var hSha1 = lume.crypto.digestInit('sha1');
  ok(typeof hS256 !== 'number' && typeof hMd5 !== 'number' && typeof hSha1 !== 'number', '3 concurrent handles');

  ${hasNativeHooks ? 'var preUp = __allocStats();' : ''}
  for (var off = 0; off < 65536; off += 1024) {
    var slice = big.subarray(off, off + 1024);
    eq(lume.crypto.digestUpdate(hS256, slice), 0, '64k sha256 update');
    eq(lume.crypto.digestUpdate(hMd5, slice), 0, '64k md5 update');
    eq(lume.crypto.digestUpdate(hSha1, slice), 0, '64k sha1 update');
  }
  ${hasNativeHooks ? 'var postUp = __allocStats(); eq(postUp.allocs, preUp.allocs, "zero malloc during digestUpdate");' : ''}

  var oSha1 = new Uint8Array(20);
  var oMd5  = new Uint8Array(16);
  var oS256 = new Uint8Array(32);
  ${hasNativeHooks ? 'var preFin = __allocStats();' : ''}
  eq(lume.crypto.digestFinal(hSha1, oSha1), 0, '64k sha1 final');
  eq(lume.crypto.digestFinal(hMd5, oMd5), 0, '64k md5 final');
  eq(lume.crypto.digestFinal(hS256, oS256), 0, '64k sha256 final');
  ${hasNativeHooks ? 'var postFin = __allocStats(); eq(postFin.allocs, preFin.allocs, "zero malloc during digestFinal");' : ''}

  eq(toHex(oS256, 32), exp64k.sha256, '64k sha256 match');
  eq(toHex(oMd5, 16), exp64k.md5, '64k md5 match');
  eq(toHex(oSha1, 20), exp64k.sha1, '64k sha1 match');

  if (${hasOneShotSha256}) {
    var one64 = new Uint8Array(32);
    eq(lume.crypto.sha256(big, one64), 0, '64k oneshot sha256');
    for (var i = 0; i < 32; i++) eq(oS256[i], one64[i], '64k stream vs oneshot byte ' + i);
  }

  // Prime-sized 137-byte chunks on 64KB
  var hPrime = lume.crypto.digestInit('sha256');
  for (var off = 0; off < 65536; off += 137) {
    var end = off + 137 < 65536 ? off + 137 : 65536;
    eq(lume.crypto.digestUpdate(hPrime, big.subarray(off, end)), 0, '137B chunk update');
  }
  var oPrime = new Uint8Array(32);
  eq(lume.crypto.digestFinal(hPrime, oPrime), 0, '137B chunk final');
  eq(toHex(oPrime, 32), exp64k.sha256, '137B chunk matches 64k sha256');

  // 5. Handle invalidation after digestFinal (repeat final, update after final, hostile tamper)
  var sentinel32 = new Uint8Array(32);
  sentinel32.fill(0xCC);
  eq(lume.crypto.digestFinal(hS256, sentinel32), -6, 'repeat digestFinal -> -6');
  eq(sentinel32[0], 0xCC, 'repeat digestFinal does not write out[0]');
  eq(sentinel32[31], 0xCC, 'repeat digestFinal does not write out[31]');
  eq(lume.crypto.digestUpdate(hS256, fromAscii('x')), -6, 'digestUpdate after final -> -6');
  // Hostile tamper: flip active word back to 1
  hS256[3] = 1;
  eq(lume.crypto.digestUpdate(hS256, fromAscii('x')), -6, 'tampered finalized handle update -> -6');
  eq(lume.crypto.digestFinal(hS256, sentinel32), -6, 'tampered finalized handle final -> -6');
  eq(sentinel32[0], 0xCC, 'tampered final does not touch out');

  // 6. Invalid arguments (algorithm, handle, chunk, out)
  eq(lume.crypto.digestInit(), -1, 'digestInit() -> -1');
  eq(lume.crypto.digestInit(null), -1, 'digestInit(null) -> -1');
  eq(lume.crypto.digestInit(123), -1, 'digestInit(123) -> -1');
  eq(lume.crypto.digestInit(''), -1, 'digestInit("") -> -1');
  eq(lume.crypto.digestInit('sha512'), -1, 'digestInit("sha512") -> -1');
  eq(lume.crypto.digestInit('SHA256'), -1, 'digestInit("SHA256") -> -1');

  var dummyChunk = fromAscii('abc');
  var dummyOut = new Uint8Array(32);
  eq(lume.crypto.digestUpdate(), -1, 'digestUpdate() -> -1');
  eq(lume.crypto.digestUpdate(null, dummyChunk), -1, 'digestUpdate(null) -> -1');
  eq(lume.crypto.digestUpdate(123, dummyChunk), -1, 'digestUpdate(123) -> -1');
  eq(lume.crypto.digestUpdate({}, dummyChunk), -1, 'digestUpdate({}) -> -1');
  eq(lume.crypto.digestUpdate(new Uint8Array(16), dummyChunk), -1, 'digestUpdate(Uint8Array) -> -1');
  eq(lume.crypto.digestUpdate(new Uint32Array(2), dummyChunk), -1, 'digestUpdate(short u32) -> -1');
  eq(lume.crypto.digestUpdate(new Uint32Array(4), dummyChunk), -1, 'digestUpdate(bad magic) -> -1');
  eq(lume.crypto.digestUpdate(new Uint32Array([0x4C554D44, 99, 1, 1]), dummyChunk), -1, 'digestUpdate(bad slot) -> -1');
  eq(lume.crypto.digestUpdate(new Uint32Array([0x4C554D44, 0, 999999, 1]), dummyChunk), -6, 'digestUpdate(stale gen) -> -6');

  eq(lume.crypto.digestFinal(), -1, 'digestFinal() -> -1');
  eq(lume.crypto.digestFinal(null, dummyOut), -1, 'digestFinal(null) -> -1');
  eq(lume.crypto.digestFinal(new Uint32Array(4), dummyOut), -1, 'digestFinal(bad magic) -> -1');

  // Bad chunk / bad out / short out leave handle valid!
  var hErr = lume.crypto.digestInit('sha256');
  eq(lume.crypto.digestUpdate(hErr, null), -1, 'update bad chunk null -> -1');
  eq(lume.crypto.digestUpdate(hErr, 'abc'), -1, 'update bad chunk string -> -1');
  eq(lume.crypto.digestUpdate(hErr, [1, 2, 3]), -1, 'update bad chunk array -> -1');
  eq(lume.crypto.digestUpdate(hErr, new DataView(new ArrayBuffer(4))), -1, 'update bad chunk DataView -> -1');
  eq(lume.crypto.digestUpdate(hErr, new ArrayBuffer(4)), -1, 'update bad chunk ArrayBuffer -> -1');
  eq(lume.crypto.digestUpdate(hErr, fromAscii('abc')), 0, 'update valid chunk after bad chunk');

  eq(lume.crypto.digestFinal(hErr, null), -1, 'final bad out null -> -1');
  eq(lume.crypto.digestFinal(hErr, new ArrayBuffer(32)), -1, 'final bad out ArrayBuffer -> -1');
  eq(lume.crypto.digestFinal(hErr, new Uint16Array(32)), -1, 'final bad out Uint16Array -> -1');
  eq(lume.crypto.digestFinal(hErr, new DataView(new ArrayBuffer(32))), -1, 'final bad out DataView -> -1');
  var short31 = new Uint8Array(31); short31.fill(0xDD);
  eq(lume.crypto.digestFinal(hErr, short31), -2, 'final short out 31 -> -2');
  eq(short31[0], 0xDD, 'short out untouched');
  eq(lume.crypto.digestFinal(hErr, new Uint8Array(0)), -2, 'final empty out -> -2');
  // Handle still valid after -1/-2 -> finalize into 32B buffer succeeds!
  var good32 = new Uint8Array(32);
  eq(lume.crypto.digestFinal(hErr, good32), 0, 'final succeeds after short out rejection');
  eq(toHex(good32, 32), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'valid digest after short out');

  // Short out for md5 (15) and sha1 (19)
  var hMShort = lume.crypto.digestInit('md5');
  var s15 = new Uint8Array(15); s15.fill(0xAA);
  eq(lume.crypto.digestFinal(hMShort, s15), -2, 'md5 short 15 -> -2');
  eq(s15[0], 0xAA, 'md5 short untouched');
  eq(lume.crypto.digestFinal(hMShort, new Uint8Array(16)), 0, 'md5 final 16 -> 0');

  var hSShort = lume.crypto.digestInit('sha1');
  var s19 = new Uint8Array(19); s19.fill(0xBB);
  eq(lume.crypto.digestFinal(hSShort, s19), -2, 'sha1 short 19 -> -2');
  eq(s19[0], 0xBB, 'sha1 short untouched');
  eq(lume.crypto.digestFinal(hSShort, new Uint8Array(20)), 0, 'sha1 final 20 -> 0');

  // 7. Pool capacity (16 slots), exhaustion (-5), recycling, and anti-aliasing after reuse
  var handles = [];
  for (var i = 0; i < 16; i++) {
    var hh = lume.crypto.digestInit(ALGS[i % 3].name);
    ok(typeof hh !== 'number', 'pool init #' + i);
    handles.push(hh);
  }
  eq(lume.crypto.digestInit('sha256'), -5, '17th init -> -5 (pool full)');
  eq(lume.crypto.digestInit('md5'), -5, '17th md5 init -> -5 (pool full)');
  eq(lume.crypto.digestInit('sha1'), -5, '17th sha1 init -> -5 (pool full)');

  // Free slot 5 via final -> one init succeeds, next is -5 again
  var oldSlot5 = handles[5];
  eq(lume.crypto.digestFinal(oldSlot5, new Uint8Array(32)), 0, 'free slot 5');
  var reused = lume.crypto.digestInit('sha256');
  ok(typeof reused !== 'number', 'reused slot init succeeds');
  eq(lume.crypto.digestInit('sha256'), -5, 'pool full again after reuse');

  // Tampering oldSlot5[3] = 1 after slot 5 was reused MUST STILL fail with -6 (generation mismatch)
  oldSlot5[3] = 1;
  eq(lume.crypto.digestUpdate(oldSlot5, fromAscii('poison')), -6, 'reused-slot stale handle rejected');
  // Reused handle itself is unaffected
  eq(lume.crypto.digestUpdate(reused, fromAscii('abc')), 0, 'reused handle update');
  var reusedOut = new Uint8Array(32);
  eq(lume.crypto.digestFinal(reused, reusedOut), 0, 'reused handle final');
  eq(toHex(reusedOut, 32), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'reused handle unpoisoned');

  // Clean up remaining 15 handles
  for (var i = 0; i < 16; i++) {
    if (i === 5) continue;
    eq(lume.crypto.digestFinal(handles[i], new Uint8Array(32)), 0, 'cleanup handle #' + i);
  }
})();
`;
}

// --- Part A: Real firmware C (lume_crypto.c + QuickJS-NG + ESP-IDF mbedTLS) ---
function compileAndRunC(tag, enableMd5Sha1, jsBody) {
  const mb = resolveMbedtlsRoot();
  const scratch = createScratchDir('r334-stream-');
  let built = null;
  try {
    const driverC = `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"
#include "mbedtls/platform.h"

extern void lume_crypto_register(JSContext *, JSValue);
extern void lume_crypto_digest_reset(void);

static long s_allocs = 0;
static long s_frees = 0;
static long s_live = 0;
static int s_fail_next_calloc = 0;

static void *test_calloc(size_t n, size_t sz) {
    if (s_fail_next_calloc > 0) {
        s_fail_next_calloc--;
        return NULL;
    }
    void *p = calloc(n, sz);
    if (p) {
        s_allocs++;
        s_live++;
    }
    return p;
}

static void test_free(void *p) {
    if (p) {
        s_frees++;
        s_live--;
    }
    free(p);
}

static JSValue js_alloc_stats(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)this_val; (void)argc; (void)argv;
    JSValue obj = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, obj, "allocs", JS_NewInt64(ctx, s_allocs));
    JS_SetPropertyStr(ctx, obj, "frees", JS_NewInt64(ctx, s_frees));
    JS_SetPropertyStr(ctx, obj, "live", JS_NewInt64(ctx, s_live));
    return obj;
}

static JSValue js_fail_next_calloc(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)this_val;
    int32_t n = 1;
    if (argc >= 1) JS_ToInt32(ctx, &n, argv[0]);
    s_fail_next_calloc = n;
    return JS_UNDEFINED;
}

static JSValue js_digest_reset(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
    (void)ctx; (void)this_val; (void)argc; (void)argv;
    lume_crypto_digest_reset();
    return JS_UNDEFINED;
}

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

    mbedtls_platform_set_calloc_free(test_calloc, test_free);

    JSRuntime *rt = JS_NewRuntime();
    JSContext *ctx = JS_NewContext(rt);
    JSValue global = JS_GetGlobalObject(ctx);
    JSValue lume = JS_NewObject(ctx);
    lume_crypto_register(ctx, lume);
    JS_SetPropertyStr(ctx, global, "lume", lume);
    JS_SetPropertyStr(ctx, global, "__allocStats", JS_NewCFunction(ctx, js_alloc_stats, "__allocStats", 0));
    JS_SetPropertyStr(ctx, global, "__failNextCalloc", JS_NewCFunction(ctx, js_fail_next_calloc, "__failNextCalloc", 1));
    JS_SetPropertyStr(ctx, global, "__digestReset", JS_NewCFunction(ctx, js_digest_reset, "__digestReset", 0));
    JS_FreeValue(ctx, global);

    JSValue res = JS_Eval(ctx, src, (size_t)len, "r334_stream_c.js", JS_EVAL_TYPE_GLOBAL);
    int exit_code = 0;
    if (JS_IsException(res)) {
        JSValue ex = JS_GetException(ctx);
        const char *msg = JS_ToCString(ctx, ex);
        fprintf(stderr, "C STREAM harness (%s) error: %s\\n", ${JSON.stringify(tag)}, msg ? msg : "unknown");
        JS_FreeCString(ctx, msg);
        JS_FreeValue(ctx, ex);
        exit_code = 1;
    } else {
        JS_FreeValue(ctx, res);
    }

    JS_FreeContext(ctx);
    lume_crypto_digest_reset();
    JS_FreeRuntime(rt);
    free(src);

    if (exit_code == 0 && s_live != 0) {
        fprintf(stderr, "C STREAM harness (%s) LEAK: live=%ld (allocs=%ld frees=%ld)\\n",
                ${JSON.stringify(tag)}, s_live, s_allocs, s_frees);
        return 1;
    }
    return exit_code;
}
`;
    const jsPath = path.join(scratch, 'stream_cases.js');
    fs.writeFileSync(jsPath, jsBody);

    const mbSources = ['sha256.c', 'md.c', 'aes.c', 'platform.c', 'platform_util.c', 'constant_time.c'];
    let configContent =
      '#include "r91_crypto_mbedtls_config.h"\n' +
      '#define MBEDTLS_PLATFORM_MEMORY\n';
    if (enableMd5Sha1) {
      configContent += '#define MBEDTLS_MD5_C\n#define MBEDTLS_SHA1_C\n';
      mbSources.push('md5.c', 'sha1.c');
    }

    built = buildHostBinary({
      name: enableMd5Sha1 ? 'r334_stream_enabled' : 'r334_stream_disabled',
      driverSource: driverC,
      driverFilename: 'stream_host.c',
      sources: [path.join(root, 'firmware/components/lume-crypto/lume_crypto.c')],
      cflags: ['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char'],
      mbedtls: {
        root: mb,
        configFile: enableMd5Sha1 ? 'r334_stream_enabled_config.h' : 'r334_stream_disabled_config.h',
        configContent,
        configIncludeDirs: [path.join(__dirname, 'lib')],
        sources: mbSources,
      },
      ldflags: ['-lm', '-lpthread', '-ldl'],
    });
    const r = spawnSync(built.binPath, [jsPath], { stdio: 'inherit' });
    assert.equal(r.status, 0, 'run native C stream host cases (' + tag + ')');
  } finally {
    if (built) built.cleanup();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

check('native C (SHA-256 + MD5 + SHA-1 enabled): streaming vectors, 64KB, zero-malloc update/final, error codes, pool recycling', () => {
  const nativeExtra = `
(function () {
  function eq(a, b, msg) { if (a !== b) throw new Error('native-extra: ' + msg + ' (got ' + a + ', expected ' + b + ')'); }
  function fromAscii(s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function toHex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += ('0' + b[i].toString(16)).slice(-2); return s; }

  // 1. mbedTLS error pass-through: inject calloc failure -> MBEDTLS_ERR_MD_ALLOC_FAILED (-0x5180 = -20864)
  var beforeFail = __allocStats();
  __failNextCalloc(1);
  var rcFail = lume.crypto.digestInit('sha256');
  eq(rcFail, -0x5180, 'mbedtls_md_setup alloc failure passes through verbatim (-0x5180)');
  eq(__allocStats().live, beforeFail.live, 'failed digestInit leaks zero mbedTLS allocs');

  // 2. Runtime reset leak-free cleanup: leave 10 handles open, call __digestReset() -> live === 0
  var leaked = [];
  for (var i = 0; i < 10; i++) {
    var h = lume.crypto.digestInit(i % 2 === 0 ? 'sha256' : 'md5');
    if (typeof h === 'number') throw new Error('expected handle before reset');
    leaked.push(h);
  }
  if (__allocStats().live < 10) throw new Error('expected >= 10 live mbedTLS allocs before reset');
  __digestReset();
  eq(__allocStats().live, 0, 'lume_crypto_digest_reset frees all live mbedTLS contexts');
  for (var i = 0; i < leaked.length; i++) {
    eq(lume.crypto.digestUpdate(leaked[i], fromAscii('a')), -6, 'pre-reset handle update -> -6');
    eq(lume.crypto.digestFinal(leaked[i], new Uint8Array(32)), -6, 'pre-reset handle final -> -6');
  }
  // Pool is completely empty again -> all 16 slots available (and left un-finalized to test teardown in main())
  for (var i = 0; i < 16; i++) {
    var h2 = lume.crypto.digestInit('sha1');
    if (typeof h2 === 'number') throw new Error('post-reset pool init #' + i + ' failed: ' + h2);
  }
  eq(lume.crypto.digestInit('sha1'), -5, 'post-reset 17th init -> -5');

  // 3. Existing one-shot crypto members non-regression smoke
  var s256 = new Uint8Array(32);
  eq(lume.crypto.sha256(fromAscii('abc'), s256), 0, 'sha256 smoke');
  eq(toHex(s256), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'sha256 hex');
  var m = new Uint8Array(16);
  eq(lume.crypto.md5(fromAscii('abc'), m), 0, 'md5 smoke');
  eq(toHex(m), '900150983cd24fb0d6963f7d28e17f72', 'md5 hex');
  var s1 = new Uint8Array(20);
  eq(lume.crypto.sha1(fromAscii('abc'), s1), 0, 'sha1 smoke');
  eq(toHex(s1), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'sha1 hex');
  var hm = new Uint8Array(32);
  eq(lume.crypto.hmacSha256(fromAscii('Jefe'), fromAscii('what do ya want for nothing?'), hm), 0, 'hmac smoke');
  eq(toHex(hm), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843', 'hmac hex');
  eq(lume.crypto.crc32(fromAscii('123456789')), 0xCBF43926, 'crc32 smoke');
  var k = new Uint8Array(16), iv = new Uint8Array(16), pt = fromAscii('Lume-r334');
  var ct = new Uint8Array(pt.length), dec = new Uint8Array(pt.length);
  eq(lume.crypto.aesCtr(k, iv, pt, ct), 0, 'aesCtr enc');
  eq(lume.crypto.aesCtr(k, iv, ct, dec), 0, 'aesCtr dec');
  for (var i = 0; i < pt.length; i++) eq(dec[i], pt[i], 'aesCtr roundtrip byte ' + i);
})();
`;
  compileAndRunC(
    'enabled',
    true,
    buildContractScript('native-c-enabled', { hasOneShotSha256: true, hasNativeHooks: true }) + nativeExtra
  );
});

check('native C (MBEDTLS_MD5_C & MBEDTLS_SHA1_C disabled): digestInit returns -4 while sha256 still works', () => {
  compileAndRunC('disabled', false, `
(function () {
  function eq(a, b, msg) { if (a !== b) throw new Error('disabled: ' + msg + ' (got ' + a + ', expected ' + b + ')'); }
  function toHex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += ('0' + b[i].toString(16)).slice(-2); return s; }
  eq(lume.crypto.digestInit('md5'), -4, 'disabled md5 -> -4');
  eq(lume.crypto.digestInit('sha1'), -4, 'disabled sha1 -> -4');
  var h = lume.crypto.digestInit('sha256');
  if (typeof h === 'number') throw new Error('sha256 should remain available: ' + h);
  eq(lume.crypto.digestUpdate(h, new Uint8Array([97, 98, 99])), 0, 'sha256 update');
  var out = new Uint8Array(32);
  eq(lume.crypto.digestFinal(h, out), 0, 'sha256 final');
  eq(toHex(out), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'sha256 abc');
})();
`);
});

// --- Part B: Host prelude_runner.js ---
check('prelude_runner.js: streaming digestInit/Update/Final matches full contract', () => {
  runApp(buildContractScript('prelude-runner', { hasOneShotSha256: false, hasNativeHooks: false }));
});

// --- Part C: Browser website/playground/runtime.js ---
check('website/playground/runtime.js: pure-JS streaming digestInit/Update/Final matches full contract', () => {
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
  const sess = sandbox.LumePlaygroundSession(
    buildContractScript('playground-runtime', { hasOneShotSha256: false, hasNativeHooks: false }),
    () => {},
    {}
  );
  if (sess && typeof sess.stop === 'function') sess.stop();
});

// --- Part D: Consumer examples/crypto_check streaming 64KB comparison ---
check('examples/crypto_check: 64KB streaming SHA-256 matches one-shot (STREAM MATCH) and shows MD5/SHA-1 prefixes', () => {
  const appSrc = fs.readFileSync(path.join(root, 'examples/crypto_check/app.js'), 'utf8');
  const sha256Injected = (data, out) => {
    const src = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const d = nodeCrypto.createHash('sha256').update(src).digest();
    for (let i = 0; i < 32; i++) out[i] = d[i];
    return 0;
  };
  const uiMatch = runApp(appSrc, { crypto: { sha256: sha256Injected } });
  const stMatch = uiMatch.ctx.measure();
  assert.equal(stMatch.streamSha, EXP_64K.sha256.slice(0, 16) + ' STREAM MATCH');
  assert.equal(stMatch.streamAux, 'MD5 ' + EXP_64K.md5.slice(0, 8) + '  SHA1 ' + EXP_64K.sha1.slice(0, 8));

  // Verify MISMATCH branch fires when one-shot disagrees with streaming
  const brokenSha256 = (data, out) => {
    sha256Injected(data, out);
    out[31] ^= 0xff;
    return 0;
  };
  const uiMis = runApp(appSrc, { crypto: { sha256: brokenSha256 } });
  const stMis = uiMis.ctx.measure();
  assert.equal(stMis.streamSha, EXP_64K.sha256.slice(0, 16) + ' STREAM MISMATCH');

  // Verify missing-function guard renders 'stream n/a' without throwing
  const uiNa = runApp(appSrc, { crypto: { digestInit: undefined, digestUpdate: undefined, digestFinal: undefined } });
  const stNa = uiNa.ctx.measure();
  assert.equal(stNa.streamSha, 'stream n/a');
  assert.equal(stNa.streamAux, 'stream n/a');
});

// --- Part E: Static surface registration & .d.ts check ---
check('static surface: .d.ts, lume_crypto.c, lume_crypto.h, lume_engine.c wire streaming digest and reset', () => {
  const dts = fs.readFileSync(path.join(root, 'runtime/types/lume.d.ts'), 'utf8');
  for (const sym of ['function digestInit(', 'function digestUpdate(', 'function digestFinal(']) {
    assert.ok(dts.includes(sym), 'lume.d.ts includes ' + sym);
  }
  const cSrc = fs.readFileSync(path.join(root, 'firmware/components/lume-crypto/lume_crypto.c'), 'utf8');
  for (const sym of ['"digestInit"', '"digestUpdate"', '"digestFinal"', 'lume_crypto_digest_reset', 'mbedtls_md_setup', 'mbedtls_md_starts', 'mbedtls_md_update', 'mbedtls_md_finish', 'mbedtls_md_free']) {
    assert.ok(cSrc.includes(sym), 'lume_crypto.c includes ' + sym);
  }
  const engSrc = fs.readFileSync(path.join(root, 'firmware/components/lume-engine/lume_engine.c'), 'utf8');
  assert.ok((engSrc.match(/lume_crypto_digest_reset\(\);/g) || []).length >= 3, 'lume_engine.c calls lume_crypto_digest_reset on teardown');
});

console.log('ALL R334 CRYPTO STREAM HARNESS CASES PASSED');
