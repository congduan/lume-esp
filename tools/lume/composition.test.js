import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  checkComposition,
  renderComposition,
  KNOWN_NON_PLAYGROUND_APPS,
} from './composition.js';
import { check, render } from './check.js';
import { parsePageExamples } from './examples.js';
import { manifestApps } from '../playground/build.mjs';

const execFileAsync = promisify(execFile);

/* Helper: build a self-consistent fake repository fixture in memory. */
function makeFixture(overrides = {}) {
  const apps = overrides.apps ?? [
    { name: 'alpha', shape: 'round' },
    { name: 'beta', shape: 'square' },
    { name: 'gamma', shape: 'square' },
  ];
  const diskApps = overrides.diskApps ?? apps.map(a => a.name);
  const buildList = overrides.buildList ?? apps.map(a => a.name);
  const pageEntries = overrides.pageEntries ?? apps.map(a => [
    a.name, a.name.slice(0, 2).toUpperCase(), a.name, a.name, 'desc', 'desc', a.shape,
  ]);
  const galleryList = overrides.galleryList ?? apps.map(a => a.name);

  const roundCount = overrides.guardRound ?? apps.filter(a => a.shape === 'round').length;
  const squareCount = overrides.guardSquare ?? apps.filter(a => a.shape === 'square').length;
  const totalCount = overrides.guardTotal ?? (roundCount + squareCount);
  const auditedCount = overrides.guardAudited ?? totalCount;
  const wsEchoCount = overrides.wsEchoCount ?? buildList.length;

  const r166Allowed = overrides.r166Allowed ?? [
    'tools/lume/check.js',
    'tools/lume/lume.js',
    'tools/lume/composition.js',
  ];
  const r166GuardLen = overrides.r166GuardLen ?? r166Allowed.length;
  const r166Changed = overrides.r166Changed ?? [...r166Allowed];
  const existingPaths = new Set(overrides.existingPaths ?? r166Allowed);

  const buildSrc = overrides.buildSrc ??
    `const apps = [${buildList.map(n => `'${n}'`).join(', ')}];\nexport function manifestApps() { return [...apps]; }\n`;

  const pageSrc = overrides.pageSrc ??
    `(() => {\n  const examples = [\n` +
    pageEntries.map(e => `    [${e.map(v => `'${v}'`).join(',')}]`).join(',\n') +
    `\n  ];\n})();\n`;

  const galleryHtml = overrides.galleryHtml ??
    `<!-- examples-gallery:start -->\n<div class="examples-grid">\n` +
    galleryList.map(n => `<article class="example-card card reveal" data-app="${n}"></article>`).join('\n') +
    `\n</div>\n<!-- examples-gallery:end -->\n`;

  const designTokenSrc = overrides.designTokenSrc ??
    `assert(catalog.length === ${totalCount} && roundCount === ${roundCount} && squareCount === ${squareCount});\n` +
    `check('audited', () => assert(audited === ${auditedCount}));\n`;

  const wsEchoSrc = overrides.wsEchoSrc ??
    `assert.equal(apps.length, ${wsEchoCount}, 'playground manifest count');\n`;

  const r166GuardSrc = overrides.r166GuardSrc ??
    `assert.equal(ALLOWED.length, ${r166GuardLen});\n`;

  const files = {
    'tools/playground/build.mjs': buildSrc,
    'website/playground/page.js': pageSrc,
    'website/examples.html': galleryHtml,
    'tests/design_token_audit.js': designTokenSrc,
    'tests/ws_echo.js': wsEchoSrc,
    'tests/r166_guard.js': r166GuardSrc,
  };

  return {
    listExamples: () => diskApps,
    readFile: rel => {
      if (!(rel in files)) throw new Error(`unexpected readFile(${rel})`);
      return files[rel];
    },
    exists: rel => existingPaths.has(rel),
    loadR166Allowed: () => [...r166Allowed],
    loadR166Changed: () => (r166Changed === null ? null : [...r166Changed]),
    nonPlaygroundApps: overrides.nonPlaygroundApps ?? [],
    retiredR166Paths: overrides.retiredR166Paths ?? [],
  };
}

test('1. consistent fixture -> ok: true, problems: [], accurate stats and per-app map', () => {
  const res = checkComposition(makeFixture());
  assert.equal(res.ok, true);
  assert.deepEqual(res.problems, []);
  assert.equal(res.stats.examples, 3);
  assert.equal(res.stats.playground, 3);
  assert.equal(res.stats.round, 1);
  assert.equal(res.stats.square, 2);
  assert.equal(res.apps.length, 3);
  for (const app of res.apps) {
    assert.deepEqual(app.registered, {
      build: true, page: true, gallery: true, tokens: true, wsEcho: true, guard: true,
    });
    assert.deepEqual(app.problems, []);
  }
  assert.equal(renderComposition(res), 'composition: 0 problem(s) across 3 apps\n');
});

