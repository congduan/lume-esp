#!/usr/bin/env node
'use strict';

// r329 host harness: firmware image freshness guard (tools/lume/fwimage.js)
// and CLI wiring in `lume check` (--json, --require-fresh-image, stderr warn).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'tools/lume/lume.js');

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function writeRel(repo, relPath, content) {
  const full = path.join(repo, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-r329-fwimage-'));
  git(dir, ['init']);
  git(dir, ['config', 'user.name', 'Test User']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'commit.gpgsign', 'false']);

  writeRel(dir, 'firmware/components/lume-engine/prelude/prelude.js', 'var PRELUDE = 1;\n');
  writeRel(dir, 'firmware/components/lume-engine/lume_engine.c', 'int engine_v = 1;\n');
  writeRel(dir, 'firmware/components/lume-ui-bridge/include/lume_ui_bridge.h', '#define BRIDGE_V 1\n');
  writeRel(dir, 'firmware/components/lume-render/lume-render-ext/ext.c', 'int ext_v = 1;\n');
  writeRel(dir, 'examples/counter/app.js', 'var x = 1;\n');
  writeRel(dir, 'docs/note.md', 'v1\n');
  writeRel(dir, 'tests/dummy.js', '// v1\n');
  writeRel(dir, 'website/index.html', '<html>v1</html>\n');

  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'base runtime']);
  const baseSha = git(dir, ['rev-parse', '--short', 'HEAD']);

  const manifest = {
    board: 'waveshare-amoled18-v2',
    flash_mb: 16,
    psram_mb: 8,
    files: {
      rom: 'esp32s3_rev0_rom.elf',
      bootloader: 'bootloader.bin',
      ptable: 'partition-table.bin',
      app: 'lume.bin',
    },
    expect: 'app eval ok',
    _note: `Lume real firmware (Build firmware run 999, base commit ${baseSha}). Launch: run.html?wasm&fw=lume`,
  };
  writeRel(dir, 'website/wasm/fw/lume.json', JSON.stringify(manifest, null, 2) + '\n');
  return { dir, baseSha, manifest };
}

