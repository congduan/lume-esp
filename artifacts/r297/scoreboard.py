#!/usr/bin/env python3
"""r297 pixel audit: 5 target apps, new OFF vs new ON, against r287 baseline.

Raw inputs: artifacts/r297/emu-{off,on}/<app>/tft.png and
artifacts/r287/pixel-ab-84.csv (the r287 OFF-vs-ON exact% baseline).
"""
import csv
from pathlib import Path
from PIL import Image, ImageChops

root = Path(__file__).resolve().parents[2]
apps = ['luna', 'abc123', 'scroller', 'minesweeper', 'sokoban']
baseline = {}
with (root / 'artifacts/r287/pixel-ab-84.csv').open() as f:
    for row in csv.DictReader(f):
        baseline[row['app']] = float(row['exact_pct'])


def score(off, on):
    with Image.open(off) as a_im, Image.open(on) as b_im:
        a, b = a_im.convert('RGB'), b_im.convert('RGB')
        if a.size != b.size:
            raise ValueError(f'size mismatch {off} {on}: {a.size} {b.size}')
        diff = ImageChops.difference(a, b)
        chans = diff.split()
        changed = sum(any(px) for px in zip(*(list(ch.getdata()) for ch in chans)))
        exact = 100.0 * (1.0 - changed / (a.width * a.height))
        mae = sum(v * c for ch in chans for v, c in enumerate(ch.histogram())) / (
            a.width * a.height * 3)
    return exact, mae


rows = []
for app in apps:
    off = root / f'artifacts/r297/emu-off/{app}/tft.png'
    on = root / f'artifacts/r297/emu-on/{app}/tft.png'
    exact, mae = score(off, on)
    old = baseline[app]
    rows.append(dict(app=app, r287_exact_pct=f'{old:.2f}',
                     r297_exact_pct=f'{exact:.4f}',
                     delta_pp=f'{exact - old:+.4f}', mae=f'{mae:.4f}'))

with (root / 'artifacts/r297/target-exact.csv').open('w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
for r in rows:
    print(f"{r['app']:12} r287={r['r287_exact_pct']:>7}% "
          f"r297={r['r297_exact_pct']:>9}% delta={r['delta_pp']:>9}pp mae={r['mae']}")
print('TARGET_IMPROVED=', sum(float(r['delta_pp']) > 0 for r in rows), '/', len(rows))
