import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  checkContract,
  renderContract,
  parseDts,
  filterAppContractProblems,
  KNOWN_C_BACKED_NAMESPACES,
} from './contract.js';
import { check, render } from './check.js';

const execFileAsync = promisify(execFile);

const CLEAN_DTS = `
declare namespace lume.ui.shell {
  interface CardProps {
    title?: string;
  }
  type CardStyle = 'flat' | 'raised';
  function Card(props?: CardProps): number;
  namespace Toast {
    function show(msg: string): void;
  }
  function SwipeRow(props?: { width?: number }): { close(): void };
  namespace SwipeRow {
    function closeAll(): void;
  }
}

declare namespace lume.storage.prefs {
  function getString(key: string, fallback: string): string;
  function keys(prefix?: string): string[];
}

declare namespace lume.gpio {
  function read(pin: number): number;
}

declare namespace lume {
  const ui: typeof lume.ui;
  const storage: typeof lume.storage;
  const gpio: typeof lume.gpio;
}
`;

const CLEAN_SHELL = `
(function () {
  function Card() { return 1; }
  var Toast = { show: function () {} };
  function SwipeRow() { return { close: function () {} }; }
  SwipeRow.closeAll = function () {};
  lume.ui = lume.ui || {};
  lume.ui.shell = {
    Card: Card,
    Toast: Toast,
    SwipeRow: SwipeRow
  };
  var prefs = {
    getString: function () { return ''; },
    keys: function () { return []; }
  };
  lume.storage = lume.storage || {};
  lume.storage.prefs = prefs;
})();
`;

function makeFixture(overrides = {}) {
  return {
    dtsText: overrides.dtsText ?? CLEAN_DTS,
    preludeSrc: overrides.preludeSrc ?? '',
    shellSrc: overrides.shellSrc ?? CLEAN_SHELL,
    /* r392: synthetic fixtures must not pick up the real optional module. */
    wristSrc: overrides.wristSrc ?? '',
    cBackedNamespaces: overrides.cBackedNamespaces ?? ['lume.gpio'],
    dtsOnlyMembers: overrides.dtsOnlyMembers ?? [],
  };
}

test('1. clean input -> ok: true, problems: [], warnings: [], accurate summary', () => {
  const res = checkContract(makeFixture());
  assert.equal(res.ok, true);
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  assert.equal(res.summary.jsMembers, 6); // Card, Toast.show, SwipeRow, SwipeRow.closeAll, prefs.getString, prefs.keys
  assert.equal(res.summary.namespaces, 6); // lume.ui.shell, Toast, SwipeRow, prefs, gpio, lume
  assert.match(
    renderContract(res),
    /^contract: 0 problem\(s\) across 6 namespaces \(6 JS, \d+ d\.ts, 0 warning\(s\)\)\n$/,
  );
});

test('2. MISSING_DECLARATION: JS has foo, d.ts omits it -> 1 problem with code and path', () => {
  const res = checkContract(makeFixture({
    shellSrc: CLEAN_SHELL + '\nlume.ui.shell.foo = function () {};\n',
  }));
  assert.equal(res.ok, false);
  assert.equal(res.problems.length, 1);
  assert.equal(res.problems[0].code, 'MISSING_DECLARATION');
  assert.equal(res.problems[0].path, 'lume.ui.shell.foo');
});

test('3. MISSING_IMPL: d.ts declares bar, JS omits it -> 1 problem with code and path', () => {
  const dts = CLEAN_DTS.replace(
    'function Card(props?: CardProps): number;',
    'function Card(props?: CardProps): number;\n  function bar(): void;',
  );
  const res = checkContract(makeFixture({ dtsText: dts }));
  assert.equal(res.ok, false);
  assert.equal(res.problems.length, 1);
  assert.equal(res.problems[0].code, 'MISSING_IMPL');
  assert.equal(res.problems[0].path, 'lume.ui.shell.bar');
});

