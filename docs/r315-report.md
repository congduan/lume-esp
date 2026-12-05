# r315 animation orchestration: `sequence()` and `stagger()`

## 1. Baseline evidence

At `f72a7a1c`, `lume.anim.to(node, opts)` animates a single node/attr pair and
returns a token. r314 added 15 Easings.net curves plus `delayMs` (0..60000),
`repeat` (0..1000) and `direction` (`normal`|`alternate`), all paced by one
shared 16 ms `lume.system.setInterval` (`__animSoft` / `__animSoftTick` /
`__animSoftStart` / `__animTimer`). The four original native curves still route
through `nativeAnimate`. Replacements are keyed by node+attr: a later `to()` on
the same key overwrites the earlier and suppresses its completion via
`__animForget` / `__animActive`.

There was no orchestration layer: no `sequence` and no `stagger` anywhere in
`prelude.js` or `runtime/types/lume.d.ts` (grep confirmed empty before the
change). r314's report (`docs/archive/r314-report.md` §5) explicitly listed
keyframe DSL / gesture scrubbing / orchestration as out of scope, which is the
gap this round closes.

`completion` is delivered through `__lume_dispatchAnimComplete(token)`: it looks
up `__animKey[token]`, verifies `__animActive[key] === token` (dropping stale
completions from a superseded animation), calls `__animForget(key)`, then invokes
the stored callback. Any orchestration design must therefore ride on `to()`'s
existing `onComplete` rather than spawn its own interval.

## 2. Implementation

Both helpers live in `prelude.js` under `lume.anim`. Neither creates an interval;
each internally calls `lume.anim.to(...)`, so they inherit the single shared
16 ms scheduler and the node+attr replacement semantics for free.

### `lume.anim.sequence(steps, options?) => { cancel() }`

- `steps` is an array of `to()` option objects (without `onComplete`): each is
  `{ node, attr, from?, to, durationMs, easing?, delayMs?, repeat?, direction? }`.
- Steps run in order: step *i*'s `onComplete` advances the chain to step *i+1*.
  Only one step animates at a time.
- `options.onComplete` fires exactly once, after the last step finishes.
- `options.onStep?.(index)` fires when a step *starts* (before its animation
  launches), for JS-side observation.
- `cancel()` cancels the currently running step (`lume.anim.cancel(node, attr)`),
  flips a `cancelled` latch, and stops any later step from launching. A cancelled
  sequence never runs its `onComplete`.
- Empty `steps`: `startNext` immediately reaches the finished marker and runs
  `options.onComplete` once (no throw).

**Trade-off (external cancel):** if a step's node/attr is cancelled by *another*
caller, its `onComplete` is suppressed by the node+attr replacement rule, so the
chain cannot advance and the sequence simply stops (no further steps, no
`onComplete`). This is the honest signal: the real animation no longer happens,
so pretending to continue would animate from a frozen state.

### `lume.anim.stagger(nodes, makeStep, options) => { cancel() }`

- `nodes`: array of node ids. `makeStep(node, index)` returns that node's
  `to()` options.
- `options = { eachMs?: number, onComplete?: () => void }`; `eachMs` defaults to
  40 ms and must be an integer in `0..60000`.
- Offset is implemented by adding `i * eachMs` to each step's `delayMs` and
  firing all `to()` calls at once, then relying on r314's delay handling (the
  delay is measured from emission). This reuses the existing timer; no per-node
  interval is created.
- A pending counter starts at `nodes.length`; each node's `onComplete` decrements
  it, and when it reaches zero the shared `onComplete` fires once. A per-key
  `running` map lets `cancel()` find and cancel every in-flight node+attr.
- `cancel()` cancels all in-flight nodes, clears the running map, and zeroes the
  pending count so `onComplete` never fires afterwards.
- Empty `nodes`: `onComplete` runs immediately and the returned `cancel` is a
  no-op.
- Duplicate node+attr in one stagger follows the same later-wins rule as
  `to()`: the earlier launch is superseded and its completion is dropped, so the
  pending counter is driven only by the surviving animation.

### Types and docs

`runtime/types/lume.d.ts` gains `sequence` / `stagger` declarations (with a
`Step` interface) under the `lume.anim` namespace, JSDoc'd for relay semantics,
cancel behavior, `eachMs` default, and the completion-count rule.
`website/api.html` was regenerated via `python3 scripts/gen_api_docs.py`, and
`website/playground/prelude.js` was regenerated from the prelude source.
`tests/lib/prelude_runner.js` hashes were updated to match the new prelude.

## 3. Verification (raw host harness output)

`node tests/r315_anim_orchestrate.js`:

```text
PASS sequence 3 steps in order, onComplete once, distinct attrs
PASS sequence cancel stops later steps and suppresses onComplete
PASS sequence stops when a step is cancelled externally
PASS stagger 5 nodes offset by eachMs, single completion
PASS stagger empty array completes immediately without throw
PASS sequence + stagger reuse one shared interval and clear it when idle
PASS sequence advances over native easings via completion dispatch
ALL r315 orchestration checks passed
```

Commit `7c3fd58d` (`feat(anim): lume.anim sequence() and stagger() orchestration`)
also updated `runtime/types/lume.d.ts` (+22), `tests/lib/prelude_runner.js` (+3/-1),
`website/api.html` (+2), and `website/playground/prelude.js` (+2/-1). The change
is JS-prelude only; `git show --stat` confirms no `firmware/components/*.c` or
`firmware/main` edits, so no `idf.py build` / `idf.py size` was required and the
prelude is baked into the C string arrays at build time.

## 4. Not done — on-device acceptance

The relay timing, stagger feel, and cancellation responsiveness are visual/feel
properties that require the real AMOLED panel and touch input. This round proves
only that the orchestration logic is correct (host harness green), that the
types and generated docs are in sync, and that no extra interval is created. It
does **not** claim on-device verification. Panel/touch acceptance is deferred to
board bring-up.

## 5. Context for this report

The r315 engine produced commit `7c3fd58d` and its harness before its
CodeBuddy session hit a 429 quota wall (`16:02:12`, reset 20:03) while writing
this report; the commit was already on `main`. This report was completed by the
control round from the verified commit, harness output and prelude source, not
from engine self-report.
