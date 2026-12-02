#!/usr/bin/env python3
"""Inventory LVGL call expressions outside the vendored LVGL tree."""
from collections import defaultdict
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
GROUPS = (
    "display/flush", "timer", "indev touch", "obj tree+events",
    "styles", "flex layout", "label/fonts", "canvas buffers",
)
ASSESS = {
    "display/flush": ("high", "partial: lume_display.c owns esp_lcd QSPI panel, LVGL owns buffer/flush scheduling"),
    "timer": ("medium", "partial: esp_timer/FreeRTOS exist; LVGL animation scheduler must migrate"),
    "indev touch": ("high", "partial: CST9220 driver exists; no raw point-read HAL yet"),
    "obj tree+events": ("high", "partial: JS node IDs/op queue and gesture layer exist; hit tree absent"),
    "styles": ("medium", "partial: prelude diff and ATTR wire exist; native compositing incomplete"),
    "flex layout": ("very high", "no: LVGL solves flex, sizing and alignment today"),
    "label/fonts": ("very high", "partial: vendored glyph bitmaps exist; no independent shaping/line-break/blitter"),
    "canvas buffers": ("medium", "partial: lume_raster and RGB565 canvas exist; image cache/blit migration remains"),
}


def group(name):
    if name.startswith(("lv_display_", "lv_draw_buf_", "lv_area_", "lv_screen_")):
        return "display/flush"
    if name.startswith(("lv_timer_", "lv_tick_", "lv_anim_")):
        return "timer"
    if name.startswith(("lv_indev_", "lv_point_")):
        return "indev touch"
    if "flex" in name or name in ("lv_pct", "lv_obj_update_layout"):
        return "flex layout"
    if name.startswith(("lv_label_", "lv_font_", "lv_text_")):
        return "label/fonts"
    if name.startswith(("lv_canvas_", "lv_image_", "lv_draw_image_")):
        return "canvas buffers"
    if name.startswith(("lv_color_", "lv_palette_", "lv_style_")) or "_style_" in name:
        return "styles"
    return "obj tree+events"


def strip_comments_strings(s):
    pat = re.compile(r'//[^\n]*|/\*.*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', re.S)
    return pat.sub(lambda m: ''.join('\n' if c == '\n' else ' ' for c in m.group()), s)


calls = defaultdict(list)
for path in sorted((ROOT / "firmware").rglob("*")):
    if path.suffix not in (".c", ".h") or "lvgl" in path.parts or "build" in path.parts:
        continue
    src = strip_comments_strings(path.read_text(errors="replace"))
    for m in re.finditer(r"\b(lv_[A-Za-z0-9_]+)\s*\(", src):
        calls[m.group(1)].append(f"{path.relative_to(ROOT)}:{src.count(chr(10), 0, m.start()) + 1}")

out = ["LVGL surface audit: firmware C/H excluding components/lvgl and build", "Method: comment/string-stripped lv_* call-expression tokens; declarations in project headers may be included.", f"TOTAL distinct={len(calls)} call_sites={sum(map(len, calls.values()))}"]
for g in GROUPS:
    names = sorted(n for n in calls if group(n) == g)
    difficulty, equivalent = ASSESS[g]
    out += ["", f"[{g}] distinct={len(names)} call_sites={sum(len(calls[n]) for n in names)} difficulty={difficulty}; Lume equivalent={equivalent}"]
    for n in names:
        out.append(f"{n} x{len(calls[n])} " + ", ".join(calls[n]))
dest = ROOT / "artifacts/r274/lvgl_surface.txt"
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text("\n".join(out) + "\n")
print(out[2]); print(dest)
