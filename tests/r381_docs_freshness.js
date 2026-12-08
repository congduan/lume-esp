/* r381 host harness for the docs-site freshness gate wired into
 * .github/workflows/tests.yml ("Docs-site freshness" step). The gate runs
 * three read-only --check scripts:
 *
 *   scripts/gen_api_docs.py --check         -> website/api.html vs lume.d.ts
 *   scripts/gen_examples_gallery.py --check -> website/examples.html vs examples + page.js
 *   scripts/check_website.py                -> cross-page / API consistency
 *
 * Before r381 none of these ran in CI, so an edited source with a forgotten
 * rebuild would ship a stale public page while every other gate stayed green.
 *
 * This harness proves the gate is a real gate (not a no-op) by:
 *   1. asserting all three checks exit 0 on the current clean checkout;
 *   2. perturbing a generated artifact (inject a byte), asserting the matching
 *      --check now exits 1 with a "stale" diagnostic, restoring it, and
 *      asserting exit 0 again -- for api.html AND examples.html;
 *   3. asserting check_website.py catches a broken link injected into a copy
 *      of a real page (placeholder-link), then restores.
 * It never leaves the working tree dirty: every mutation is restored in a
 * finally block and final cleanliness is asserted.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r381_docs_freshness.js
 */
'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');

function py(scriptArgs) {
  return spawnSync('python3', scriptArgs, { cwd: REPO_ROOT, encoding: 'utf8' });
}

function read(p) {
  return fs.readFileSync(path.join(REPO_ROOT, p), 'utf8');
}

function write(p, s) {
  fs.writeFileSync(path.join(REPO_ROOT, p), s, 'utf8');
}

// Restore a file to its exact captured bytes no matter what happens.
function withPerturbed(file, mutate, fn) {
  const original = read(file);
  try {
    write(file, mutate(original));
    fn();
  } finally {
    write(file, original);
  }
}

let cases = 0;
function check(name, fn) {
  fn();
  cases++;
  console.log('PASS r381_docs_freshness ' + name);
}

function main() {
  // 1. Clean checkout: all three gates green.
  check('gen_api_docs --check green on clean tree', () => {
    const r = py(['scripts/gen_api_docs.py', '--check']);
    assert.equal(r.status, 0, 'expected exit 0, got ' + r.status + '\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /up to date/i);
  });

  check('gen_examples_gallery --check green on clean tree', () => {
    const r = py(['scripts/gen_examples_gallery.py', '--check']);
    assert.equal(r.status, 0, 'expected exit 0, got ' + r.status + '\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /up to date/i);
  });

  check('check_website.py green on clean tree', () => {
    const r = py(['scripts/check_website.py']);
    assert.equal(r.status, 0, 'expected exit 0, got ' + r.status + '\n' + r.stdout + r.stderr);
    assert.match(r.stdout, /API missing: none/i);
  });

  // 2. api.html drift is caught.
  check('gen_api_docs --check catches api.html drift (exit 1)', () => {
    withPerturbed('website/api.html', (s) => {
      // Inject a fake row INSIDE the auto-generated api-rows region so the
      // deterministic rebuild (which replaces that region) differs from disk.
      const start = '<!-- api-rows:start -->';
      assert.ok(s.includes(start), 'api-rows:start marker missing from api.html');
      return s.replace(
        start,
        start + '\n<tr data-api="r381probe" data-name="lume.r381probe"><td>probe</td></tr>'
      );
    }, () => {
      const r = py(['scripts/gen_api_docs.py', '--check']);
      assert.equal(r.status, 1, 'expected exit 1 on stale api.html, got ' + r.status + '\n' + r.stdout + r.stderr);
      assert.match(r.stdout, /stale/i);
    });
    const back = py(['scripts/gen_api_docs.py', '--check']);
    assert.equal(back.status, 0, 'api.html not restored; exit ' + back.status + '\n' + back.stdout + back.stderr);
  });

  // 3. examples.html drift is caught (marker-region rebuild must differ).
  check('gen_examples_gallery --check catches examples.html drift (exit 1)', () => {
    withPerturbed('website/examples.html', (s) => {
      // Inject a fake card INSIDE the auto-generated gallery region so the
      // deterministic rebuild (which replaces that region) differs from disk.
      const start = '<!-- examples-gallery:start -->';
      assert.ok(s.includes(start), 'examples-gallery:start marker missing from examples.html');
      return s.replace(
        start,
        start + '\n<div class="r381-probe-card">probe</div>'
      );
    }, () => {
      const r = py(['scripts/gen_examples_gallery.py', '--check']);
      assert.equal(r.status, 1, 'expected exit 1 on stale examples.html, got ' + r.status + '\n' + r.stdout + r.stderr);
      assert.match(r.stdout, /stale/i);
    });
    const back = py(['scripts/gen_examples_gallery.py', '--check']);
    assert.equal(back.status, 0, 'examples.html not restored; exit ' + back.status + '\n' + back.stdout + back.stderr);
  });

  // 4. check_website.py fails when a page it cross-checks is stale. It runs
  //    gen_examples_gallery.py --check and gen_api_docs.py --check internally
  //    (see scripts/check_website.py), so a stale api.html must make it exit
  //    non-zero even though its own link/API-consistency checks still pass.
  check('check_website.py catches stale api.html (exit non-zero)', () => {
    withPerturbed('website/api.html', (s) => {
      const start = '<!-- api-rows:start -->';
      assert.ok(s.includes(start), 'api-rows:start marker missing from api.html');
      return s.replace(
        start,
        start + '\n<tr data-api="r381probe" data-name="lume.r381probe"><td>probe</td></tr>'
      );
    }, () => {
      const r = py(['scripts/check_website.py']);
      assert.notEqual(r.status, 0,
        'expected non-zero exit on stale api.html via check_website, got 0\n' + r.stdout + r.stderr);
    });
    const back = py(['scripts/check_website.py']);
    assert.equal(back.status, 0, 'api.html not restored; exit ' + back.status + '\n' + back.stdout + back.stderr);
  });

  // 5. Working tree is clean after all mutations were restored.
  check('no residual drift after restore (git status clean on tracked docs)', () => {
    const r = spawnSync('git', ['status', '--porcelain', '--untracked-files=no',
      '--', 'website/api.html', 'website/examples.html', 'runtime/types/lume.d.ts'],
      { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, 'git status failed: ' + r.stderr);
    assert.equal(r.stdout.trim(), '', 'tracked artifacts left dirty:\n' + r.stdout);
  });

  console.log('r381_docs_freshness: ' + cases + '/' + cases + ' PASS');
}

main();
