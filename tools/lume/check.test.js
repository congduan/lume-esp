import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  check, render, parseAllocGrowth, ALLOC_THRESHOLD_BYTES,
} from './check.js';

const execFileAsync = promisify(execFile);

const SERIAL_EVAL_OK = [
  'I (1881) lume-engine: app eval ok; entering event loop',
  'I (2776) lume-engine: app eval ok; entering event loop',
].join('\n');

function makeEmu(serialLog, extra = {}) {
  return {
    exitCode: 0,
    timedOut: false,
    stdout: '',
    stderr: '',
    serialLog,
    screenshot: 'artifacts/check/counter/tft.png',
    ...extra,
  };
}

function baseDeps(serialLog) {
  return {
    bundle: async () => Buffer.alloc(1024),
    runEmu: async () => makeEmu(serialLog),
    hasLayoutSpec: async () => false,
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
  };
}

test('alloc: constant steady-state samples -> growth 0 and PASS', async () => {
  assert.equal(ALLOC_THRESHOLD_BYTES, 32768);
  const log = [
    SERIAL_EVAL_OK,
    'I (2800) lume-perf: alloc.net=330000 alloc.live=110', // warmup (dropped)
    'I (3800) lume-perf: alloc.net=331840 alloc.live=117',
    'I (4800) lume-perf: alloc.net=331840 alloc.live=117',
    'I (5800) lume-perf: alloc.net=331840 alloc.live=117',
  ].join('\n');

  const parsed = parseAllocGrowth(log);
  assert.equal(parsed.sufficient, true);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.growth, 0);
  assert.equal(parsed.threshold, ALLOC_THRESHOLD_BYTES);
  assert.equal(parsed.samples, 3);
  assert.equal(parsed.totalSamples, 4);

  // Negative growth (GC reclaimed bytes) is also stable.
  const gcLog = [
    'I (1000) lume-perf: alloc.net=350000 alloc.live=120',
    'I (2000) lume-perf: alloc.net=340000 alloc.live=115',
    'I (3000) lume-perf: alloc.net=330000 alloc.live=110',
  ].join('\n');
  const gcParsed = parseAllocGrowth(gcLog);
  assert.equal(gcParsed.sufficient, true);
  assert.equal(gcParsed.ok, true);
  assert.equal(gcParsed.growth, -10000);

  const result = await check('examples/counter', {}, baseDeps(log));
  assert.equal(result.ok, true);
  const step = result.steps.find(s => s.step === 'alloc');
  assert.deepEqual(step, {
    step: 'alloc',
    ok: true,
    growth: 0,
    threshold: ALLOC_THRESHOLD_BYTES,
    samples: 3,
  });
  assert.match(render(result), /\[PASS\] alloc\s+growth 0 B \/ threshold 32768 B \(3 samples\)/);
});

test('alloc: linear leak (+50000/sample) fails alloc step and overall check', async () => {
  const log = [
    SERIAL_EVAL_OK,
    'I (2800) lume-perf: alloc.net=400000 alloc.live=130', // warmup
    'I (3800) lume-perf: alloc.net=450000 alloc.live=140',
    'I (4800) lume-perf: alloc.net=500000 alloc.live=150',
    'I (5800) lume-perf: alloc.net=550000 alloc.live=160',
  ].join('\n');

  const parsed = parseAllocGrowth(log);
  assert.equal(parsed.sufficient, true);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.growth, 100000);
  assert.equal(parsed.samples, 3);

  const result = await check('examples/counter', {}, baseDeps(log));
  assert.equal(result.ok, false);
  const step = result.steps.find(s => s.step === 'alloc');
  assert.equal(step.ok, false);
  assert.equal(step.growth, 100000);
  assert.equal(step.threshold, ALLOC_THRESHOLD_BYTES);
  assert.equal(step.samples, 3);
  assert.match(step.error, /100000 B >= threshold 32768 B/);
  const rendered = render(result);
  assert.match(rendered, /\[FAIL\] alloc\s+growth 100000 B \/ threshold 32768 B \(3 samples\)/);
  assert.match(rendered, /RESULT: FAIL/);
});

