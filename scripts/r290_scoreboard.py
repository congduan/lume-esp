#!/usr/bin/env python3
"""Compare r290 ON emulator captures with the archived r289 OFF/ON gate."""
import csv
import re
from pathlib import Path
from PIL import Image, ImageChops

root = Path(__file__).resolve().parents[1]
old = root / "artifacts/r289"
new = root / "artifacts/r290"
rows = list(csv.DictReader((old / "m1-scoreboard.csv").open()))

def insns(path):
    text = path.read_text()
    match = re.search(r"\[emu\] stop:.*core0 (\d+) \+ core1 (\d+) insns", text)
    if not match:
        raise ValueError(f"missing emulator instruction counts: {path}")
    return tuple(map(int, match.groups()))

def pixels(off_path, on_path):
    with Image.open(off_path) as src, Image.open(on_path) as dst:
        a, b = src.convert("RGB"), dst.convert("RGB")
        if a.size != b.size:
            raise ValueError(f"image dimensions differ: {off_path}, {on_path}")
        difference = ImageChops.difference(a, b)
        channels = difference.split()
        changed = 0
        for px in zip(*(list(ch.getdata()) for ch in channels)):
            changed += any(px)
        mae = sum(value * count for ch in channels
                  for value, count in enumerate(ch.histogram())) / (a.width * a.height * 3)
        return 100 * (1 - changed / (a.width * a.height)), mae

out = []
for r in rows:
    app = r["app"]
    path = new / "emu-on" / app
    c0, c1 = insns(path / "serial.log")
    exact, mae = pixels(old / "emu-off" / app / "tft.png", path / "tft.png")
    with Image.open(old / "emu-on" / app / "tft.png") as prior, \
         Image.open(path / "tft.png") as current:
        on_identical = ImageChops.difference(prior.convert("RGB"),
                                             current.convert("RGB")).getbbox() is None
    off_c0, off_total = int(r["off_c0"]), int(r["off_total"])
    out.append({
        "app": app, "off_c0": off_c0, "off_total": off_total,
        "r289_on_c0": r["on_c0"], "r290_on_c0": c0, "r290_on_c1": c1,
        "r290_on_total": c0 + c1,
        "c0_speedup": f"{off_c0 / c0:.3f}",
        "total_speedup": f"{off_total / (c0 + c1):.3f}",
        "r289_exact_pct": r["exact_pct"], "r290_exact_pct": f"{exact:.4f}",
        "exact_delta_pp": f"{exact - float(r['exact_pct']):+.4f}",
        "mae": f"{mae:.4f}",
        "r289_on_pixel_identical": int(on_identical),
    })

with (new / "m1-scoreboard.csv").open("w", newline="") as stream:
    writer = csv.DictWriter(stream, fieldnames=list(out[0]))
    writer.writeheader()
    writer.writerows(out)
for r in out:
    print(f"{r['app']:16} C0={r['r290_on_c0']:>10} "
          f"C0x={r['c0_speedup']} Totalx={r['total_speedup']} "
          f"exact={r['r290_exact_pct']} delta={r['exact_delta_pp']}pp "
          f"r289_identical={r['r289_on_pixel_identical']}")
print(f"M1_APP_COUNT={len(out)} C0_NONREGRESS="
      f"{sum(int(r['r290_on_c0']) <= int(r['r289_on_c0']) for r in out)} "
      f"PIXEL_NONREGRESS="
      f"{sum(float(r['exact_delta_pp']) >= -0.005 for r in out)}")
