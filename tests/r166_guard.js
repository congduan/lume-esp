/* r284: self-test for the shared R166 guard module (tests/lib/r166_guard.js).
 * Standalone CommonJS:  node tests/r166_guard.js
 * Verifies the union is complete and deduplicated, gitChanged reproduces the
 * real BASE->HEAD/worktree diff for both pinned bases, path filters stay
 * scoped, and a real non-allowlisted change is still caught (guard stays red).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const guard = require('./lib/r166_guard');
const { ALLOWED, gitChanged } = guard;

const root = path.resolve(__dirname, '..');
const baseA = '3514c76'; // majority pin
const baseB = '94f5d4e'; // ota_consumers pin

function check(name, fn) { fn(); console.log('PASS ' + name); }

check('r166_guard: union has 112 entries and no duplicates', () => {
  // r284 contributed 58; r285 merged 13 r274 renderer paths + 6 K4 paths;
  // r286 adds 3 K5 option-on bridge output paths.
  // r290 adds 14 ON-only renderer/codec files + 2 ON sdkconfig snapshots via r290_allow.js.
  // r296 adds the lume-render-ext submodule gitlink via r290_allow.js.
  // r299/r300 add six audited ON renderer and TE paths.
  // r329 adds tools/lume/fwimage.js (firmware image freshness guard, f9a5942b).
  // r331 adds lume-crypto lume_crypto.c and include/lume_crypto.h (lume.base64).
  // r335 adds lume-compress lume_compress.c, miniz_tdef.c, VENDOR.md (lume.compress.deflate).
  // r344 adds tools/lume/check.test.js (alloc-gate CLI unit tests, 591d8b6c).
  // r346 adds tools/lume/composition.js and tools/lume/composition.test.js.
  // r347 adds tools/lume/contract.js and tools/lume/contract.test.js.
  // r392 adds runtime/wrist.js (pure JS optional component module).
  assert.equal(ALLOWED.length, 126);
  assert.equal(new Set(ALLOWED).size, ALLOWED.length);
});

check('r166_guard: BASE is not exported (stays per-harness)', () => {
  assert.equal(guard.BASE, undefined);
});

const aChanged = gitChanged(baseA, ['firmware/', 'runtime/']);
check('r166_guard: gitChanged(baseA, firmware+runtime) includes the real baseline diff', () => {
  // 73 through r290 - 11 removed embedded lume-render files + 1 lume-render-ext submodule.
  assert.ok(aChanged.length >= 69);
  assert.ok(aChanged.includes('firmware/components/lume-board/lume_board.c'));
  assert.deepEqual(aChanged.filter(f => !ALLOWED.includes(f)), []);
});

const bChanged = gitChanged(baseB, ['firmware/', 'runtime/', 'tools/lume/']);
check('r166_guard: gitChanged(baseB, 3 paths) includes the real baseline diff', () => {
  // 84 through r290 - 11 removed embedded lume-render files + 1 lume-render-ext submodule.
  assert.ok(bChanged.length >= 80);
  assert.ok(bChanged.includes('tools/lume/create.js'));
  assert.ok(bChanged.includes('tools/lume/mcp.js'));
  assert.deepEqual(bChanged.filter(f => !ALLOWED.includes(f)), []);
});

check('r166_guard: path filters stay scoped', () => {
  assert.equal(aChanged.filter(f => f.startsWith('tools/')).length, 0);
  const fwOnly = gitChanged(baseA, ['firmware/']);
  assert.equal(fwOnly.filter(f => f.startsWith('runtime/')).length, 0);
});

check('r166_guard: ota -M diff is byte-identical to the shared helper', () => {
  const withM = execFileSync('git',
    ['diff', '--name-only', '-M', baseB, 'HEAD', '--', 'firmware/', 'runtime/', 'tools/lume/'],
    { cwd: root, encoding: 'utf8' }).trim().split('\n').filter(Boolean).sort();
  assert.deepEqual([...bChanged].sort(), withM);
});

// Negative proof: a genuinely changed path that is NOT allowlisted must survive
// the filter predicate. Mutate a tracked firmware source exactly like the
// existing harness mutation proofs do, then restore it in a finally block.
const target = 'firmware/components/lume-adc/lume_adc.c';
check('r166_guard: non-allowlisted real change is caught (red stays red)', () => {
  assert.equal(ALLOWED.includes(target), false);
  const abs = path.join(root, target);
  const original = fs.readFileSync(abs);
  try {
    fs.writeFileSync(abs, original + '\n/* r166_guard negative proof */\n');
    const red = gitChanged(baseA, ['firmware/', 'runtime/']).filter(f => !ALLOWED.includes(f));
    assert.deepEqual(red, [target]);
  } finally {
    fs.writeFileSync(abs, original);
  }
  assert.deepEqual(gitChanged(baseA, ['firmware/', 'runtime/']).filter(f => !ALLOWED.includes(f)), []);
});

console.log('ALL R166 GUARD SELF-TEST CASES PASSED');
