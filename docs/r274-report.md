# r274 K1: Lume render engine audit and prototype

Baseline `455cb5b` (`origin/main` at worktree creation); branch `r274-render-engine`; no push. This campaign was explicitly requested outside the five campaigns in `phase2-roadmap.md`; that file and milestone definitions remain unchanged. Evidence is local host/esp32sim only, with no board acceptance.

## LVGL surface and migration risk

The reproducible lexical audit finds **165 distinct `lv_*` names / 361 call sites** across firmware C/H outside vendored LVGL and `build`. The background estimate of 140 was not used as a fact. This is a source token count, not a linked-symbol tally (`scripts/r274_lvgl_audit.py`, `artifacts/r274/lvgl_surface.txt`).

| Group | Names | Call sites | Replacement difficulty | Existing Lume basis |
|---|---:|---:|---|---|
| display/flush | 14 | 28 | High | QSPI panel transport, not scheduling |
| timer | 19 | 48 | Medium | FreeRTOS/esp_timer, not animation scheduler |
| indev touch | 9 | 14 | High | CST9220 driver, no standalone raw point path |
| obj tree+events | 60 | 131 | High | JS node IDs and op queue, no native hit tree |
| styles | 47 | 109 | Medium | ATTR/style diff, compositing incomplete |
| flex layout | 5 | 10 | **Very high** | No independent solver |
| label/fonts | 3 | 7 | **Very high** | Existing bitmap assets, no independent text renderer |
| canvas buffers | 8 | 14 | Medium | RGB565 canvas and `lume_raster` |

The small count for flex hides its broad semantic reach: a lexical scan of 83 app entry files finds 35 `display:` users, 29 `flexDirection:`, 33 `justifyContent:`, 27 `alignItems:`, 36 `gap:`, 8 `flexGrow:`, and zero `flexWrap:`. `Row`/`Column` and shell imports mean these are lower bounds (`artifacts/r274/flex_surface.txt`; `firmware/components/lume-engine/prelude/prelude.js:896-911`). Text and flex, not basic rectangles, are the most difficult replacement work. Font findings and migration plan are in `docs/lume-render-design.md`.

## Scoreboard baseline

| Metric | LVGL K1 result | Evidence / limit |
|---|---|---|
| M1 simulator instructions | **counter 219,183,070; dashboard 329,293,118; watchface 481,436,205; launcher_grid 299,105,665** | Fresh worktree default image; core0+core1 over 8 emulated seconds, 2 successful evals, no reload error (`artifacts/r274/emu-worktree-instructions.csv`, raw `emu-worktree/*/serial.log`). Requested “watchface-dial” maps to `examples/watchface`. Default serial logs lack frame count, so **instructions/frame remains unestablished**. |
| M2 firmware size | Worktree default off: Flash Code **2,055,728 B**; DIRAM **247,191 B**; IRAM **16,384/16,384 B (0 free)** | `artifacts/r274/build-default.log` (`idf.py build && idf.py size`, exit 0); `CONFIG_LUME_RENDER_ENGINE` is unset. Donor Flash Code was 1,958,020 B; the 97,708 B delta is not an engine cost: archive diff attributes +97,973 B to donor's older `libquickjs-ng.a` (`artifacts/r274/size-diff-donor.log`). **Option-on delta (master takeover, 2026-12-02): Flash Code 2,061,624 (+5,896 B), DIRAM 237,479 (-9,712 B), IRAM 16,384/16,384 unchanged — the prototype costs ~5.9 KB flash and zero IRAM; build green against the board partition table (53% app partition free). Method note: a bare `-DSDKCONFIG=sdkconfig.lume-render` drops the board defaults (partition table + flash size), so `sdkconfig.lume-render` (archived at `artifacts/r274/sdkconfig.lume-render.txt`) pins `CONFIG_PARTITION_TABLE_CUSTOM` + 16 MB flash on top; see `artifacts/r274/option-on-final.log`.** |
| M3 host perf_r78 | `source_bytes=3000695 bytecode_bytes=3711625 parse_ms=6040.959 read_object_ms=30.858 js_integrate_ms=89.642 native_integrate_ms=0.308` | `artifacts/r274/perf-r78.log`; this measures JS bytecode/math, **not dirty repaint p50/p95**. K2 must add a frame timing probe for that metric. |
| M4 visual parity | Not yet a replacement backend | Repository has 84 `examples/` directories but only 83 `app.js` entry files (`examples/games` is a container); K5 requires all 83 executable entries and registered examples with pixel comparison. |

The preliminary four simulator runs used the three image files copied from `/home/ubuntu/lume/firmware/build` because the worktree build was still compiling QuickJS. The donor tree had no tracked `firmware/` delta against `455cb5b`, and generated `sdkconfig.h` matched bytewise. The +97,973 B QuickJS archive difference suggests its cache object was stale or built under a different compiler state; that is an inference from the map diff, not a verified historical build record. Image SHA-256 and the empty tracked-firmware diff are archived in `artifacts/r274/baseline-image-sha256.txt` and `main-firmware-diff.txt`. The fresh worktree image is the formal baseline for further A/B comparisons.

## K1 prototype

The optional component keeps a caller-owned fixed-capacity draw list and RGB565 surface. Rect, hard-edge rounded rect and existing AA arc share `lume_raster` primitives. Dirty bounds are conservatively unioned and clipped. `CONFIG_LUME_RENDER_ENGINE` defaults `n`; no bridge/display switch exists (`firmware/components/lume-render/`, `firmware/components/lume-ui-bridge/include/lume_raster.h`). Rounded edge AA, old/new damage, opacity, text, layout, touch and direct QSPI flush remain future work.

Host harness output (`artifacts/r274/lume-render-host.log`):

