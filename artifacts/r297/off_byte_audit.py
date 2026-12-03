#!/usr/bin/env python3
"""r297 OFF bin byte audit against artifacts/r290/off-baseline.bin (the same
baseline used by the r291-r296 audits)."""
from pathlib import Path

root = Path(__file__).resolve().parents[2]
cur = (root / 'firmware/build/lume.bin').read_bytes()
base = (root / 'artifacts/r290/off-baseline.bin').read_bytes()
diffs = [i for i, (a, b) in enumerate(zip(cur, base)) if a != b]
# ESP-IDF app image: app description block near the start and the SHA256/image
# footer near the end carry build version/timestamp fields and are excluded by
# the r291+ audit convention; the five remaining offsets are the known ones.
appdesc_end = 0x1000
footer_start = len(cur) - 0x1000
outside = [i for i in diffs if not (i < appdesc_end or i >= footer_start)]
print(f'bin_len={len(cur)}')
print(f'baseline_len={len(base)}')
print(f'total_diff_bytes={len(diffs)}')
print(f'outside_appdesc_and_footer={len(outside)}')
print(f'first_outside={outside[:5]}')
print(f'all_diff_offsets={diffs[:120]}')
expected = [982569, 982684, 982728, 982841, 982889]
print(f'EXPECTED_OFFSETS_MATCH={outside == expected}')
