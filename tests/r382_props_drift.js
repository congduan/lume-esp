/* r382: PROPS_DRIFT contract gate harness.
 *
 * Asserts that tools/lume/contract.js compares every `interface XxxProps`
 * declared under `lume.ui.shell` in runtime/types/lume.d.ts against the
 * properties actually read by `function Xxx(props)` in runtime/shell.js:
 *
 *   - clean tree -> 0 PROPS_DRIFT warnings (all 51 shell components consistent)
 *   - injected unread prop -> exactly one PROPS_DRIFT warning naming it
 *   - injected read-but-undeclared prop -> no PROPS_DRIFT (that is a separate
 *     class; the name-level MISSING_DECLARATION check owns it)
 *   - components that forward the whole props object to a helper are skipped
 *     (`forwardsAll`), never reported as drift
 *   - alias resolution: `var p = props;` and `var p = isObj ? props : null;`
 *     are followed so a props object read through an alias still counts
 *
 * Pure host harness: reads files, never touches the board, never runs emu.
 * Usage: node tests/r382_props_drift.js
 */
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync, copyFileSync, unlinkSync } = require('node:fs');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = join(__dirname, '..');
const DTS = join(ROOT, 'runtime/types/lume.d.ts');
const SHELL = join(ROOT, 'runtime/shell.js');

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('PASS ' + name);
  } catch (err) {
    failed += 1;
    console.log('FAIL ' + name);
    console.log('     ' + (err && err.message ? err.message.split('\n')[0] : err));
  }
}

async function loadModule() {
  return import(pathToFileURL(join(ROOT, 'tools/lume/contract.js')).href);
}

/* Run a body against a temporarily mutated d.ts, always restoring. */
function withPerturbedDts(mutate, fn) {
  const backup = DTS + '.r382.bak';
  copyFileSync(DTS, backup);
  try {
    const src = readFileSync(DTS, 'utf8');
    const next = mutate(src);
    assert.notEqual(next, src, 'mutation must change the d.ts source');
    writeFileSync(DTS, next);
    return fn();
  } finally {
    copyFileSync(backup, DTS);
    unlinkSync(backup);
  }
}

function driftWarnings(result) {
  return (result.warnings || []).filter(w => w.code === 'PROPS_DRIFT');
}

