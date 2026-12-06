// r331 host harness for lume.base64 (encode, decode, encodedLength).
// Runs the full contract test suite against BOTH:
//   1) tests/lib/prelude_runner.js (host pure-JS implementation), and
//   2) the real firmware C source (firmware/components/lume-crypto/lume_crypto.c)
//      compiled into a QuickJS-NG host binary, with Node Buffer as independent
//      oracle across 200 deterministic random payloads + luna texture check.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const { buildSync } = require('../tools/lume/node_modules/esbuild');

const root = path.resolve(__dirname, '..');

function check(name, fn) {
  fn();
  console.log('PASS ' + name);
}

// Deterministic PRNG (LCG) for reproducible 200-case oracle vectors.
function makeRng(seed) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return (x >>> 24) & 0xff;
  };
}

// Generate 200 deterministic random oracle cases using Node Buffer.
const rng = makeRng(0x52333331);
const oracleCases = [];
for (let i = 0; i < 200; i++) {
  const len = i < 16 ? i : ((rng() << 2) | (rng() & 3)) % 300;
  const raw = Buffer.allocUnsafe(len);
  for (let j = 0; j < len; j++) raw[j] = rng();
  oracleCases.push({
    hex: raw.toString('hex'),
    b64: raw.toString('base64'),
  });
}