test('alloc: 0, 1, or 2 samples are insufficient and skipped in default auto mode', async () => {
  for (const [label, lines, expectedTotal, expectedSteady] of [
    ['zero', [SERIAL_EVAL_OK], 0, 0],
    ['one', [SERIAL_EVAL_OK, 'I (2800) lume-perf: alloc.net=331840 alloc.live=117'], 1, 0],
    ['two', [
      SERIAL_EVAL_OK,
      'I (2800) lume-perf: alloc.net=331840 alloc.live=117',
      'I (3800) lume-perf: alloc.net=331840 alloc.live=117',
    ], 2, 1],
  ]) {
    const log = lines.join('\n');
    const parsed = parseAllocGrowth(log);
    assert.equal(parsed.sufficient, false, label);
    assert.equal(parsed.ok, null, label);
    assert.equal(parsed.growth, null, label);
    assert.equal(parsed.totalSamples, expectedTotal, label);
    assert.equal(parsed.samples, expectedSteady, label);

    const result = await check('examples/counter', {}, baseDeps(log));
    assert.equal(result.ok, true, `default auto mode must not fail on ${label}`);
    const step = result.steps.find(s => s.step === 'alloc');
    assert.deepEqual(step, {
      step: 'alloc',
      skipped: 'profile disabled or insufficient samples',
    });
  }
});

test('alloc: parses real ESP-IDF CRLF serial lines and isolates post-reload window', () => {
  const log = [
    'I (1977) lume-engine: app eval ok; entering event loop\r',
    // Home-boot samples before reload must be ignored even if much smaller.
    'I (1978) lume-perf: alloc.net=100000 alloc.live=40\r',
    'I (2400) lume-perf: alloc.net=100500 alloc.live=41\r',
    'I (2900) lume-engine: engine recv RELOAD -> recycle runtime\r',
    'I (2963) lume-engine: app eval ok; entering event loop\r',
    // Warmup sample immediately after target app eval (dropped by steady window).
    'I (2964) lume-perf: alloc.net=200000 alloc.live=90\r',
    'I (3174) lume-ui-bridge: transition: revealed (overlay removed)\r',
    'I (3965) lume-perf: alloc.net=331840 alloc.live=117\r',
    'I (4966) lume-perf: alloc.net=332040 alloc.live=118\r',
    'I (5967) lume-perf: alloc.net=332840 alloc.live=119\r',
  ].join('\n');

  const parsed = parseAllocGrowth(log);
  assert.equal(parsed.sufficient, true);
  assert.equal(parsed.totalSamples, 4);
  assert.equal(parsed.samples, 3);
  assert.equal(parsed.first, 331840);
  assert.equal(parsed.last, 332840);
  assert.equal(parsed.growth, 1000);
  assert.equal(parsed.ok, true);
});

test('alloc: strict --alloc-gate fails when samples are insufficient', async () => {
  const result = await check('examples/counter', { allocGate: 'strict' }, baseDeps(SERIAL_EVAL_OK));
  assert.equal(result.ok, false);
  const step = result.steps.find(s => s.step === 'alloc');
  assert.equal(step.ok, false);
  assert.equal(step.error, 'insufficient alloc samples (profile disabled?)');
  assert.equal(step.samples, 0);
  assert.equal(step.threshold, ALLOC_THRESHOLD_BYTES);
  const rendered = render(result);
  assert.match(rendered, /\[FAIL\] alloc/);
  assert.match(rendered, /insufficient alloc samples \(profile disabled\?\)/);
});

