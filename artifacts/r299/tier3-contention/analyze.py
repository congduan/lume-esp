#!/usr/bin/env python3
"""r301 Task A: parse Tier-3 emu logs (contention + matched no-contention), compute frame-latency ratios."""
import csv, math, re, statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parent
APPS = ["counter", "dashboard", "invaders", "launcher_grid", "speedometer", "watchface"]
MODES = {"contention": "emu", "no-contention": "emu-noc"}
CONFIGS = ["baseline", "current"]
FRAME_RE = re.compile(r"M3 frame_us=(\d+) flush_us=(\d+) raster_us=(\d+) overlap_us=(\d+) dma_n=(\d+) px=(\d+)")
FPS_RE = re.compile(r"lume-perf: fps=(\d+)")


def pct(vals, q):
    if not vals:
        return 0
    s = sorted(vals)
    k = (len(s) - 1) * q
    f, c = math.floor(k), math.ceil(k)
    return s[f] if f == c else int(s[f] + (s[c] - s[f]) * (k - f))


def parse(mode, config, app):
    log = ROOT / MODES[mode] / config / app / "serial.log"
    text = log.read_text(errors="replace")
    frames = [(int(m.group(1)), int(m.group(6))) for m in FRAME_RE.finditer(text)]
    fps = [int(m.group(1)) for m in FPS_RE.finditer(text)]
    all_us = [f[0] for f in frames]
    steady_us = [f[0] for f in frames if f[1] < 230400]  # exclude full-first-frame / transition
    return {
        "n": len(frames), "p50": pct(all_us, 0.5), "p95": pct(all_us, 0.95),
        "steady_n": len(steady_us), "steady_p50": pct(steady_us, 0.5),
        "steady_p95": pct(steady_us, 0.95),
        "fps": int(statistics.median(fps)) if fps else 0,
        "log": str(log.relative_to(ROOT.parent.parent)),
    }


data = {(m, c, a): parse(m, c, a) for m in MODES for c in CONFIGS for a in APPS}
rows, cmp = [], []
for app in APPS:
    ratios = {}
    for mode in MODES:
        b, cur = data[(mode, "baseline", app)], data[(mode, "current", app)]
        ratios[mode] = round(b["steady_p50"] / cur["steady_p50"], 3) if cur["steady_p50"] else 0
        for config in CONFIGS:
            d = data[(mode, config, app)]
            rows.append({
                "app": app, "mode": mode, "config": config,
                "n_frames": d["n"], "frame_p50_us": d["p50"], "frame_p95_us": d["p95"],
                "steady_n": d["steady_n"], "steady_frame_p50_us": d["steady_p50"],
                "steady_frame_p95_us": d["steady_p95"], "fps_median": d["fps"],
                "speedup_p50_vs_baseline": round(b["p50"] / d["p50"], 3) if d["p50"] else 0,
                "steady_speedup_vs_baseline": ratios[mode] if config == "current" else 1.0,
                "serial_log": d["log"],
            })
    cmp.append({
        "app": app,
        "noc_baseline_steady_p50_us": data[("no-contention", "baseline", app)]["steady_p50"],
        "noc_current_steady_p50_us": data[("no-contention", "current", app)]["steady_p50"],
        "no_contention_speedup": ratios["no-contention"],
        "contention_baseline_steady_p50_us": data[("contention", "baseline", app)]["steady_p50"],
        "contention_current_steady_p50_us": data[("contention", "current", app)]["steady_p50"],
        "contention_speedup": ratios["contention"],
        "delta_speedup_contention_minus_noc": round(ratios["contention"] - ratios["no-contention"], 3),
    })

with (ROOT / "tier3-contention.csv").open("w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
with (ROOT / "tier3-mode-compare.csv").open("w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=list(cmp[0].keys())); w.writeheader(); w.writerows(cmp)

print("=== steady-state SRAM ring speedup (baseline_p50 / current_p50, >1 = ring faster) ===")
for r in cmp:
    print(f"{r['app']:14s} no-contention={r['no_contention_speedup']:.3f}x  "
          f"contention={r['contention_speedup']:.3f}x  delta={r['delta_speedup_contention_minus_noc']:+.3f}")
print("wrote tier3-contention.csv (%d rows) and tier3-mode-compare.csv (%d rows)" % (len(rows), len(cmp)))