test('4. false-positive guards: interface/type ignored, typeof alias ignored, nested namespace recursion matches', () => {
  const dts = `
declare namespace lume.ui.shell {
  interface HelperItem { id: string; }
  type LocalAlias = 'a' | 'b';
  interface BoxProps { item?: HelperItem; mode?: LocalAlias; }
  function Box(props?: BoxProps): number;
  namespace Toast {
    function show(msg: string): void;
    function hide(): void;
  }
}
declare namespace lume {
  const ui: typeof lume.ui;
}
`;
  const shell = `
(function () {
  lume.ui = {
    shell: {
      Box: function () { return 1; },
      Toast: { show: function () {}, hide: function () {} }
    }
  };
})();
`;
  const clean = checkContract({ dtsText: dts, preludeSrc: '', shellSrc: shell, wristSrc: '', cBackedNamespaces: [], dtsOnlyMembers: [] });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.problems, []);
  assert.deepEqual(clean.warnings, []);

  // Removing Toast.hide from JS must trigger MISSING_IMPL on lume.ui.shell.Toast.hide.
  const broken = checkContract({
    dtsText: dts,
    preludeSrc: '',
    shellSrc: 'lume.ui = { shell: { Box: function () {}, Toast: { show: function () {} } } };',
    wristSrc: '',
    cBackedNamespaces: [],
    dtsOnlyMembers: [],
  });
  assert.equal(broken.ok, false);
  assert.equal(broken.problems.length, 1);
  assert.equal(broken.problems[0].code, 'MISSING_IMPL');
  assert.equal(broken.problems[0].path, 'lume.ui.shell.Toast.hide');
});

test('5. DUPLICATE_MEMBER: same function declared twice in one namespace -> problem', () => {
  const dts = CLEAN_DTS.replace(
    'function Card(props?: CardProps): number;',
    'function Card(props?: CardProps): number;\n  function Card(props?: CardProps): number;',
  );
  const res = checkContract(makeFixture({ dtsText: dts }));
  assert.equal(res.ok, false);
  assert.ok(res.problems.some(p => p.code === 'DUPLICATE_MEMBER' && p.path === 'lume.ui.shell.Card'));
});

test('6. UNREFERENCED_INTERFACE: orphan XxxProps in lume.ui.shell -> warning only (ok stays true)', () => {
  const dts = CLEAN_DTS.replace(
    'interface CardProps {',
    'interface OrphanProps { unused?: boolean; }\n  interface CardProps {',
  );
  const res = checkContract(makeFixture({ dtsText: dts }));
  assert.equal(res.ok, true);
  assert.deepEqual(res.problems, []);
  assert.equal(res.warnings.length, 1);
  assert.equal(res.warnings[0].code, 'UNREFERENCED_INTERFACE');
  assert.equal(res.warnings[0].path, 'lume.ui.shell.OrphanProps');
});

test('7. DTS_SELF_INCONSISTENT: typeof lume.missing.thing -> problem (comments ignored)', () => {
  const dts = CLEAN_DTS.replace(
    'const gpio: typeof lume.gpio;',
    'const gpio: typeof lume.gpio;\n  const ghost: typeof lume.missing.thing;',
  );
  const res = checkContract(makeFixture({ dtsText: dts }));
  assert.equal(res.ok, false);
  assert.ok(res.problems.some(p => p.code === 'DTS_SELF_INCONSISTENT' && p.path === 'lume.missing.thing'));

  // A typeof inside a JSDoc comment must NOT trigger DTS_SELF_INCONSISTENT.
  const commentOnly = CLEAN_DTS + '\n/** Example: if (typeof lume.missing.thing === "function") {} */\n';
  const resComment = checkContract(makeFixture({ dtsText: commentOnly }));
  assert.equal(resComment.ok, true);
});