test('alloc: --no-alloc-gate skips the step even when serial log leaks', async () => {
  const leaky = [
    SERIAL_EVAL_OK,
    'I (2800) lume-perf: alloc.net=400000 alloc.live=130',
    'I (3800) lume-perf: alloc.net=500000 alloc.live=150',
    'I (4800) lume-perf: alloc.net=600000 alloc.live=170',
  ].join('\n');
  const result = await check('examples/counter', { allocGate: 'off' }, baseDeps(leaky));
  assert.equal(result.ok, true);
  const step = result.steps.find(s => s.step === 'alloc');
  assert.deepEqual(step, { step: 'alloc', skipped: 'disabled' });
  assert.match(render(result), /\[SKIP\] alloc\s+disabled/);
});

test('alloc: threshold boundary uses strict < (aligned with check_alloc_leak.py:73)', () => {
  const atLimit = [
    'I (1000) lume-perf: alloc.net=300000 alloc.live=100',
    'I (2000) lume-perf: alloc.net=300000 alloc.live=100',
    `I (3000) lume-perf: alloc.net=${300000 + ALLOC_THRESHOLD_BYTES} alloc.live=120`,
  ].join('\n');
  const belowLimit = [
    'I (1000) lume-perf: alloc.net=300000 alloc.live=100',
    'I (2000) lume-perf: alloc.net=300000 alloc.live=100',
    `I (3000) lume-perf: alloc.net=${300000 + ALLOC_THRESHOLD_BYTES - 1} alloc.live=120`,
  ].join('\n');

  const pBelow = parseAllocGrowth(belowLimit);
  assert.equal(pBelow.growth, ALLOC_THRESHOLD_BYTES - 1);
  assert.equal(pBelow.ok, true);

  const pAt = parseAllocGrowth(atLimit);
  assert.equal(pAt.growth, ALLOC_THRESHOLD_BYTES);
  assert.equal(pAt.ok, false);
});

test('alloc: --no-emu and --visual skip alloc without running emu', async () => {
  const noEmu = await check('examples/counter', { noEmu: true }, {
    bundle: async () => Buffer.alloc(100),
    runEmu: async () => { throw new Error('must not run'); },
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
  });
  assert.equal(noEmu.ok, true);
  assert.deepEqual(noEmu.steps.find(s => s.step === 'alloc'), { step: 'alloc', skipped: '--no-emu' });

  const visual = await check('examples/counter', { visual: true }, {
    bundle: async () => Buffer.alloc(100),
    runEmu: async () => { throw new Error('must not run'); },
    runVisual: async () => ({ ok: true, frames: 3, file: 'visual.json' }),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
  });
  assert.equal(visual.ok, true);
  assert.deepEqual(visual.steps.find(s => s.step === 'alloc'), {
    step: 'alloc',
    skipped: '--visual uses browser simulator',
  });
});

test('alloc CLI: --help documents flags, mutually exclusive flags rejected, --json emits alloc step', async () => {
  const cli = new URL('./lume.js', import.meta.url).pathname;
  const counterDir = new URL('../../examples/counter', import.meta.url).pathname;

  const help = await execFileAsync(process.execPath, [cli, 'check', '--help']);
  assert.match(help.stdout, /--alloc-gate\|--no-alloc-gate/);

  await assert.rejects(
    execFileAsync(process.execPath, [cli, 'check', counterDir, '--alloc-gate', '--no-alloc-gate']),
    err => /mutually exclusive/.test(err.stderr),
  );

  const noEmuJson = await execFileAsync(process.execPath, [cli, 'check', counterDir, '--no-emu', '--json']);
  const parsed = JSON.parse(noEmuJson.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.steps.find(s => s.step === 'alloc'), { step: 'alloc', skipped: '--no-emu' });

  const disabledJson = await execFileAsync(process.execPath, [cli, 'check', counterDir, '--no-emu', '--no-alloc-gate', '--json']);
  const parsedDisabled = JSON.parse(disabledJson.stdout);
  assert.equal(parsedDisabled.ok, true);
  assert.deepEqual(parsedDisabled.steps.find(s => s.step === 'alloc'), { step: 'alloc', skipped: 'disabled' });
});