// Shared JS test body evaluated inside BOTH prelude_runner (vm) and QuickJS-NG C host.
function buildSuiteScript(tag, casesJson, moonB64Json) {
  return `
(function () {
  function fail(msg) { throw new Error(${JSON.stringify(tag)} + ': ' + msg); }
  function eq(a, b, msg) { if (a !== b) fail(msg + ' (got ' + a + ', expected ' + b + ')'); }
  function ok(cond, msg) { if (!cond) fail(msg); }
  function toAscii(bytes, len) {
    var s = '';
    for (var i = 0; i < len; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }
  function fromAscii(str) {
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) out[i] = str.charCodeAt(i);
    return out;
  }
  function fromHex(hex) {
    var out = new Uint8Array(hex.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function bytesEq(a, b, len) {
    for (var i = 0; i < len; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  // 1. API surface and encodedLength(0..7) + invalid inputs.
  ok(lume && typeof lume.base64 === 'object' && lume.base64 !== null, 'lume.base64 object exists');
  eq(typeof lume.base64.encode, 'function', 'encode is function');
  eq(typeof lume.base64.decode, 'function', 'decode is function');
  eq(typeof lume.base64.encodedLength, 'function', 'encodedLength is function');

  var expectedLens = [0, 4, 4, 4, 8, 8, 8, 12];
  for (var n = 0; n < expectedLens.length; n++) {
    eq(lume.base64.encodedLength(n), expectedLens[n], 'encodedLength(' + n + ')');
  }
  eq(lume.base64.encodedLength(-1), -1, 'encodedLength(-1)');
  eq(lume.base64.encodedLength(1.5), -1, 'encodedLength(1.5)');
  eq(lume.base64.encodedLength(NaN), -1, 'encodedLength(NaN)');
  eq(lume.base64.encodedLength(Infinity), -1, 'encodedLength(Infinity)');
  eq(lume.base64.encodedLength('3'), -1, 'encodedLength("3")');
  eq(lume.base64.encodedLength(), -1, 'encodedLength()');
  eq(lume.base64.encodedLength(null), -1, 'encodedLength(null)');

  // 2. RFC 4648 test vectors (encode + decode roundtrip) + 1024-byte random roundtrip.
  var rfc = [
    ['', ''],
    ['f', 'Zg=='],
    ['fo', 'Zm8='],
    ['foo', 'Zm9v'],
    ['foob', 'Zm9vYg=='],
    ['fooba', 'Zm9vYmE='],
    ['foobar', 'Zm9vYmFy'],
  ];
  for (var r = 0; r < rfc.length; r++) {
    var plain = fromAscii(rfc[r][0]);
    var expB64 = rfc[r][1];
    var encOut = new Uint8Array(expB64.length);
    var encN = lume.base64.encode(plain, encOut);
    eq(encN, expB64.length, 'rfc encode len ' + r);
    eq(toAscii(encOut, encN), expB64, 'rfc encode str ' + r);

    // Decode from TypedArray
    var decOut = new Uint8Array(plain.length);
    var decN = lume.base64.decode(encOut, decOut);
    eq(decN, plain.length, 'rfc decode bytes len ' + r);
    ok(bytesEq(decOut, plain, plain.length), 'rfc decode bytes ' + r);

    // Decode from string
    var decOutS = new Uint8Array(plain.length);
    var decNS = lume.base64.decode(expB64, decOutS);
    eq(decNS, plain.length, 'rfc decode str len ' + r);
    ok(bytesEq(decOutS, plain, plain.length), 'rfc decode str ' + r);
  }

  // Random 1024-byte roundtrip
  var rand1k = new Uint8Array(1024);
  var rx = 0x12345678;
  for (var i = 0; i < 1024; i++) {
    rx = (Math.imul(rx, 1664525) + 1013904223) >>> 0;
    rand1k[i] = (rx >>> 24) & 0xff;
  }
  var enc1k = new Uint8Array(lume.base64.encodedLength(1024));
  eq(lume.base64.encode(rand1k, enc1k), enc1k.length, '1024B encode len');
  var dec1k = new Uint8Array(1024);
  eq(lume.base64.decode(enc1k, dec1k), 1024, '1024B decode len');
  ok(bytesEq(dec1k, rand1k, 1024), '1024B roundtrip exact');

  // 3. Subarray byteOffset honoured (both src and out) + multi-byte TypedArray src.
  var bigSrc = new Uint8Array(32);
  for (var i = 0; i < 32; i++) bigSrc[i] = 0xAA;
  var foobar = fromAscii('foobar');
  bigSrc.set(foobar, 7);
  var bigOut = new Uint8Array(32);
  bigOut.fill(0x55);
  var subSrc = bigSrc.subarray(7, 13);
  var subOut = bigOut.subarray(5, 13);
  eq(lume.base64.encode(subSrc, subOut), 8, 'subarray encode len');
  eq(toAscii(subOut, 8), 'Zm9vYmFy', 'subarray encode content');
  eq(bigOut[4], 0x55, 'encode sentinel before out untouched');
  eq(bigOut[13], 0x55, 'encode sentinel after out untouched');

  var decBig = new Uint8Array(32);
  decBig.fill(0x77);
  var decSub = decBig.subarray(6, 12);
  eq(lume.base64.decode(subOut, decSub), 6, 'subarray decode len');
  eq(toAscii(decSub, 6), 'foobar', 'subarray decode content');
  eq(decBig[5], 0x77, 'decode sentinel before out untouched');
  eq(decBig[12], 0x77, 'decode sentinel after out untouched');

  // Multi-byte TypedArray (Uint16Array) as src
  var u16 = new Uint16Array([0x6F66]); // LE bytes: 'f', 'o'
  var u16Out = new Uint8Array(4);
  eq(lume.base64.encode(u16, u16Out), 4, 'Uint16Array encode len');
  eq(toAscii(u16Out, 4), 'Zm8=', 'Uint16Array encode LE bytes');

  // 4. Decode whitespace, optional padding, urlSafe, invalid chars, bad padding, out too small.
  var wsOut = new Uint8Array(16);
  eq(lume.base64.decode('Zm 9v\\r\\nYm\\tFy\\n', wsOut), 6, 'decode whitespace len');
  eq(toAscii(wsOut, 6), 'foobar', 'decode whitespace content');
  eq(lume.base64.decode('   \\r\\n\\t  ', wsOut), 0, 'decode whitespace-only -> 0');

  // No padding
  eq(lume.base64.decode('Zm9vYg', wsOut), 4, 'decode unpadded q=2 len');
  eq(toAscii(wsOut, 4), 'foob', 'decode unpadded q=2 content');
  eq(lume.base64.decode('Zm9vYmE', wsOut), 5, 'decode unpadded q=3 len');
  eq(toAscii(wsOut, 5), 'fooba', 'decode unpadded q=3 content');

  // urlSafe: bytes [0xfb, 0xff, 0xbf] -> standard '+/+/', urlSafe '-_-_'
  var urlBytes = new Uint8Array([0xfb, 0xff, 0xbf]);
  var stdEnc = new Uint8Array(4);
  eq(lume.base64.encode(urlBytes, stdEnc), 4, 'encode +/+/ len');
  eq(toAscii(stdEnc, 4), '+/+/', 'encode +/+/');
  var uOut = new Uint8Array(4);
  eq(lume.base64.decode('-_-_', uOut), -1, 'urlSafe chars rejected by default');
  eq(lume.base64.decode('-_-_', uOut, { urlSafe: false }), -1, 'urlSafe:false rejects -_');
  eq(lume.base64.decode('-_-_', uOut, { urlSafe: true }), 3, 'urlSafe:true accepts -_');
  ok(bytesEq(uOut, urlBytes, 3), 'urlSafe:true decoded bytes match');
  eq(lume.base64.decode('+/+/', uOut, { urlSafe: true }), 3, 'urlSafe:true also accepts +/');
  ok(bytesEq(uOut, urlBytes, 3), 'urlSafe:true +/ bytes match');
  eq(lume.base64.decode('Zm9v', uOut, null), 3, 'null opts accepted');
  eq(lume.base64.decode('Zm9v', uOut, undefined), 3, 'undefined opts accepted');
  eq(lume.base64.decode('Zm9v', uOut, {}), 3, 'empty opts accepted');
  eq(lume.base64.decode('Zm9v', uOut, 123), -1, 'non-object opts -> -1');
  eq(lume.base64.decode('Zm9v', uOut, []), -1, 'array opts -> -1');
  eq(lume.base64.decode('Zm9v', uOut, { urlSafe: 'yes' }), -1, 'non-bool urlSafe -> -1');

  // Unknown characters -> -1
  eq(lume.base64.decode('Zm9v!', wsOut), -1, 'unknown char ! -> -1');
  eq(lume.base64.decode('Zg==!', wsOut), -1, 'unknown char after pad -> -1');
  eq(lume.base64.decode('Zm9v\\u00e9', wsOut), -1, 'non-ASCII string -> -1');
  eq(lume.base64.decode('Zm9v\\0', wsOut), -1, 'embedded NUL -> -1');

  // Bad padding / length % 4 == 1 -> -2
  eq(lume.base64.decode('Zg=', wsOut), -2, 'bad padding Zg= -> -2');
  eq(lume.base64.decode('Z', wsOut), -2, 'len%4==1 Z -> -2');
  eq(lume.base64.decode('Zm9vYg=', wsOut), -2, 'bad padding Zm9vYg= -> -2');
  eq(lume.base64.decode('Zm9vY', wsOut), -2, 'len%4==1 Zm9vY -> -2');
  eq(lume.base64.decode('=', wsOut), -2, 'lone = -> -2');
  eq(lume.base64.decode('====', wsOut), -2, '==== -> -2');
  eq(lume.base64.decode('Zg=a', wsOut), -2, 'data after pad Zg=a -> -2');
  eq(lume.base64.decode('Zm9vYmE==', wsOut), -2, 'excess pad Zm9vYmE== -> -2');
  eq(lume.base64.decode('Zg==Zg==', wsOut), -2, 'concatenated padded -> -2');

  // Out exact vs 1 byte too small -> -3
  var tightDec = new Uint8Array(5);
  eq(lume.base64.decode('Zm9vYmFy', tightDec), -3, 'decode out 1B short -> -3');
  var exactDec = new Uint8Array(6);
  eq(lume.base64.decode('Zm9vYmFy', exactDec), 6, 'decode out exact -> 6');

  var tightEnc = new Uint8Array(7);
  tightEnc.fill(0xCC);
  eq(lume.base64.encode(foobar, tightEnc), -3, 'encode out 1B short -> -3');
  eq(tightEnc[0], 0xCC, 'encode -3 does not write out');
  var exactEnc = new Uint8Array(8);
  eq(lume.base64.encode(foobar, exactEnc), 8, 'encode out exact -> 8');

  // 5. Type validation for src and out.
  eq(lume.base64.encode([1, 2, 3], new Uint8Array(8)), -1, 'encode plain array src -> -1');
  eq(lume.base64.encode('foo', new Uint8Array(8)), -1, 'encode string src -> -1');
  eq(lume.base64.encode(foobar, [0, 0, 0, 0, 0, 0, 0, 0]), -1, 'encode plain array out -> -1');
  eq(lume.base64.encode(foobar, new Uint16Array(8)), -1, 'encode Uint16Array out -> -1');
  eq(lume.base64.encode(foobar, new ArrayBuffer(8)), -1, 'encode ArrayBuffer out -> -1');
  eq(lume.base64.encode(foobar, new DataView(new ArrayBuffer(8))), -1, 'encode DataView out -> -1');
  eq(lume.base64.encode(), -1, 'encode missing args -> -1');

  eq(lume.base64.decode('Zm9v', [0, 0, 0]), -1, 'decode plain array out -> -1');
  eq(lume.base64.decode('Zm9v', new Uint16Array(4)), -1, 'decode Uint16Array out -> -1');
  eq(lume.base64.decode('Zm9v', new ArrayBuffer(4)), -1, 'decode ArrayBuffer out -> -1');
  eq(lume.base64.decode(12345, new Uint8Array(4)), -1, 'decode number src -> -1');
  eq(lume.base64.decode([65, 65, 65, 65], new Uint8Array(4)), -1, 'decode plain array src -> -1');
  eq(lume.base64.decode(), -1, 'decode missing args -> -1');

  // 6. Boundaries: 0, 1, 2, 3 bytes; overlap; 8 MiB + 1 decode limit.
  for (var blen = 0; blen <= 3; blen++) {
    var bsrc = new Uint8Array(blen);
    for (var j = 0; j < blen; j++) bsrc[j] = (j * 73 + 17) & 0xff;
    var bout = new Uint8Array(lume.base64.encodedLength(blen));
    eq(lume.base64.encode(bsrc, bout), bout.length, 'boundary encode len ' + blen);
    var bdec = new Uint8Array(blen);
    eq(lume.base64.decode(bout, bdec), blen, 'boundary decode len ' + blen);
    ok(bytesEq(bdec, bsrc, blen), 'boundary roundtrip ' + blen);
  }
  // Overlap defense
  var ov = new Uint8Array(16);
  ov.set(foobar, 0);
  eq(lume.base64.encode(ov.subarray(0, 6), ov.subarray(0, 8)), -2, 'encode overlap -> -2');
  // Decode exact in-place allowed; partial overlap rejected with -2
  var ip = fromAscii('Zm9vYmFy');
  eq(lume.base64.decode(ip, ip), 6, 'decode exact in-place succeeds');
  eq(toAscii(ip, 6), 'foobar', 'decode exact in-place content');
  var ovd = new Uint8Array(16);
  ovd.set(fromAscii('Zm9vYmFy'), 0);
  eq(lume.base64.decode(ovd.subarray(0, 8), ovd.subarray(2, 10)), -2, 'decode partial overlap -> -2');

  // 8 MiB + 1 decode limit -> -2 (TypedArray)
  var huge = new Uint8Array(8 * 1024 * 1024 + 1);
  eq(lume.base64.decode(huge, new Uint8Array(8)), -2, 'decode > 8 MiB TypedArray -> -2');

  // 7. 200 random oracle vectors compared byte-for-byte against Node Buffer.
  var cases = ${casesJson};
  for (var c = 0; c < cases.length; c++) {
    var raw = fromHex(cases[c].hex);
    var exp = cases[c].b64;
    var ebuf = new Uint8Array(lume.base64.encodedLength(raw.length));
    var en = lume.base64.encode(raw, ebuf);
    eq(en, exp.length, 'oracle encode len #' + c);
    eq(toAscii(ebuf, en), exp, 'oracle encode match #' + c);

    var dbuf = new Uint8Array(raw.length);
    var dn = lume.base64.decode(exp, dbuf);
    eq(dn, raw.length, 'oracle decode str len #' + c);
    ok(bytesEq(dbuf, raw, raw.length), 'oracle decode str bytes #' + c);

    var dbuf2 = new Uint8Array(raw.length);
    var dn2 = lume.base64.decode(ebuf, dbuf2);
    eq(dn2, raw.length, 'oracle decode bytes len #' + c);
    ok(bytesEq(dbuf2, raw, raw.length), 'oracle decode bytes #' + c);
  }

  // Optional Luna texture decode check (65,536 bytes from 87,384-char base64)
  var moonB64 = ${moonB64Json};
  if (moonB64) {
    var moonOut = new Uint8Array(65536);
    var moonN = lume.base64.decode(moonB64, moonOut);
    eq(moonN, 65536, 'luna MOON_TEX decode len');
    // Compare checksum against reference JS decoder
    var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var lut = {};
    for (var k = 0; k < chars.length; k++) lut[chars[k]] = k;
    var ref = new Uint8Array(65536), rn = 0, rv = 0, rbits = 0;
    for (var k = 0; k < moonB64.length; k++) {
      var q = lut[moonB64[k]];
      if (q === undefined) break;
      rv = (rv << 6) | q;
      rbits += 6;
      if (rbits >= 8) { rbits -= 8; ref[rn++] = (rv >> rbits) & 255; }
    }
    eq(rn, 65536, 'luna JS ref len');
    ok(bytesEq(moonOut, ref, 65536), 'luna native decode matches JS ref byte-for-byte');
  }
})();
`;
}