(async () => {
  const mod = await loadModule();
  const contract = mod.checkContract;

  check('1 clean tree has 0 contract problems and 0 PROPS_DRIFT warnings', () => {
    const r = contract(ROOT);
    assert.equal(r.problems.length, 0, 'expected 0 problems, got ' + JSON.stringify(r.problems));
    assert.equal(driftWarnings(r).length, 0, 'expected 0 PROPS_DRIFT, got ' + JSON.stringify(driftWarnings(r)));
  });

  check('2 summary.propsDrift analyses 51 shell components with declared props', () => {
    const r = contract(ROOT);
    const d = r.summary.propsDrift;
    assert.ok(Array.isArray(d), 'summary.propsDrift must be an array');
    assert.equal(d.length, 51, 'expected 51 analysed components, got ' + d.length);
    const declared = d.filter(c => c.declared.length > 0);
    assert.ok(declared.length >= 45, 'expected >=45 components with declared props, got ' + declared.length);
    for (const c of d) {
      assert.ok(Array.isArray(c.read), c.component + '.read must be an array');
      assert.ok(Array.isArray(c.notRead), c.component + '.notRead must be an array');
    }
  });

  check('3 no component reports declared-unread props on the clean tree', () => {
    const r = contract(ROOT);
    const drifted = r.summary.propsDrift.filter(c => !c.forwardsAll && c.notRead.length > 0);
    assert.deepEqual(drifted.map(c => c.component), [], 'unexpected drift: ' + JSON.stringify(drifted));
  });

  check('4 components forwarding props to helpers are flagged forwardsAll and never reported', () => {
    const r = contract(ROOT);
    const fwd = r.summary.propsDrift.filter(c => c.forwardsAll);
    assert.ok(fwd.length >= 20, 'expected >=20 forwarded components, got ' + fwd.length);
    for (const c of fwd) {
      assert.equal(driftWarnings(r).filter(w => w.path.includes('.' + c.component + '(')).length, 0,
        c.component + ' forwards props but was reported as drift');
    }
  });

  check('5 alias resolution: `var p = isObj ? props : null` reads are attributed to the component', () => {
    const r = contract(ROOT);
    /* Chip aliases `props` -> `p`; without alias following it would read 0 props
     * and every declared member would look unread. */
    const chip = r.summary.propsDrift.find(c => c.component === 'Chip');
    assert.ok(chip, 'Chip must be analysed');
    assert.ok(chip.read.length >= 10, 'Chip should read >=10 props via alias, got ' + chip.read.length);
    assert.deepEqual(chip.notRead, [], 'Chip must have no unread declared props');
  });

  check('6 injected unread prop raises exactly one PROPS_DRIFT naming it', () => {
    withPerturbedDts(
      src => src.replace(
        'interface DialogProps {\n    title: string;',
        'interface DialogProps {\n    bogusUnreadOption?: number;\n    title: string;',
      ),
      () => {
        const r = contract(ROOT);
        const drift = driftWarnings(r);
        assert.equal(drift.length, 1, 'expected exactly 1 PROPS_DRIFT, got ' + JSON.stringify(drift));
        assert.ok(drift[0].path.includes('Dialog'), 'warning should name Dialog, got ' + drift[0].path);
        assert.ok(drift[0].path.includes('bogusUnreadOption'), 'warning should name the prop, got ' + drift[0].path);
        assert.equal(r.problems.length, 0, 'PROPS_DRIFT is a warning, not a problem');
      },
    );
    const clean = contract(ROOT);
    assert.equal(driftWarnings(clean).length, 0, 'restore must clear the warning');
  });

  check('7 removing a declared-but-read prop does not raise PROPS_DRIFT (reverse direction skipped)', () => {
    withPerturbedDts(
      src => src.replace(
        '    /** Remove handler invoked when the right-side \'x\' slot is pressed (only when removable is true and not disabled). */\n    onRemove?: () => void;\n',
        '',
      ),
      () => {
        const r = contract(ROOT);
        assert.equal(driftWarnings(r).length, 0,
          'read-but-undeclared is a different class; PROPS_DRIFT must stay silent');
      },
    );
  });

  check('8 renderContract prints the props-drift summary line and valid JSON summary', () => {
    const r = contract(ROOT);
    const text = mod.renderContract(r);
    assert.ok(/props-drift \(r382\): 51 shell component\(s\) checked/.test(text),
      'summary line missing from text output:\n' + text);
    const json = JSON.parse(mod.renderContract(r, { json: true }));
    assert.equal(json.problems.length, 0);
    assert.equal(json.summary.propsDrift.length, 51);
  });

  check('9 extractFunctionPropReads is a pure text scan (no vm evaluation, works on a synthetic source)', () => {
    const src = 'function Fancy(props) {\n  var p = props || {};\n  var a = p.alpha;\n  var b = p["beta"];\n  return { a: a, b: b, c: p.gamma };\n}\n';
    const info = mod.extractFunctionPropReads(src, 'Fancy');
    assert.ok(info, 'must find function Fancy');
    assert.equal(info.arg, 'props');
    assert.deepEqual(info.reads.slice().sort(), ['alpha', 'beta', 'gamma']);
    assert.equal(info.forwardsAll, false);
    const fwd = mod.extractFunctionPropReads('function H(props) { return helper(props); }', 'H');
    assert.equal(fwd.forwardsAll, true, 'bare props forwarding must set forwardsAll');
    assert.equal(mod.extractFunctionPropReads('function Missing(p) {}', 'Nope'), null, 'absent function returns null');
  });

  check('10 runtime/shell.js remained untouched by this harness (no residual drift)', () => {
    /* Guard against a mutating bug in withPerturbedDts: shell.js is read-only here. */
    const shell = readFileSync(SHELL, 'utf8');
    assert.ok(shell.includes('function Chip(props)'), 'shell.js should still contain Chip');
    const r = contract(ROOT);
    assert.equal(r.problems.length, 0);
  });

  console.log('');
  console.log('r382_props_drift: ' + passed + '/' + (passed + failed) + ' PASS' + (failed ? ', ' + failed + ' FAIL' : ''));
  process.exit(failed ? 1 : 0);
})();
