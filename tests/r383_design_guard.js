#!/usr/bin/env node
/**
 * tests/r383_design_guard.js — host harness for the r383 design-audit gate.
 *
 * r383 promoted two previously report-only audits to real `--check` gates and
 * wired them into CI, plus added an exemption-baseline drift guard to
 * `tests/design_token_audit.js`. This harness proves the promotion is real:
 * clean tree passes, an injected violation fails, and the baseline guard
 * fires when a rule grows past its committed count while tolerating a stale
 * (shrunk) baseline. Every real-file mutation is undone in a `finally` block so
 * the tree is left byte-identical — the final assertion fails the harness if
 * tracked files drifted.
 *
 * Run: node tests/r383_design_guard.js
 */
'use strict';

const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DESIGN = path.join(__dirname, 'design_token_audit.js');
const ROUND = path.join(__dirname, 'round_corner_audit.js');
const BASELINE = path.join(__dirname, 'fixtures', 'design_token_accepted_baseline.json');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (e) {
    failed += 1;
    failures.push({ name, error: e });
    console.log(`FAIL ${name}`);
    console.log(`     ${e && e.message ? e.message : e}`);
  }
}

// Run a node script, resolving the child's real exit code (not a pipe).
function run(script, args, env) {
  const r = spawnSync(process.execPath, [script].concat(args || []), {
    cwd: ROOT,
    encoding: 'utf8',
    env: Object.assign({}, process.env, env || {}),
  });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// Mutate a file, run fn, then always restore the exact bytes.
function withFile(file, mutate, fn) {
  const original = fs.readFileSync(file);
  try {
    mutate(file);
    return fn();
  } finally {
    fs.writeFileSync(file, original);
  }
}

function withJson(file, mutate, fn) {
  return withFile(file, (f) => {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    mutate(data);
    fs.writeFileSync(f, JSON.stringify(data, null, 2) + '\n');
  }, fn);
}

// --- 1. clean tree: both audits exit 0 under --check -------------------------
check('design_token_audit --check exits 0 on clean tree', () => {
  const r = run(DESIGN, ['--check']);
  assert.strictEqual(r.code, 0, `expected exit 0, got ${r.code}\n${r.stdout}\n${r.stderr}`);
  assert.ok(/PASS design-token-audit --check/.test(r.stdout), 'missing PASS line');
  assert.ok(/matches committed baseline/.test(r.stdout), 'clean tree should match committed baseline');
});

check('round_corner_audit --check exits 0 on clean tree', () => {
  const r = run(ROUND, ['--check']);
  assert.strictEqual(r.code, 0, `expected exit 0, got ${r.code}\n${r.stdout}\n${r.stderr}`);
});

// --- 2. round_corner SKIP semantics when Playwright is unavailable -----------
check('round_corner_audit SKIPs browser audit when Playwright path is bogus', () => {
  const r = run(ROUND, ['--check'], { PLAYWRIGHT_MODULE: '/nonexistent/r383-playwright' });
  assert.strictEqual(r.code, 0, `SKIP must still exit 0, got ${r.code}\n${r.stdout}\n${r.stderr}`);
  assert.ok(/SKIP browser round audit/.test(r.stdout + r.stderr), 'expected SKIP notice');
  assert.ok(/SKIPPED: Playwright unavailable/.test(r.stdout), 'expected SKIPPED in PASS line');
});

// --- 3. JSON vs text agreement ---------------------------------------------
check('design_token_audit JSON and text agree on violation count', () => {
  const j = run(DESIGN, ['--json']);
  const t = run(DESIGN, []);
  assert.strictEqual(j.code, 0, `json run exited ${j.code}`);
  let payload;
  assert.doesNotThrow(() => { payload = JSON.parse(j.stdout); }, 'json output not parseable');
  // text summary flags violations=0; json payload.ok must agree.
  assert.strictEqual(payload.ok, true, 'json ok should be true on clean tree');
  assert.strictEqual(payload.summary.violations, 0, 'json violations should be 0');
  assert.ok(/violations=0/.test(t.stdout), 'text should report violations=0');
});

// --- 4. baseline drift: MORE than baseline -> failure -----------------------
check('baseline guard fails when a rule grows past its committed count', () => {
  const firstId = withJson(BASELINE, () => {}, () => {
    const data = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
    // find a rule whose count > 1 so we can shrink it without going negative
    let pick = null;
    for (const id of Object.keys(data.rules)) {
      if (data.rules[id].count > 1) { pick = id; break; }
    }
    assert.ok(pick, 'no multi-finding rule to mutate');
    return pick;
  });
  const r = withJson(BASELINE, (data) => {
    data.rules[firstId].count = 1; // baseline now sanctions fewer than reality
  }, () => run(DESIGN, ['--check']));
  assert.strictEqual(r.code, 1, `expected exit 1 when a rule covers more than baseline\n${r.stdout}\n${r.stderr}`);
  assert.ok(/covers \d+ finding\(s\), baseline allows 1/.test(r.stderr + r.stdout), 'expected growth FAIL message');
});

// --- 5. baseline drift: FEWER than baseline -> warning, not failure --------
check('baseline guard tolerates a stale (shrunk) baseline without failing', () => {
  const pick = (() => {
    const data = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
    const ids = Object.keys(data.rules);
    return ids.length ? ids[0] : null;
  })();
  assert.ok(pick, 'no rule to mutate');
  const r = withJson(BASELINE, (data) => {
    data.rules[pick].count += 3; // baseline over-sanctions -> stale, must warn only
  }, () => run(DESIGN, ['--check']));
  assert.strictEqual(r.code, 0, `stale baseline must NOT fail, got ${r.code}\n${r.stdout}\n${r.stderr}`);
  assert.ok(/WARN exemption rule .*stale baseline/.test(r.stdout + r.stderr), `expected stale WARN\n[stdout]\n${r.stdout}\n[stderr]\n${r.stderr}`);
});

// --- 6. missing baseline -> failure (guard cannot silently pass) -----------
check('baseline guard fails when the baseline file is missing', () => {
  const r = withFile(BASELINE, (f) => fs.unlinkSync(f), () => run(DESIGN, ['--check']));
  // withFile restored the bytes in finally.
  assert.strictEqual(r.code, 1, `missing baseline must fail, got ${r.code}\n${r.stdout}\n${r.stderr}`);
  assert.ok(/baseline missing or unreadable/.test(r.stderr + r.stdout), 'expected missing-baseline FAIL');
  assert.ok(fs.existsSync(BASELINE), 'baseline must be restored');
});

// --- 7. injected design-token violation -> failure -------------------------
// The audit renders the committed playground bundles under website/playground/apps/,
// NOT the examples/ sources (those are the docs line-number reference only). So an
// injected violation must go into the bundle that the audit actually loads.
check('design_token_audit --check fails on an injected bundle violation', () => {
  const bundleDir = path.join(ROOT, 'website', 'playground', 'apps');
  const pick = fs.readdirSync(bundleDir).filter((f) => f.endsWith('.js'));
  assert.ok(pick.length > 0, 'no playground bundles to mutate');
  const bundleFile = path.join(bundleDir, pick[0]);
  const src = fs.readFileSync(bundleFile, 'utf8');
  const m = src.match(/fontSize:\s*(\d+)/);
  assert.ok(m, `${pick[0]} has no literal fontSize to mutate`);
  // Shrink the first accepted font size below the 12px floor -> must be flagged.
  const r = withFile(bundleFile, (f) => {
    fs.writeFileSync(f, src.replace(/fontSize:\s*\d+/, 'fontSize: 8'));
  }, () => run(DESIGN, ['--check']));
  assert.strictEqual(r.code, 1, `injected bundle font-size violation must fail, got ${r.code}\n${r.stdout}\n${r.stderr}`);
  assert.ok(/got=8px/.test(r.stdout + r.stderr), 'expected the injected 8px violation in output');
});

// --- 8. tree left clean (only expected r383 edits remain) ------------------
check('tree has no unintended drift after all injections', () => {
  const r = spawnSync('git', ['status', '--short', '--untracked-files=no'], {
    cwd: ROOT, encoding: 'utf8',
  });
  const lines = r.stdout.trim().split('\n').filter(Boolean);
  // Allow only the r383 files this round legitimately touches.
  const allowed = new Set([
    'tests/design_token_audit.js',
    'tests/round_corner_audit.js',
    '.github/workflows/tests.yml',
  ]);
  // git short status: two status chars + a space, unless the file is staged-only
  // (X=status, Y=' ') where the format collapses to "M<space>path". Strip robustly.
  const unexpected = lines.map((ln) => {
    const body = ln.charAt(2) === ' ' ? ln.slice(3) : ln.slice(2);
    return body.trim();
  }).filter((p) => !allowed.has(p));
  assert.deepStrictEqual(unexpected, [], `unexpected tracked drift:\n${unexpected.join('\n')}`);
});

console.log(`\n${passed}/${passed + failed} PASS`);
if (failed > 0) {
  for (const f of failures) console.log(`  - ${f.name}: ${f.error && f.error.message}`);
  process.exit(1);
}
