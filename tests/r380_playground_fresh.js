/* r380 host harness for tools/playground/stale-check.mjs:
 * verifies read-only playground bundle freshness detection against synthetic
 * temporary repositories (never writes to the real repo's website/playground/).
 * Covers: exports, clean ok, missing bundle, stale bundle (older mtime +
 * different content), touch/checkout mtime newer with identical content (no
 * false positive), CI checkout order (bundle mtime newer with different
 * content -> still stale), orphan bundles, unlisted apps (non-failing info),
 * ignored examples/_* / non-dir / dirs-without-app.js, shared import drift,
 * optional sources/ mirror drift, syntax-error resilience, missing apps dir,
 * manifest missing-source edge cases, text/--json formatting, CLI exit codes
 * with strict read-only invariant, and CLI --fix / --help / bad-flag handling.
 * Standalone CommonJS, no node --test.
 *
 *   node tests/r380_playground_fresh.js
 */
'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'tools/playground/stale-check.mjs');

const tmpDirs = [];

function makeTmpRepo(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-r380-' + label + '-'));
  tmpDirs.push(dir);
  return dir;
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function setMtimeSec(filePath, sec) {
  const d = new Date(sec * 1000);
  fs.utimesSync(filePath, d, d);
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
}

let cases = 0;
async function check(name, fn) {
  await fn();
  cases++;
  console.log('PASS r380_playground_fresh ' + name);
}

async function main() {
  const mod = await import(pathToFileURL(SCRIPT_PATH).href);
  const { checkStale, buildExpectedBundle, formatReport, hasViolations } = mod;

  async function writeFreshApp(root, name, src, opts = {}) {
    const srcPath = path.join(root, 'examples', name, 'app.js');
    const bundlePath = path.join(root, 'website/playground/apps', name + '.js');
    writeFile(srcPath, src);
    const bundle = await buildExpectedBundle(name, srcPath);
    writeFile(bundlePath, bundle);
    if (opts.withSourceCopy) {
      writeFile(path.join(root, 'website/playground/sources', name + '.js'), src);
    }
    return { srcPath, bundlePath, bundle };
  }

  // 1. Module exports
  await check('1 exports checkStale, buildExpectedBundle, formatReport, hasViolations', async () => {
    assert.equal(typeof checkStale, 'function');
    assert.equal(typeof buildExpectedBundle, 'function');
    assert.equal(typeof formatReport, 'function');
    assert.equal(typeof hasViolations, 'function');
  });

  // 2. Clean repo -> all ok, no violations
  await check('2 reports all ok with 0 violations on a clean fake repo', async () => {
    const root = makeTmpRepo('clean');
    await writeFreshApp(root, 'alpha', 'var a = 1; console.log(a);\n');
    await writeFreshApp(root, 'beta', 'var b = 2; console.log(b);\n');
    await writeFreshApp(root, 'gamma', 'var c = 3; console.log(c);\n');

    const res = await checkStale({ root });
    assert.deepEqual(res, {
      total: 3,
      ok: 3,
      stale: [],
      missing: [],
      orphan: [],
      unlisted: [],
    });
    assert.equal(hasViolations(res), false);
  });

  // 3. Missing bundle -> missing + violation
  await check('3 reports missing bundle when website/playground/apps/<app>.js is absent', async () => {
    const root = makeTmpRepo('missing');
    await writeFreshApp(root, 'alpha', 'var a = 1;\n');
    writeFile(path.join(root, 'examples/beta/app.js'), 'var b = 2;\n');

    const res = await checkStale({ root });
    assert.equal(res.total, 2);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.missing, ['beta']);
    assert.deepEqual(res.stale, []);
    assert.deepEqual(res.orphan, []);
    assert.equal(hasViolations(res), true);
  });

  // 4. Stale bundle (older mtime + different content)
  await check('4 detects stale bundle when artifact is older and content differs', async () => {
    const root = makeTmpRepo('stale');
    const { srcPath, bundlePath } = await writeFreshApp(root, 'alpha', 'var n = 1; console.log(n);\n');
    await writeFreshApp(root, 'beta', 'var m = 2; console.log(m);\n');

    writeFile(srcPath, 'var n = 999; console.log(n);\n');
    const now = Math.floor(Date.now() / 1000);
    setMtimeSec(bundlePath, now - 120);
    setMtimeSec(srcPath, now);

    const res = await checkStale({ root });
    assert.equal(res.total, 2);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.stale, ['alpha']);
    assert.deepEqual(res.missing, []);
    assert.deepEqual(res.orphan, []);
    assert.equal(hasViolations(res), true);
  });

  // 5. Source touched (newer mtime) but identical content -> NO false positive
  await check('5 does not false-positive when source mtime is newer but content is identical', async () => {
    const root = makeTmpRepo('touch-ok');
    const { srcPath, bundlePath } = await writeFreshApp(root, 'alpha', 'var x = 42; console.log(x);\n');
    const now = Math.floor(Date.now() / 1000);
    setMtimeSec(bundlePath, now - 3600);
    setMtimeSec(srcPath, now + 60);

    const res = await checkStale({ root });
    assert.equal(res.total, 1);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.stale, []);
    assert.equal(hasViolations(res), false);
  });

  // 6. CI checkout order (bundle mtime NEWER than source mtime, but content differs) -> still stale
  await check('6 still detects stale bundle even when bundle mtime is newer than source (CI checkout order)', async () => {
    const root = makeTmpRepo('ci-mtime');
    const { srcPath, bundlePath } = await writeFreshApp(root, 'alpha', 'var v = 1; console.log(v);\n');
    writeFile(srcPath, 'var v = 2; console.log(v);\n');
    const now = Math.floor(Date.now() / 1000);
    setMtimeSec(srcPath, now - 120);
    setMtimeSec(bundlePath, now + 120);

    const res = await checkStale({ root });
    assert.equal(res.total, 1);
    assert.equal(res.ok, 0);
    assert.deepEqual(res.stale, ['alpha']);
    assert.equal(hasViolations(res), true);
  });

  // 7. Orphan bundle (extra .js in website/playground/apps/ without examples/<app>/app.js)
  await check('7 detects orphan bundle when examples/<app>/app.js does not exist', async () => {
    const root = makeTmpRepo('orphan');
    await writeFreshApp(root, 'alpha', 'var a = 1;\n');
    writeFile(path.join(root, 'website/playground/apps/ghost.js'), 'window.LUME_APPS["ghost"] = "";\n');

    const res = await checkStale({ root });
    assert.equal(res.total, 1);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.orphan, ['ghost']);
    assert.equal(hasViolations(res), true);
  });

  // 8. Explicit manifest: extra bundle for unlisted app -> orphan + unlisted
  await check('8 marks bundle outside explicit manifest as orphan and its example as unlisted', async () => {
    const root = makeTmpRepo('manifest-orphan');
    await writeFreshApp(root, 'alpha', 'var a = 1;\n');
    await writeFreshApp(root, 'extra', 'var e = 2;\n');

    const res = await checkStale({ root, apps: ['alpha'] });
    assert.equal(res.total, 1);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.orphan, ['extra']);
    assert.deepEqual(res.unlisted, ['extra']);
    assert.equal(hasViolations(res), true);
  });

  // 9. Unlisted example (not in manifest, no bundle) -> informational only, no violation
  await check('9 reports examples outside manifest as unlisted without failing', async () => {
    const root = makeTmpRepo('unlisted');
    await writeFreshApp(root, 'alpha', 'var a = 1;\n');
    writeFile(path.join(root, 'examples/launcher/app.js'), 'var l = 1;\n');
    writeFile(path.join(root, 'examples/net_check/app.js'), 'var n = 2;\n');

    const res = await checkStale({ root, apps: ['alpha'] });
    assert.equal(res.total, 1);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.stale, []);
    assert.deepEqual(res.missing, []);
    assert.deepEqual(res.orphan, []);
    assert.deepEqual(res.unlisted, ['launcher', 'net_check']);
    assert.equal(hasViolations(res), false);
  });

  // 10. Ignored examples entries (_*, files, dirs without app.js)
  await check('10 ignores examples/_*, non-directory files, and directories without app.js', async () => {
    const root = makeTmpRepo('ignored');
    await writeFreshApp(root, 'alpha', 'var a = 1;\n');
    writeFile(path.join(root, 'examples/_internal/app.js'), 'var p = 0;\n');
    writeFile(path.join(root, 'examples/README.md'), '# Examples\n');
    writeFile(path.join(root, 'examples/games/shared.js'), 'export var x = 1;\n');

    const res = await checkStale({ root });
    assert.deepEqual(res, {
      total: 1,
      ok: 1,
      stale: [],
      missing: [],
      orphan: [],
      unlisted: [],
    });
    assert.equal(hasViolations(res), false);
  });

  // 11. Shared import drift triggers stale even when app.js is untouched
  await check('11 catches stale bundle when an imported helper changes without touching app.js', async () => {
    const root = makeTmpRepo('import-drift');
    const sharedPath = path.join(root, 'examples/games/shared.js');
    writeFile(sharedPath, 'export var SPEED = 10;\n');
    await writeFreshApp(root, 'runner', 'import { SPEED } from "../games/shared.js"; console.log(SPEED);\n');

    // Clean initially
    let res = await checkStale({ root });
    assert.equal(res.ok, 1);
    assert.deepEqual(res.stale, []);

    // Mutate only shared.js
    writeFile(sharedPath, 'export var SPEED = 25;\n');
    res = await checkStale({ root });
    assert.equal(res.ok, 0);
    assert.deepEqual(res.stale, ['runner']);
    assert.equal(hasViolations(res), true);
  });

  // 12. Optional sources/ mirror drift (comment-only edit or missing source copy)
  await check('12 checks website/playground/sources/<app>.js when sources dir exists', async () => {
    const root = makeTmpRepo('sources-sync');
    const { srcPath } = await writeFreshApp(root, 'alpha', '/* v1 */\nvar x = 1; console.log(x);\n', {
      withSourceCopy: true,
    });
    await writeFreshApp(root, 'beta', 'var y = 2; console.log(y);\n', {
      withSourceCopy: true,
    });

    let res = await checkStale({ root });
    assert.equal(res.ok, 2);
    assert.deepEqual(res.stale, []);

    // Comment-only edit: minified apps/alpha.js is unchanged, but sources/alpha.js differs
    writeFile(srcPath, '/* v2 comment only */\nvar x = 1; console.log(x);\n');
    // Remove beta's source copy
    fs.unlinkSync(path.join(root, 'website/playground/sources/beta.js'));

    res = await checkStale({ root });
    assert.equal(res.ok, 0);
    assert.deepEqual(res.stale, ['alpha', 'beta']);
    assert.equal(hasViolations(res), true);
  });

  // 13. Syntax error in one app marks it stale without crashing sibling checks
  await check('13 handles esbuild syntax error gracefully as stale without aborting other apps', async () => {
    const root = makeTmpRepo('syntax-err');
    await writeFreshApp(root, 'good', 'var g = 1;\n');
    writeFile(path.join(root, 'examples/broken/app.js'), 'function ( { broken syntax\n');
    writeFile(path.join(root, 'website/playground/apps/broken.js'), 'window.LUME_APPS["broken"] = "";\n');

    const res = await checkStale({ root });
    assert.equal(res.total, 2);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.stale, ['broken']);
    assert.equal(hasViolations(res), true);
  });

  // 14. Missing website/playground/apps directory marks all apps missing
  await check('14 marks all manifest apps missing when website/playground/apps dir does not exist', async () => {
    const root = makeTmpRepo('no-apps-dir');
    writeFile(path.join(root, 'examples/one/app.js'), 'var a = 1;\n');
    writeFile(path.join(root, 'examples/two/app.js'), 'var b = 2;\n');

    const res = await checkStale({ root });
    assert.equal(res.total, 2);
    assert.equal(res.ok, 0);
    assert.deepEqual(res.missing, ['one', 'two']);
    assert.deepEqual(res.orphan, []);
    assert.equal(hasViolations(res), true);
  });

  // 15. Manifest entry missing source: with bundle -> orphan, without bundle -> missing
  await check('15 classifies manifest entries whose source is deleted as orphan or missing', async () => {
    const root = makeTmpRepo('manifest-deleted');
    await writeFreshApp(root, 'okapp', 'var k = 1;\n');
    writeFile(path.join(root, 'website/playground/apps/has_bundle.js'), 'window.LUME_APPS["has_bundle"] = "";\n');

    const res = await checkStale({ root, apps: ['okapp', 'has_bundle', 'neither'] });
    assert.equal(res.total, 3);
    assert.equal(res.ok, 1);
    assert.deepEqual(res.missing, ['neither']);
    assert.deepEqual(res.orphan, ['has_bundle']);
    assert.equal(hasViolations(res), true);
  });

  // 16. formatReport text & JSON shape
  await check('16 formatReport emits exact summary line in text mode and full schema in --json mode', async () => {
    const sample = {
      total: 4,
      ok: 1,
      stale: ['s1'],
      missing: ['m1'],
      orphan: ['o1'],
      unlisted: ['u1', 'u2'],
    };
    const text = formatReport(sample, { json: false });
    const lines = text.trim().split('\n');
    assert.ok(lines.includes('stale: s1'));
    assert.ok(lines.includes('missing: m1'));
    assert.ok(lines.includes('orphan: o1'));
    assert.ok(lines.includes('unlisted (info): u1, u2'));
    assert.equal(lines[lines.length - 1], '1 ok, 1 stale, 1 missing, 1 orphan');

    const parsed = JSON.parse(formatReport(sample, { json: true }));
    assert.deepEqual(parsed, sample);
  });

  // 17. CLI end-to-end (--root, text + --json, exit 0 / exit 1, strict read-only)
  await check('17 CLI exits 0 on clean, exits 1 on drift in text and --json, and never writes files', async () => {
    const root = makeTmpRepo('cli-e2e');
    await writeFreshApp(root, 'alpha', 'var a = 1; console.log(a);\n');

    const okText = runCli(['--root', root]);
    assert.equal(okText.status, 0, okText.stderr);
    assert.equal(okText.stdout.trim(), '1 ok, 0 stale, 0 missing, 0 orphan');

    const okJson = runCli(['--root', root, '--json']);
    assert.equal(okJson.status, 0, okJson.stderr);
    assert.deepEqual(JSON.parse(okJson.stdout), {
      total: 1,
      ok: 1,
      stale: [],
      missing: [],
      orphan: [],
      unlisted: [],
    });

    // Introduce stale + missing + orphan
    writeFile(path.join(root, 'examples/alpha/app.js'), 'var a = 2; console.log(a);\n');
    writeFile(path.join(root, 'examples/beta/app.js'), 'var b = 3;\n');
    writeFile(path.join(root, 'website/playground/apps/ghost.js'), 'window.LUME_APPS["ghost"] = "";\n');

    const beforeBundle = fs.readFileSync(path.join(root, 'website/playground/apps/alpha.js'), 'utf8');
    const badText = runCli(['--root', root]);
    assert.equal(badText.status, 1);
    assert.match(badText.stdout, /stale: alpha/);
    assert.match(badText.stdout, /missing: beta/);
    assert.match(badText.stdout, /orphan: ghost/);
    assert.match(badText.stdout, /0 ok, 1 stale, 1 missing, 1 orphan/);

    const badJson = runCli(['--root', root, '--json']);
    assert.equal(badJson.status, 1);
    assert.deepEqual(JSON.parse(badJson.stdout), {
      total: 2,
      ok: 0,
      stale: ['alpha'],
      missing: ['beta'],
      orphan: ['ghost'],
      unlisted: [],
    });

    // Verify strictly read-only (no writes happened without --fix)
    assert.equal(fs.readFileSync(path.join(root, 'website/playground/apps/alpha.js'), 'utf8'), beforeBundle);
    assert.equal(fs.existsSync(path.join(root, 'website/playground/apps/beta.js')), false);
  });

  // 18. CLI --fix, --help, and unknown flag handling on isolated fake repo
  await check('18 CLI --fix invokes root tools/playground/build.mjs and re-checks; --help=0, bad flag=2', async () => {
    const root = makeTmpRepo('cli-fix');
    const esbuildPkg = path.join(REPO_ROOT, 'tools/lume/package.json');
    const stubBuild = [
      "import { readFile, mkdir, writeFile } from 'node:fs/promises';",
      "import { resolve, dirname, join } from 'node:path';",
      "import { fileURLToPath } from 'node:url';",
      "import { createRequire } from 'node:module';",
      "const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');",
      "const require = createRequire(" + JSON.stringify(esbuildPkg) + ");",
      "const { build } = require('esbuild');",
      "const apps = ['alpha'];",
      "export function manifestApps() { return [...apps]; }",
      "if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {",
      "  await mkdir(join(root, 'website/playground/apps'), { recursive: true });",
      "  for (const name of apps) {",
      "    const res = await build({ entryPoints: [join(root, 'examples', name, 'app.js')],",
      "      bundle: true, format: 'iife', platform: 'neutral', target: 'es2020',",
      "      minify: true, write: false, logLevel: 'silent', charset: 'utf8' });",
      "    await writeFile(join(root, 'website/playground/apps', name + '.js'),",
      "      'window.LUME_APPS[' + JSON.stringify(name) + '] = ' + JSON.stringify(res.outputFiles[0].text) + ';\\n');",
      "  }",
      "}",
      "",
    ].join('\n');
    writeFile(path.join(root, 'tools/playground/build.mjs'), stubBuild);
    writeFile(path.join(root, 'examples/alpha/app.js'), 'var fixed = 7; console.log(fixed);\n');
    writeFile(path.join(root, 'website/playground/apps/alpha.js'), 'window.LUME_APPS["alpha"] = "stale";\n');

    // Before --fix: exit 1
    const before = runCli(['--root', root, '--json']);
    assert.equal(before.status, 1);
    assert.deepEqual(JSON.parse(before.stdout).stale, ['alpha']);

    // Run --fix --json: stdout stays valid JSON and exits 0
    const after = runCli(['--root', root, '--fix', '--json']);
    assert.equal(after.status, 0, after.stderr);
    assert.deepEqual(JSON.parse(after.stdout), {
      total: 1,
      ok: 1,
      stale: [],
      missing: [],
      orphan: [],
      unlisted: [],
    });

    const help = runCli(['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage:/);

    const bad = runCli(['--no-such-flag']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /unknown option/);
  });

  console.log('PASS r380_playground_fresh ' + cases + '/' + cases + ' cases');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const dir of tmpDirs) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  });