test('8. KNOWN_C_BACKED_NAMESPACES: listed C namespaces skip MISSING_IMPL while unlisted namespaces fail', () => {
  assert.ok(KNOWN_C_BACKED_NAMESPACES.includes('lume.gpio'));
  assert.ok(KNOWN_C_BACKED_NAMESPACES.includes('lume.perf'));

  const dts = `
declare namespace lume.gpio {
  function read(pin: number): number;
}
declare namespace lume.unlisted {
  function mystery(): number;
}
`;
  const res = checkContract({
    dtsText: dts,
    preludeSrc: '',
    shellSrc: '',
    wristSrc: '',
    cBackedNamespaces: ['lume.gpio'],
    dtsOnlyMembers: [],
  });
  assert.equal(res.ok, false);
  assert.equal(res.problems.length, 1);
  assert.equal(res.problems[0].code, 'MISSING_IMPL');
  assert.equal(res.problems[0].path, 'lume.unlisted.mystery');
});

test('tmp directory rootDir mode: checkContract(tmpDir) reads disk files cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lume-contract-test-'));
  try {
    await mkdir(join(dir, 'runtime/types'), { recursive: true });
    await writeFile(join(dir, 'runtime/types/lume.d.ts'), CLEAN_DTS, 'utf8');
    await writeFile(join(dir, 'runtime/shell.js'), CLEAN_SHELL, 'utf8');
    const clean = checkContract(dir);
    assert.equal(clean.ok, true);

    await writeFile(join(dir, 'runtime/shell.js'), CLEAN_SHELL + '\nlume.ui.shell.Extra = function () {};\n', 'utf8');
    const dirty = checkContract(dir);
    assert.equal(dirty.ok, false);
    assert.equal(dirty.problems[0].code, 'MISSING_DECLARATION');
    assert.equal(dirty.problems[0].path, 'lume.ui.shell.Extra');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('real repository self-check: checkContract() passes with 0 problems and 0 warnings', () => {
  const res = checkContract();
  assert.equal(res.ok, true, 'real repo contract problems:\n' + renderContract(res));
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.warnings, []);
  assert.ok(res.summary.namespaces >= 40);
  assert.ok(res.summary.jsMembers >= 80);
  assert.ok(res.summary.dtsFunctions >= 217);
});

test('check() integration: auto vs strict vs off, --no-emu active, target-app filtering', async () => {
  const fakeContract = {
    ok: false,
    problems: [
      { code: 'MISSING_DECLARATION', path: 'lume.ui.shell.SwipeRow', detail: 'missing in d.ts' },
    ],
    warnings: [
      { code: 'UNREFERENCED_INTERFACE', path: 'lume.ui.shell.OldProps', detail: 'unreferenced' },
    ],
    summary: { namespaces: 40, jsMembers: 82, dtsMembers: 247, problems: 1, warnings: 1 },
  };

  // Auto mode on counter (does NOT use SwipeRow): PASS with warnings.
  const counterWarns = [];
  const autoCounter = await check('examples/counter', { noEmu: true }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => ({ ok: true, apps: [{ name: 'counter', problems: [] }], problems: [], stats: { playground: 1, round: 0, square: 1 } }),
    checkContract: () => fakeContract,
    appSources: async () => [{ file: 'app.js', text: 'lume.theme.set({});' }],
    warn: msg => counterWarns.push(msg),
  });
  assert.equal(autoCounter.ok, true);
  assert.equal(autoCounter.steps.find(s => s.step === 'contract').ok, true);
  assert.ok(counterWarns.some(w => w.includes('SwipeRow')));
  assert.ok(counterWarns.some(w => w.includes('OldProps')));

  // Auto mode on inbox_swipe (USES SwipeRow): FAIL.
  const autoInbox = await check('examples/inbox_swipe', { noEmu: true }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => ({ ok: true, apps: [{ name: 'inbox_swipe', problems: [] }], problems: [], stats: { playground: 1, round: 0, square: 1 } }),
    checkContract: () => fakeContract,
    appSources: async () => [{ file: 'app.js', text: 'import "../../runtime/shell.js"; lume.ui.shell.SwipeRow({});' }],
    warn: () => {},
  });
  assert.equal(autoInbox.ok, false);
  const inboxStep = autoInbox.steps.find(s => s.step === 'contract');
  assert.equal(inboxStep.ok, false);
  assert.equal(inboxStep.problems.length, 1);
  assert.match(render(autoInbox), /\[FAIL\] contract 1 problem\(s\)/);
  assert.match(render(autoInbox), /MISSING_DECLARATION lume\.ui\.shell\.SwipeRow/);

  // Strict --contract fails even on unrelated app.
  const strictRes = await check('examples/counter', { noEmu: true, contract: 'strict' }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => ({ ok: true, apps: [{ name: 'counter', problems: [] }], problems: [], stats: { playground: 1, round: 0, square: 1 } }),
    checkContract: () => fakeContract,
    warn: () => {},
  });
  assert.equal(strictRes.ok, false);
  assert.equal(strictRes.steps.find(s => s.step === 'contract').mode, 'strict');

  // Off --no-contract skips the step cleanly.
  const offRes = await check('examples/counter', { noEmu: true, contract: 'off' }, {
    bundle: async () => Buffer.alloc(100),
    checkFwImage: async () => ({ stale: false, reason: 'ok', imageBase: 'abc1234', head: 'abc1234', preludeChangedSinceImage: [] }),
    checkComposition: () => ({ ok: true, apps: [{ name: 'counter', problems: [] }], problems: [], stats: { playground: 1, round: 0, square: 1 } }),
    checkContract: () => { throw new Error('must not run when --no-contract'); },
    warn: () => {},
  });
  assert.equal(offRes.ok, true);
  assert.deepEqual(offRes.steps.find(s => s.step === 'contract'), {
    step: 'contract',
    skipped: '--no-contract',
  });
});

