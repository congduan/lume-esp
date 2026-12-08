# r382 — PROPS_DRIFT: shell component prop declarations vs implementation reads

**Scope**: tool + test + one-line type fix. Zero firmware changes, zero runtime/shell.js changes.

## §1 Background and empirical basis

The r380/r381 rounds closed two classes of *generated-artifact* drift (playground bundles, docs-site pages) with content-based freshness gates. This round closes a third, older drift class: **declared-but-unread props on `lume.ui.shell` components**.

`lume contract` already cross-checked JS members vs `runtime/types/lume.d.ts` at the *namespace* level (40 namespaces, 108 JS members, 276 d.ts members) and reported `0 problem(s)`. That check operates on whole component names — it answers "does `Checkbox` exist in both places", not "does `Checkbox` honour the options its Props interface promises".

Empirical evidence collected before changing anything:

- `runtime/shell.js:1341` `function Checkbox(p)` reads `p.onChange`, `p.boxSize`, `p.height`, `p.value`, `p.label`, `p.disabled`, `p.x`, `p.y` — and never `p.style`.
- `runtime/types/lume.d.ts:567` nevertheless declared `style?: lume.ui.Style;` on `CheckboxProps`.

So an app author could pass `style: {...}` to `Checkbox`, get no error, and get no effect: a silent typings/behaviour divergence that no existing gate could see. Applying the same scan across the shell namespace found **exactly one** such declaration across 51 analysed components — the rest either do read every declared member, or forward the whole props object to a helper (27 components).

## §2 Change

### `tools/lume/contract.js` — sixth check `PROPS_DRIFT`

- `parseDts` now records `props` for every `interface *Props` under a namespace. Member lines are attributed via an `ifaceOpen = { index, depth }` marker rather than the `expectedDepth` guard, because interface members sit one brace deeper than the namespace-level declarations that guard covers. The marker is cleared when depth drops back below it.
- `extractFunctionPropReads(source, fnName)` (exported) performs a **pure textual** scan — no `vm` evaluation — of `function <name>(<arg>) { ... }`:
  - brace-balanced body extraction,
  - alias closure (`var p = props;`, `var p = isObj ? props : null;`, `x = props`),
  - direct reads `arg.foo`, bracket reads `arg['foo']`,
  - `forwardsAll` detection for `Object.assign(..., props)` / `...props` / whole-object forwarding into a helper call, in which case property-level drift cannot be decided and the component is skipped.
- `checkContract` iterates `dts.interfaces` where `ns === 'lume.ui.shell'` and `isProps`, maps `XxxProps` -> `function Xxx`, and emits a `PROPS_DRIFT` **warning** for every declared non-method member that the implementation never reads. Warnings (not problems) on purpose: a genuinely-unused declaration is a cleanup item, not a broken contract, and `lume contract` must stay exit 0 for the CI matrix.
- `renderContract` prints a summary line: `props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props`.

### `runtime/types/lume.d.ts` — drop `style` from `CheckboxProps`

The one real finding. `Checkbox(p)` never reads `p.style`; the declaration was removed so the type surface matches behaviour. This is the only d.ts change in the round. `gen_api_docs.py --check` still reports `api.html is up to date with lume.d.ts (244 entries)` (the top-level API catalogue is unchanged; only a props member was removed), and `scripts/check_website.py` reports none missing / none invented.

### `tests/r382_props_drift.js` — new harness, 10/10 PASS

Synthetic temp repos only; never writes the real `runtime/shell.js`.

## §3 Evidence (raw output)

```
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ node tests/r382_props_drift.js
PASS 1 clean tree has 0 contract problems and 0 PROPS_DRIFT warnings
PASS 2 summary.propsDrift analyses 51 shell components with declared props
PASS 3 no component reports declared-unread props on the clean tree
PASS 4 components forwarding props to helpers are flagged forwardsAll and never reported
PASS 5 alias resolution: `var p = isObj ? props : null` reads are attributed to the component
PASS 6 injected unread prop raises exactly one PROPS_DRIFT naming it
PASS 7 removing a declared-but-read prop does not raise PROPS_DRIFT (reverse direction skipped)
PASS 8 renderContract prints the props-drift summary line and valid JSON summary
PASS 9 extractFunctionPropReads is a pure text scan (no vm evaluation, works on a synthetic source)
PASS 10 runtime/shell.js remained untouched by this harness (no residual drift)

r382_props_drift: 10/10 PASS
```

```
$ for f in tests/*.js; do node "$f" >/tmp/out 2>&1 || echo "FAIL $f"; done
SWEEP_DONE
FAIL tests/r381_docs_freshness.js

$ node tests/r381_docs_freshness.js
assert: actual: 'M runtime/types/lume.d.ts'  expected: ''
    at tests/r381_docs_freshness.js:151
```

**Analysis of the one sweep failure**: `r381_docs_freshness.js` asserts the *working tree* is clean on tracked docs at the end of the run. It is not a code regression — it fired because the r382 `lume.d.ts` edit was uncommitted at sweep time. Re-running after the fix is committed is the check; the assertion is about tree cleanliness, not about generator output. (Both `gen_api_docs.py --check` and `check_website.py` pass independently with the edit in place, which is the substantive question.)

```
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (244 entries)

$ python3 scripts/check_website.py
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/stale-check.mjs
unlisted (info): launcher, net_check, nettest_open, typewriter_min
124 ok, 0 stale, 0 missing, 0 orphan

$ npm test --prefix tools/lume
# tests 121
# pass 121
# fail 0

$ git diff --stat -- firmware/ sdkconfig*
(empty)
```

## §4 Unverified

- **No on-device or emulator acceptance**: pure host verification (`lume contract`, harnesses, `--no-emu` generators). No `idf.py build`, no esp32sim (disk at 93%, 3.4G free).
- **`PROPS_DRIFT` is a warning, not a CI gate.** It is deliberately not wired into the `tests.yml` matrix this round: the check is new and its historical false-positive rate is unknown. Promoting it to a failing gate should follow a few rounds of it staying at zero warnings.
- **Only `lume.ui.shell` is scanned.** Other namespaces (`lume.ui` core components, hardware namespaces) are C-backed and their props are validated by `tests/bridge_protocol.c` static asserts instead; extending the textual scan there would be guessing at code that is not in JS.
- Milestone checkboxes untouched.