test('2. orphan app (examples/<name>/app.js exists, absent from build/page/gallery) -> 1 problem naming app and missing points', () => {
  const res = checkComposition(makeFixture({
    diskApps: ['alpha', 'beta', 'gamma', 'orphan_app'],
  }));
  assert.equal(res.ok, false);
  assert.equal(res.problems.length, 1);
  assert.match(res.problems[0], /orphan app "orphan_app"/);
  assert.match(res.problems[0], /build\.mjs/);
  assert.match(res.problems[0], /page\.js/);
  assert.match(res.problems[0], /examples\.html/);
  const rec = res.apps.find(a => a.name === 'orphan_app');
  assert.equal(rec.registered.build, false);
  assert.equal(rec.registered.page, false);
  assert.equal(rec.registered.gallery, false);
  assert.equal(rec.problems.length, 1);
});

test('3. ghost app (registered in build.mjs/page.js, missing examples/<name>/app.js) -> problem', () => {
  const res = checkComposition(makeFixture({
    diskApps: ['alpha', 'beta'],
  }));
  assert.equal(res.ok, false);
  assert.ok(res.problems.some(p => /ghost app "gamma"/.test(p) && /examples\/gamma\/app\.js/.test(p)));
  const rec = res.apps.find(a => a.name === 'gamma');
  assert.equal(rec.problems.length, 1);
});

test('4. round/square count mismatch -> problem states live X round + Y square vs guard M round + N square', () => {
  const res = checkComposition(makeFixture({
    guardRound: 2,
    guardSquare: 1,
    guardTotal: 3,
    wsEchoCount: 99,
  }));
  assert.equal(res.ok, false);
  const tokenProb = res.problems.find(p => p.includes('design_token_audit.js'));
  assert.ok(tokenProb, 'expected design_token_audit problem');
  assert.match(tokenProb, /1 round \+ 2 square/);
  assert.match(tokenProb, /2 round \+ 1 square/);
  const wsProb = res.problems.find(p => p.includes('ws_echo.js'));
  assert.ok(wsProb, 'expected ws_echo problem');
  assert.match(wsProb, /guard 99/);
  assert.match(wsProb, /update guard to 3/);
});

test('5. r166_guard: unallowlisted changed path, nonexistent ALLOWED file, and ALLOWED.length drift -> problems', () => {
  const resMissingHarness = checkComposition(makeFixture({
    r166Changed: ['tools/lume/check.js', 'tools/lume/lume.js', 'tools/lume/composition.js', 'tools/lume/unregistered.test.js'],
  }));
  assert.equal(resMissingHarness.ok, false);
  assert.ok(resMissingHarness.problems.some(p =>
    p.includes('tools/lume/unregistered.test.js') && p.includes('not registered in ALLOWED')));

  const resDeleted = checkComposition(makeFixture({
    r166Allowed: ['tools/lume/check.js', 'tools/lume/deleted_file.js'],
    r166GuardLen: 2,
    r166Changed: ['tools/lume/check.js'],
    existingPaths: ['tools/lume/check.js'],
  }));
  assert.equal(resDeleted.ok, false);
  assert.ok(resDeleted.problems.some(p =>
    p.includes('tools/lume/deleted_file.js') && p.includes('does not exist on disk')));

  const resLenDrift = checkComposition(makeFixture({
    r166GuardLen: 999,
  }));
  assert.equal(resLenDrift.ok, false);
  assert.ok(resLenDrift.problems.some(p =>
    p.includes('ALLOWED.length mismatch') && p.includes('actual 3 vs guard 999')));
});

test('6. duplicate names (build.mjs, page.js, gallery) and bidirectional drift -> problems', () => {
  const resDupBuild = checkComposition(makeFixture({
    buildList: ['alpha', 'beta', 'gamma', 'alpha'],
    wsEchoCount: 3,
  }));
  assert.equal(resDupBuild.ok, false);
  assert.ok(resDupBuild.problems.some(p => /duplicate app "alpha".*build\.mjs/.test(p)));

  const resDupPage = checkComposition(makeFixture({
    pageEntries: [
      ['alpha', 'AL', 'alpha', 'alpha', 'd', 'd', 'round'],
      ['beta', 'BE', 'beta', 'beta', 'd', 'd', 'square'],
      ['gamma', 'GA', 'gamma', 'gamma', 'd', 'd', 'square'],
      ['beta', 'BE', 'beta', 'beta', 'd', 'd', 'square'],
    ],
  }));
  assert.equal(resDupPage.ok, false);
  assert.ok(resDupPage.problems.some(p => /duplicate app "beta".*page\.js/.test(p)));

  const resDrift = checkComposition(makeFixture({
    buildList: ['alpha', 'beta'],
    galleryList: ['alpha'],
    wsEchoCount: 2,
  }));
  assert.equal(resDrift.ok, false);
  assert.ok(resDrift.problems.some(p => /registration drift "gamma".*missing from tools\/playground\/build\.mjs/.test(p)));
  assert.ok(resDrift.problems.some(p => /gallery card missing "beta"/.test(p)));
});