// Extract MOON_TEX.base64 for cross-checking both host and C decoders.
const moonTexSrc = fs.readFileSync(path.join(root, 'examples/luna/moon_tex.js'), 'utf8');
const moonMatch = moonTexSrc.match(/base64:'([^']+)'/);
assert.ok(moonMatch, 'extract MOON_TEX.base64');
const moonB64 = moonMatch[1];

// --- Part A: Host prelude_runner.js verification ---
check('prelude_runner: lume.base64 full contract + 200 Buffer oracle cases + luna texture', () => {
  const script = buildSuiteScript('host-prelude', JSON.stringify(oracleCases), JSON.stringify(moonB64));
  runApp(script);
});

// Verify 8 MiB + 1 string input on host runner as well.
check('prelude_runner: decode > 8 MiB string returns -2', () => {
  runApp(`
    var s = 'A'.repeat(8 * 1024 * 1024 + 1);
    if (lume.base64.decode(s, new Uint8Array(8)) !== -2) throw new Error('expected -2');
  `);
});

// --- Part B: Real firmware C implementation compiled with QuickJS-NG ---
check('native C (lume_crypto.c + QuickJS-NG): full contract + 200 Buffer oracle cases + luna texture', () => {
  const qjs = path.join(root, 'firmware/components/quickjs-ng');
  const mb = process.env.LUME_MBEDTLS_ROOT || '/opt/esp/esp-idf/components/mbedtls/mbedtls';
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-r331-b64-'));
  try {
    const driverC = `
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"

extern void lume_crypto_register(JSContext *, JSValue);
extern void lume_base64_register(JSContext *, JSValue);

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
    lume_base64_register(ctx, lume);
    JS_SetPropertyStr(ctx, global, "lume", lume);
    JS_FreeValue(ctx, global);

    JSValue res = JS_Eval(ctx, src, (size_t)len, "r331_base64_c.js", JS_EVAL_TYPE_GLOBAL);
    if (JS_IsException(res)) {
        JSValue ex = JS_GetException(ctx);
        const char *msg = JS_ToCString(ctx, ex);
        fprintf(stderr, "C BASE64 harness error: %s\\n", msg ? msg : "unknown");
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
    const driverPath = path.join(scratch, 'b64_host.c');
    const jsPath = path.join(scratch, 'b64_cases.js');
    const binPath = path.join(scratch, 'b64_host');
    fs.writeFileSync(driverPath, driverC);

    // Include string > 8 MiB check and lume.crypto non-regression check in C QuickJS too.
    const cScript =
      buildSuiteScript('native-c-qjs', JSON.stringify(oracleCases), JSON.stringify(moonB64)) +
      `
(function () {
  var s = 'A'.repeat(8 * 1024 * 1024 + 1);
  if (lume.base64.decode(s, new Uint8Array(8)) !== -2) throw new Error('C > 8 MiB string expected -2');
  if (typeof lume.crypto.sha256 !== 'function') throw new Error('lume.crypto.sha256 missing');
  if (typeof lume.crypto.hmacSha256 !== 'function') throw new Error('lume.crypto.hmacSha256 missing');
  if (typeof lume.crypto.crc32 !== 'function') throw new Error('lume.crypto.crc32 missing');
  if (typeof lume.crypto.aesCtr !== 'function') throw new Error('lume.crypto.aesCtr missing');
})();
`;
    fs.writeFileSync(jsPath, cScript);

    const cc = process.env.CC || 'cc';
    const args = [
      '-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char',
      '-DMBEDTLS_CONFIG_FILE="r91_crypto_mbedtls_config.h"',
      `-I${path.join(__dirname, 'lib')}`,
      `-I${qjs}`,
      `-I${path.join(mb, 'include')}`,
      driverPath,
      path.join(root, 'firmware/components/lume-crypto/lume_crypto.c'),
      ...['sha256.c', 'md.c', 'aes.c', 'platform_util.c', 'constant_time.c'].map(p => path.join(mb, 'library', p)),
      ...['quickjs.c', 'dtoa.c', 'libregexp.c', 'libunicode.c'].map(p => path.join(qjs, p)),
      '-o', binPath, '-lm', '-lpthread', '-ldl',
    ];
    let r = spawnSync(cc, args, { stdio: 'inherit' });
    assert.equal(r.status, 0, 'compile native C base64 host binary');
    r = spawnSync(binPath, [jsPath], { stdio: 'inherit' });
    assert.equal(r.status, 0, 'run native C base64 host cases');
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

// --- Part C: examples/luna consumer equivalence (native path vs fallback path) ---
check('examples/luna: native lume.base64.decode path matches fallback JS pixel-for-pixel', () => {
  const bundled = buildSync({
    entryPoints: [path.join(root, 'examples/luna/app.js')],
    bundle: true, format: 'cjs', platform: 'neutral', target: 'es2020',
    write: false, minify: false,
  }).outputFiles[0].text;

  function evalLuna(withNativeBase64) {
    let decodeCalls = 0;
    const base64Impl = withNativeBase64 ? (() => {
      const h = runApp('');
      return {
        decode(src, out, opts) {
          decodeCalls++;
          return h.lume.base64.decode(src, out, opts);
        },
      };
    })() : undefined;

    const mod = { exports: {} };
    const lume = {
      system: { time: () => 0, setInterval: () => 1, clearInterval: () => {} },
      gesture: { on: () => {} },
      app: { onPause() {}, onResume() {} },
    };
    if (base64Impl) lume.base64 = base64Impl;
    function signal(v) { return Object.assign(() => v, { set(x) { v = x; } }); }
    vm.runInNewContext(bundled, {
      module: mod, exports: mod.exports, Uint8Array, Uint16Array, Math, Date,
      View: () => 1, Canvas: () => 2, signal, lume,
    }, { timeout: 10000 });
    mod.exports.luRender();
    return { pixels: mod.exports.luPixels, sample0: mod.exports.luSample(0, 0), sample90: mod.exports.luSample(90, 0), decodeCalls };
  }

  const nat = evalLuna(true);
  const fb = evalLuna(false);
  assert.equal(nat.decodeCalls, 1, 'luna invokes lume.base64.decode once');
  assert.equal(fb.decodeCalls, 0, 'fallback path does not call lume.base64.decode');
  assert.equal(nat.sample0, fb.sample0, 'luna sample(0,0) identical');
  assert.equal(nat.sample90, fb.sample90, 'luna sample(90,0) identical');
  assert.deepEqual(nat.pixels, fb.pixels, 'luna 320x320 RGB565 frame identical');
});

// --- Part D: Non-regression of lume.crypto, lume.compress, .d.ts, and playground runtime ---
check('regression: lume.crypto, lume.compress, and lume.base64 registered in .d.ts, C, and playground', () => {
  const dts = fs.readFileSync(path.join(root, 'runtime/types/lume.d.ts'), 'utf8');
  for (const sym of [
    'declare namespace lume.crypto',
    'function sha256(', 'function hmacSha256(', 'function crc32(', 'function aesCtr(',
    'declare namespace lume.base64',
    'function encode(', 'function decode(', 'function encodedLength(',
    'declare namespace lume.compress',
    'function inflate(',
    'const crypto: typeof lume.crypto;',
    'const base64: typeof lume.base64;',
    'const compress: typeof lume.compress;',
  ]) {
    assert.ok(dts.includes(sym), 'lume.d.ts contains ' + sym);
  }

  const cryptoC = fs.readFileSync(path.join(root, 'firmware/components/lume-crypto/lume_crypto.c'), 'utf8');
  for (const sym of ['"sha256"', '"hmacSha256"', '"crc32"', '"aesCtr"', '"crypto"', '"encode"', '"decode"', '"encodedLength"', '"base64"']) {
    assert.ok(cryptoC.includes(sym), 'lume_crypto.c registers ' + sym);
  }

  const engineC = fs.readFileSync(path.join(root, 'firmware/components/lume-engine/lume_engine.c'), 'utf8');
  assert.ok(engineC.includes('lume_crypto_register(ctx, lume);'), 'lume_engine.c calls lume_crypto_register');
  assert.ok(engineC.includes('lume_base64_register(ctx, lume);'), 'lume_engine.c calls lume_base64_register');
  assert.ok(engineC.includes('lume_compress_register(ctx, lume);'), 'lume_engine.c calls lume_compress_register');

  const pgRuntime = fs.readFileSync(path.join(root, 'website/playground/runtime.js'), 'utf8');
  assert.ok(pgRuntime.includes('function base64Stub()'), 'playground runtime defines base64Stub');
  assert.ok(pgRuntime.includes('base64: base64Stub()'), 'playground runtime registers lume.base64');
});

console.log('ALL R331 BASE64 HARNESS CASES PASSED');