test('CLI: lume contract [--json], rejects positional args, mutually exclusive flags, --help coverage', async () => {
  const cli = new URL('./lume.js', import.meta.url).pathname;
  const counterDir = new URL('../../examples/counter', import.meta.url).pathname;

  const help = await execFileAsync(process.execPath, [cli, '--help']);
  assert.match(help.stdout, /--contract\|--no-contract/);
  assert.match(help.stdout, /lume contract \[--json\]/);

  await assert.rejects(
    execFileAsync(process.execPath, [cli, 'check', counterDir, '--contract', '--no-contract']),
    err => /mutually exclusive/.test(err.stderr),
  );

  await assert.rejects(
    execFileAsync(process.execPath, [cli, 'contract', 'extra-arg']),
    err => /contract takes no positional arguments/.test(err.stderr),
  );

  const text = await execFileAsync(process.execPath, [cli, 'contract']);
  assert.match(text.stdout, /^contract: 0 problem\(s\) across \d+ namespaces /);

  const jsonOut = await execFileAsync(process.execPath, [cli, 'contract', '--json']);
  const parsed = JSON.parse(jsonOut.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.problems, []);
  assert.ok(parsed.summary.namespaces >= 40);

  const skipOut = await execFileAsync(process.execPath, [cli, 'check', counterDir, '--no-contract', '--no-emu', '--json']);
  const parsedSkip = JSON.parse(skipOut.stdout);
  assert.equal(parsedSkip.ok, true);
  assert.deepEqual(parsedSkip.steps.find(s => s.step === 'contract'), {
    step: 'contract',
    skipped: '--no-contract',
  });
});

test('parseDts and filterAppContractProblems helpers stay pure and accurate', () => {
  const parsed = parseDts(CLEAN_DTS);
  assert.ok(parsed.functions.some(f => f.qual === 'lume.ui.shell.SwipeRow.closeAll'));
  assert.ok(parsed.consts.some(c => c.qual === 'lume.ui' && c.isTypeofAlias));

  const { ownProblems, otherProblems } = filterAppContractProblems(
    [
      { code: 'MISSING_DECLARATION', path: 'lume.ui.shell.SwipeRow', detail: 'x' },
      { code: 'MISSING_IMPL', path: 'lume.anim.missingFn', detail: 'y' },
    ],
    [{ file: 'app.js', text: 'import "../../runtime/shell.js"; var s = lume.ui.shell; s.SwipeRow({});' }],
  );
  assert.equal(ownProblems.length, 1);
  assert.equal(ownProblems[0].path, 'lume.ui.shell.SwipeRow');
  assert.equal(otherProblems.length, 1);
  assert.equal(otherProblems[0].path, 'lume.anim.missingFn');
});