async function main() {
  const { imageFreshness, formatFreshnessWarning } = await import(
    pathToFileURL(path.join(ROOT, 'tools/lume/fwimage.js')).href
  );
  const { check } = await import(
    pathToFileURL(path.join(ROOT, 'tools/lume/check.js')).href
  );

  // 1. Same base, no runtime changes -> stale: false
  {
    const { dir, baseSha } = makeTempRepo();
    try {
      const r = imageFreshness({ repoRoot: dir });
      assert.equal(r.stale, false);
      assert.equal(r.imageBase, baseSha);
      assert.equal(r.head, baseSha);
      assert.deepEqual(r.preludeChangedSinceImage, []);
      assert.equal(formatFreshnessWarning(r), null);
      console.log(`PASS 1: same base (${baseSha}), no runtime change -> stale:false`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 2. Modified prelude/prelude.js after base -> stale: true with file path in reason
  {
    const { dir, baseSha } = makeTempRepo();
    try {
      writeRel(dir, 'firmware/components/lume-engine/prelude/prelude.js', 'var PRELUDE = 2;\n');
      git(dir, ['add', 'firmware/components/lume-engine/prelude/prelude.js']);
      git(dir, ['commit', '-m', 'update prelude']);
      const headSha = git(dir, ['rev-parse', '--short', 'HEAD']);

      const r = imageFreshness({ repoRoot: dir });
      assert.equal(r.stale, true);
      assert.equal(r.imageBase, baseSha);
      assert.equal(r.head, headSha);
      assert.ok(r.reason.includes('runtime sources changed since image'));
      assert.ok(r.reason.includes('firmware/components/lume-engine/prelude/prelude.js'));
      assert.deepEqual(r.preludeChangedSinceImage, ['firmware/components/lume-engine/prelude/prelude.js']);
      const warn = formatFreshnessWarning(r);
      assert.match(warn, /^\[WARN\] firmware image is stale \(base [0-9a-f]+\): 1 runtime file\(s\) changed since; layout checks test the OLD runtime$/);
      console.log(`PASS 2: prelude/prelude.js changed -> stale:true (${r.preludeChangedSinceImage.join(', ')})`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 3. Modified only examples/, docs/, tests/, website/ -> stale: false (narrow whitelist)
  {
    const { dir, baseSha } = makeTempRepo();
    try {
      writeRel(dir, 'examples/counter/app.js', 'var x = 2;\n');
      writeRel(dir, 'docs/note.md', 'v2\n');
      writeRel(dir, 'tests/dummy.js', '// v2\n');
      writeRel(dir, 'website/index.html', '<html>v2</html>\n');
      writeRel(dir, 'tools/helper.js', 'module.exports = 1;\n');
      git(dir, ['add', 'examples/counter/app.js', 'docs/note.md', 'tests/dummy.js', 'website/index.html', 'tools/helper.js']);
      git(dir, ['commit', '-m', 'non-runtime edits']);

      const r = imageFreshness({ repoRoot: dir });
      assert.equal(r.stale, false);
      assert.equal(r.imageBase, baseSha);
      assert.deepEqual(r.preludeChangedSinceImage, []);
      console.log('PASS 3: non-runtime edits (examples/docs/tests/website/tools) -> stale:false');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 4. Modified ui-bridge header -> stale: true (plus verify lume-render path)
  {
    const { dir } = makeTempRepo();
    try {
      writeRel(dir, 'firmware/components/lume-ui-bridge/include/lume_ui_bridge.h', '#define BRIDGE_V 2\n');
      git(dir, ['add', 'firmware/components/lume-ui-bridge/include/lume_ui_bridge.h']);
      git(dir, ['commit', '-m', 'update ui-bridge header']);

      const r = imageFreshness({ repoRoot: dir });
      assert.equal(r.stale, true);
      assert.ok(r.reason.includes('firmware/components/lume-ui-bridge/include/lume_ui_bridge.h'));
      assert.deepEqual(r.preludeChangedSinceImage, ['firmware/components/lume-ui-bridge/include/lume_ui_bridge.h']);

      writeRel(dir, 'firmware/components/lume-render/lume-render-ext/ext.c', 'int ext_v = 2;\n');
      git(dir, ['add', 'firmware/components/lume-render/lume-render-ext/ext.c']);
      git(dir, ['commit', '-m', 'update render-ext']);

      const r2 = imageFreshness({ repoRoot: dir });
      assert.equal(r2.stale, true);
      assert.equal(r2.preludeChangedSinceImage.length, 2);
      assert.ok(r2.preludeChangedSinceImage.includes('firmware/components/lume-render/lume-render-ext/ext.c'));
      console.log('PASS 4: ui-bridge header + lume-render-ext changes -> stale:true');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 5. Manifest with unparseable _note -> stale: true + explicit reason
  {
    const { dir } = makeTempRepo();
    try {
      const r1 = imageFreshness({ imageManifest: { _note: 'no commit sha here' }, repoRoot: dir });
      assert.equal(r1.stale, true);
      assert.equal(r1.reason, 'image base commit unparseable');
      assert.equal(r1.imageBase, null);

      const r2 = imageFreshness({ imageManifest: path.join(dir, 'does-not-exist.json'), repoRoot: dir });
      assert.equal(r2.stale, true);
      assert.equal(r2.reason, 'image base commit unparseable');
      console.log('PASS 5: unparseable _note and missing manifest -> stale:true (image base commit unparseable)');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 6. Base commit not in git history -> stale: true
  {
    const { dir } = makeTempRepo();
    try {
      const fakeManifest = {
        _note: 'Lume real firmware (Build firmware run 1, base commit deadbeef1234). Launch: run.html?wasm&fw=lume',
      };
      const r = imageFreshness({ imageManifest: fakeManifest, repoRoot: dir });
      assert.equal(r.stale, true);
      assert.equal(r.reason, 'image base commit not in history');
      assert.equal(r.imageBase, 'deadbeef1234');
      console.log('PASS 6: unknown base commit deadbeef1234 -> stale:true (image base commit not in history)');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 7. Git command failure (injected execGit throws) -> stale: null, does not throw
  {
    const { dir, manifest } = makeTempRepo();
    try {
      const r = imageFreshness({
        imageManifest: manifest,
        repoRoot: dir,
        execGit: () => { throw new Error('spawnSync git ENOENT'); },
      });
      assert.equal(r.stale, null);
      assert.equal(r.reason, 'git unavailable');
      assert.equal(r.head, null);
      assert.deepEqual(r.preludeChangedSinceImage, []);

      // Also verify --require-fresh-image treats stale: null as warn+skip (not FAIL).
      const warnings = [];
      const chk = await check('examples/counter', { noEmu: true, requireFreshImage: true }, {
        bundle: async () => Buffer.alloc(64),
        checkFwImage: () => r,
        warn: msg => warnings.push(msg),
      });
      assert.equal(chk.ok, true);
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], /^\[WARN\] firmware image freshness unknown/);
      const fwStep = chk.steps.find(s => s.step === 'fwImage');
      assert.equal(fwStep.skipped, 'git unavailable');
      console.log('PASS 7: execGit throw -> stale:null (git unavailable), warn-only even under --require-fresh-image');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // 8. CLI layer on real repo + deterministic stale/fresh gate verification
  {
    const realState = imageFreshness({ repoRoot: ROOT });
    assert.ok(realState.stale === true || realState.stale === false, `expected boolean stale on real repo, got ${realState.stale}`);

    const passRun = spawnSync(process.execPath, [CLI, 'check', 'examples/counter', '--no-emu'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(passRun.status, 0, `expected exit 0 without gate, got ${passRun.status}: ${passRun.stdout}\n${passRun.stderr}`);
    assert.match(passRun.stdout, /RESULT: PASS/);
    if (realState.stale) {
      assert.match(passRun.stderr, /\[WARN\] firmware image is stale/);
    }

    const gatedRun = spawnSync(process.execPath, [CLI, 'check', 'examples/counter', '--no-emu', '--require-fresh-image'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const expectedCode = realState.stale ? 1 : 0;
    assert.equal(gatedRun.status, expectedCode, `expected exit ${expectedCode} with --require-fresh-image (stale=${realState.stale}), got ${gatedRun.status}`);
    if (realState.stale) {
      assert.match(gatedRun.stderr, /\[WARN\] firmware image is stale/);
      assert.match(gatedRun.stdout, /\[FAIL\] fwImage/);
      assert.match(gatedRun.stdout, /RESULT: FAIL/);
    } else {
      assert.match(gatedRun.stdout, /\[PASS\] fwImage/);
      assert.match(gatedRun.stdout, /RESULT: PASS/);
    }

    // Also prove both stale->FAIL and fresh->PASS unconditionally via real temp repos
    const { dir } = makeTempRepo();
    try {
      const freshWarnings = [];
      const freshCheck = await check('examples/counter', { noEmu: true, requireFreshImage: true }, {
        bundle: async () => Buffer.alloc(64),
        checkFwImage: () => imageFreshness({ repoRoot: dir }),
        warn: msg => freshWarnings.push(msg),
      });
      assert.equal(freshCheck.ok, true);
      assert.equal(freshWarnings.length, 0);
      assert.equal(freshCheck.steps.find(s => s.step === 'fwImage').ok, true);

      writeRel(dir, 'firmware/components/lume-engine/prelude/prelude.js', 'var PRELUDE = 99;\n');
      git(dir, ['add', 'firmware/components/lume-engine/prelude/prelude.js']);
      git(dir, ['commit', '-m', 'bump prelude']);
      const staleWarnings = [];
      const staleCheck = await check('examples/counter', { noEmu: true, requireFreshImage: true }, {
        bundle: async () => Buffer.alloc(64),
        checkFwImage: () => imageFreshness({ repoRoot: dir }),
        warn: msg => staleWarnings.push(msg),
      });
      assert.equal(staleCheck.ok, false);
      assert.equal(staleWarnings.length, 1);
      assert.equal(staleCheck.steps.find(s => s.step === 'fwImage').ok, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    // Verify --help documents --require-fresh-image
    const helpRun = spawnSync(process.execPath, [CLI, 'check', '--help'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(helpRun.status, 0);
    assert.match(helpRun.stdout, /--require-fresh-image/);
    console.log(`PASS 8: CLI --no-emu exit=0; --require-fresh-image exit=${gatedRun.status} (realRepo stale=${realState.stale}); temp stale/fresh gates + --help ok`);
  }

  // 9. CLI --json includes fwImage field without altering existing JSON fields
  {
    const realState = imageFreshness({ repoRoot: ROOT });
    const jsonRun = spawnSync(process.execPath, [CLI, 'check', 'examples/counter', '--no-emu', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.equal(jsonRun.status, 0, `expected exit 0 for --no-emu --json: ${jsonRun.stderr}`);
    const parsed = JSON.parse(jsonRun.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.app, 'examples/counter');
    assert.equal(parsed.steps.length, 7);
    assert.ok(parsed.fwImage && typeof parsed.fwImage === 'object');
    assert.equal(parsed.fwImage.stale, realState.stale);
    assert.equal(typeof parsed.fwImage.reason, 'string');
    assert.match(parsed.fwImage.imageBase, /^[0-9a-f]{7,40}$/i);
    assert.ok(Array.isArray(parsed.fwImage.preludeChangedSinceImage));
    if (realState.stale) {
      assert.ok(parsed.fwImage.preludeChangedSinceImage.length > 0);
    }

    const gatedJson = spawnSync(
      process.execPath,
      [CLI, 'check', 'examples/counter', '--no-emu', '--require-fresh-image', '--json'],
      { cwd: ROOT, encoding: 'utf8' }
    );
    assert.equal(gatedJson.status, realState.stale ? 1 : 0);
    const gated = JSON.parse(gatedJson.stdout);
    assert.equal(gated.ok, !realState.stale);
    assert.equal(gated.fwImage.stale, realState.stale);
    const fwStep = gated.steps.find(s => s.step === 'fwImage');
    assert.ok(fwStep && fwStep.ok === !realState.stale);
    console.log(`PASS 9: CLI --json includes fwImage (base=${parsed.fwImage.imageBase}, stale=${parsed.fwImage.stale}, files=${parsed.fwImage.preludeChangedSinceImage.length})`);
  }

  console.log('ALL r329 fwimage freshness checks passed');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