test('7. real repository self-check: checkComposition() passes cleanly and aligns with build.mjs and page.js', async () => {
  const res = checkComposition();
  assert.equal(res.ok, true, 'real repo composition problems:\n' + res.problems.join('\n'));
  assert.deepEqual(res.problems, []);
  const manifest = manifestApps();
  const pageEntries = await parsePageExamples();
  assert.equal(res.stats.playground, manifest.length);
  assert.equal(res.stats.round + res.stats.square, pageEntries.length);
  assert.equal(res.stats.gallery, manifest.length);
  assert.equal(res.stats.examples, manifest.length + KNOWN_NON_PLAYGROUND_APPS.length);
  assert.equal(res.stats.nonPlayground, KNOWN_NON_PLAYGROUND_APPS.length);
  const counter = res.apps.find(a => a.name === 'counter');
  assert.ok(counter);
  assert.deepEqual(counter.registered, {
    build: true, page: true, gallery: true, tokens: true, wsEcho: true, guard: true,
  });
});

test('check() integration: auto vs strict vs off, --no-emu keeps composition active, warnings on unrelated problems', async () => {
  const fakeComp = {
    ok: false,
    apps: [
      { name: 'counter', registered: { build: true, page: true, gallery: true, tokens: true, wsEcho: true, guard: true }, problems: [] },
      { name: 'other_orphan', registered: { build: false, page: false, gallery: false, tokens: false, wsEcho: false, guard: true }, problems: ['orphan app "other_orphan": missing'] },
    ],
    problems: ['orphan app "other_orphan": missing'],
    stats: { examples: 2, playground: 1, nonPlayground: 0, round: 0, square: 1, gallery: 1, r166Allowed: 3 },
  };

  // Default auto mode: target app counter is clean -> PASS, unrelated orphan warned via io.warn.
  const warns = [];
  const autoRes = await check('examples/counter', { noEmu: true }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => fakeComp,
    warn: msg => warns.push(msg),
  });
  assert.equal(autoRes.ok, true);
  const autoStep = autoRes.steps.find(s => s.step === 'composition');
  assert.equal(autoStep.ok, true);
  assert.deepEqual(autoStep.problems, []);
  assert.equal(warns.length, 1);
  assert.match(warns[0], /other_orphan/);

  // Strict --composition: any repo problem fails the check even under --no-emu.
  const strictRes = await check('examples/counter', { noEmu: true, composition: 'strict' }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => fakeComp,
    warn: () => {},
  });
  assert.equal(strictRes.ok, false);
  const strictStep = strictRes.steps.find(s => s.step === 'composition');
  assert.equal(strictStep.ok, false);
  assert.deepEqual(strictStep.problems, ['orphan app "other_orphan": missing']);
  assert.match(render(strictRes), /\[FAIL\] composition 1 problem\(s\)/);

  // Off --no-composition: skipped with exact reason '--no-composition'.
  const offRes = await check('examples/counter', { noEmu: true, composition: 'off' }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => { throw new Error('must not run when --no-composition'); },
    warn: () => {},
  });
  assert.equal(offRes.ok, true);
  assert.deepEqual(offRes.steps.find(s => s.step === 'composition'), {
    step: 'composition',
    skipped: '--no-composition',
  });
});

test('CLI: lume composition [--json], mutually exclusive flags, and --help coverage', async () => {
  const cli = new URL('./lume.js', import.meta.url).pathname;
  const counterDir = new URL('../../examples/counter', import.meta.url).pathname;

  const help = await execFileAsync(process.execPath, [cli, '--help']);
  assert.match(help.stdout, /--composition\|--no-composition/);
  assert.match(help.stdout, /lume composition \[--json\]/);

  await assert.rejects(
    execFileAsync(process.execPath, [cli, 'check', counterDir, '--composition', '--no-composition']),
    err => /mutually exclusive/.test(err.stderr),
  );

  const compText = await execFileAsync(process.execPath, [cli, 'composition']);
  assert.match(compText.stdout, /^composition: 0 problem\(s\) across \d+ apps\n$/);

  const compJson = await execFileAsync(process.execPath, [cli, 'composition', '--json']);
  const parsed = JSON.parse(compJson.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.problems, []);
  assert.ok(Array.isArray(parsed.apps) && parsed.apps.length >= 97);

  const checkSkip = await execFileAsync(process.execPath, [cli, 'check', counterDir, '--no-composition', '--no-emu', '--json']);
  const parsedSkip = JSON.parse(checkSkip.stdout);
  assert.equal(parsedSkip.ok, true);
  assert.deepEqual(parsedSkip.steps.find(s => s.step === 'composition'), {
    step: 'composition',
    skipped: '--no-composition',
  });
});