```text
PASS rect/rounded/arc pixel-identical to direct raster, stride intact, dirty union clipped
BENCH 100 rect + 100 arc x100: 76.417 ms, 261.7 ops/ms (host CPU)
PASS fixed-capacity overflow rejected
```

The benchmark has no equivalent-work LVGL comparison. It cannot establish a performance win over LVGL. It compares draw-list dispatch to the direct raster oracle for correctness; total runtime is a host-only throughput observation.

## Next cuts and fixed acceptance gates

| Cut | Deliverable | Acceptance |
|---|---|---|
| K2 text | Neutral glyph table, font metrics, UTF-8, coverage blit, line breaks | Exact glyph/line screenshots for Latin and CJK fixtures; M3 dirty redraw p50/p95 probe established on the same apps/image. Estimate 2-3 implementation weeks plus visual tuning. |
| K3 layout | Intrinsic sizing, row/column, fixed/percent, gap, grow, justify/align, anchor/absolute and scroll extent | Geometry against LVGL for every layout fixture and the 83 app entry files; explicitly exercise wrap even if no example uses it. Estimate 2-3 weeks. |
| K4 touch | Raw CST9220 point path, reverse-paint hit test, capture/bubble, scroll and gesture compatibility | Event traces match LVGL for nested press, overlap, drag/scroll, swipe, release and transition overlay; no on-device claim until board test. Estimate 1-2 weeks. |
| K5 alternate backend | End-to-end switch, QSPI flush, all draw ops | Option-on firmware build; four-app M1/M2/M3 A/B under identical emulator settings; all 83 executable example entries pixel-diff with documented tolerance and zero unexplained regressions; board acceptance separately. Estimate 2-4 weeks. **r286 first cut done (X):** wire queue -> node model -> K3 layout -> K1 draw list (K2 text, K1 image blit) -> existing CO5300 QSPI flush, plus K4 hit-driven touch, all under `CONFIG_LUME_RENDER_ENGINE=y`; OFF byte-identical to K4; four-app emu A/B captured (77.96–99.41% exact pixels). **Remaining (Y):** remaining wire ops (paths/sprites/image-source/raycast/animations/transition handshake), dirty-band flush, scroll parity, all 83-app pixel corpus, M1/M2/M3 instruction/perf A/B, and board acceptance. See `docs/r286-report.md`. |
| K6 remove LVGL | Drop vendor dependency after K5 acceptance | Default switch only after K5; measure Flash Code, DIRAM and IRAM from `idf.py size`; enforce IRAM 16,384/16,384; full tests, visual corpus and board smoke pass. Estimate 1 week. |

Estimates are planning judgments, not measured delivery times. The prototype and simulator do not establish the campaign's “全面超越” goal; later A/B measurements decide it.

## Verification and limitations

Raw logs live under `artifacts/r274/`. The initial JS sweep was interrupted after historical source-baseline gates rejected intended new firmware files; `tests/adc_meter.js:193-194` compares firmware against commit `3514c76` through a finite allow-list. A closed r274 path allowance was added to those historical guards (`tests/lib/r274_allowed.js`), and representative `adc_meter` and `board_abi` harnesses pass. The first standalone OTA C run lacked matching host mbedTLS headers; after installing `libmbedtls-dev`, its rerun passed 63/63 (`artifacts/r274/tests-c-ota.log`). Build, simulator, C and JS outcomes are recorded below; the option-on build and the remaining verification were closed by master takeover after the engine hit its credit limit mid-round.

`npm test --prefix tools/lume` passed **90/90** (`artifacts/r274/npm-test-lume.log`). The direct C runs completed so far are: core AA/bridge/blit 0 failure; 9 standalone cases 0 failure; 9 more cases 0 failure after the two corrected reruns; LVGL snapshot 0 assertion failures when compiled without `-Werror` because vendored `lv_conf_internal.h` redefines `LV_LOG_LEVEL` (`artifacts/r274/tests-c-*.log`). The C sweep is complete at close: all 34 `tests/*.c` covered across the archived runs (`tests-c-*.log`), cumulative 245 PASS lines, 0 failures; the one first-pass guard miss (controls_demo historical-base predicate, `tests-js-guards.log`) was a stale base-commit comparison and its corrected rerun passes (`tests-js-guards-final.log`: count=20 fails=0). Full JS regression rerun at close: `for t in tests/*.js` → 0 FAIL. The complete 34-file mapping per file is implied by the run logs; a per-file index was not archived.

## Close-out (master takeover, 2026-12-02 evening)

The engine reached `ERROR: Your workspace is out of credits` mid-round (run.log tail, `codex_exit=1` — the credit exhaustion hit the Codex review dispatch too). Remaining verification was completed by the master controller without model assistance:

- Option-on firmware build (`CONFIG_LUME_RENDER_ENGINE=y` via `sdkconfig.lume-render`, `-DSDKCONFIG=` — the working approach; in-place `sdkconfig` edits were attempted first and reverted): `idf.py build && idf.py size` exit 0, Flash Code 2,061,624 B (Δ +5,896 B vs default-off 2,055,728 B), DIRAM 237,479 B, IRAM 16,384/16,384. Evidence: `optionon.log` / `optionon2.log` / `optionon3.log` under `/tmp` (copied to `artifacts/r274/`), `size-full.log`.
- Full JS regression rerun: 0 FAIL.
- Committed at close by the master: the three harness allowlist extensions (`sd_files.js`, `sd_gallery.js`, `sntp_consumers.js` — the new `firmware/components/lume-render/*` and `lume_raster.h` paths the historical guards demanded), the completed report, and the option-on evidence; `firmware/sdkconfig.lume-render` ships as the opt-in build profile. The in-place `firmware/sdkconfig` edit was **not** committed — it was a local build artifact of the takeover attempt and is restored to HEAD before commit.
