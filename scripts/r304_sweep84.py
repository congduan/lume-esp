#!/usr/bin/env python3
"""84-app OFF/ON esp32sim A/B pixel audit runner (r304, aligned with r287 CSV)."""
import argparse
import concurrent.futures
import csv
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image


ANCHORS = {"counter", "dashboard", "watchface", "launcher_grid"}
WIRE_OP_APPS = {
    "raycast", "luna", "abc123", "lcd_dual",
    "scroller", "minesweeper", "sokoban",
}
CSV_FIELDS = [
    "app", "off_rc", "on_rc", "off_err", "on_err",
    "off_c0", "off_c1", "on_c0", "on_c1",
    "exact_px", "exact_pct", "mae", "max_delta",
    "unique_off", "unique_on", "features", "wall_s",
]


def find_rom(explicit_rom: str | None) -> Path:
    if explicit_rom:
        p = Path(explicit_rom)
        if p.is_file():
            return p
        raise FileNotFoundError(f"EMU_ROM not found: {p}")
    base = Path.home() / ".espressif/tools/esp-rom-elfs"
    for p in base.rglob("esp32s3_rev0_rom.elf"):
        return p
    raise FileNotFoundError("esp32s3_rev0_rom.elf not found under ~/.espressif")


def load_baseline(path: Path) -> dict[str, dict[str, str]]:
    if not path.is_file():
        return {}
    with path.open(newline="") as f:
        return {row["app"]: row for row in csv.DictReader(f)}


def detect_features(app_dir: Path) -> str:
    js_path = app_dir / "app.js"
    if not js_path.is_file():
        return ""
    text = js_path.read_text(errors="replace")
    tags = []
    checks = [
        ("Image", r"\bImage\b"),
        ("svg", r"\.svg|svg|Svg"),
        ("retainPath", r"retainPath|retainSegments"),
        ("retainImage", r"retainImage|retainSprite"),
        ("raycast", r"raycast"),
        ("border", r"borderWidth|borderColor"),
        ("opacity", r"\bopacity\b"),
        ("Arc", r"\bArc\b"),
        ("scroll", r"\bScroll\b|\bList\b|scroll"),
        ("Canvas", r"\bCanvas\b"),
        ("timer", r"setInterval|setTimeout"),
    ]
    for name, pat in checks:
        if re.search(pat, text):
            tags.append(name)
    if any(ord(ch) > 127 for ch in text):
        tags.append("cjk")
    return ";".join(tags)


def prepare_frame_and_actions(root: Path, app_dir: Path, work_dir: Path) -> Path:
    frame_path = work_dir / "app.frame"
    subprocess.run(
        ["node", str(root / "tools/emu/prepare.mjs"), str(app_dir), str(frame_path)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    data = frame_path.read_bytes()
    actions_path = work_dir / "actions.txt"
    t_ms = 2500
    lines = []
    chunk_size = 4096
    for idx, off in enumerate(range(0, len(data), chunk_size)):
        part_path = work_dir / f"app.frame.part-{idx:04d}"
        part_path.write_bytes(data[off : off + chunk_size])
        lines.append(f"{t_ms // 1000}.{t_ms % 1000:03d} serial-file {part_path}\n")
        t_ms += 10
    actions_path.write_text("".join(lines))
    return actions_path


def run_sim(
    sim_bin: Path,
    rom_path: Path,
    fw_dir: Path,
    actions_path: Path,
    out_dir: Path,
    seconds: int,
    board: str,
) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    tft_path = out_dir / "tft.png"
    log_path = out_dir / "serial.log"
    cmd = [
        str(sim_bin),
        "--chip", "s3",
        "--board", board,
        "--boot", "rom",
        "--rom", str(rom_path),
        "--bootloader", str(fw_dir / "bootloader.bin"),
        "--ptable", str(fw_dir / "partition-table.bin"),
        "--app", str(fw_dir / "lume.bin"),
        "--flash-mb", "16",
        "--psram-mb", "8",
        "--script", str(actions_path),
        "--max-seconds", str(seconds),
        "--tft-png", str(tft_path),
        "--console", "all",
        "--no-dump",
    ]
    with log_path.open("wb") as log_f:
        proc = subprocess.run(cmd, stdout=log_f, stderr=subprocess.STDOUT)

    log_text = log_path.read_text(errors="replace")
    reload_n = 1 if re.search(r"engine recv RELOAD", log_text) else 0
    demo_n = 1 if re.search(r"runtime up; eval app '<embedded-demo>'", log_text) else 0
    ok_n = len(re.findall(r"lume-engine: app eval ok", log_text))
    eval_err = bool(re.search(r"eval failed|RELOAD ERR", log_text))
    m_insns = re.search(
        r"\[emu\] stop:.*core0 (\d+) \+ core1 (\d+) insns", log_text
    )
    c0 = int(m_insns.group(1)) if m_insns else 0
    c1 = int(m_insns.group(2)) if m_insns else 0

    rc = 0
    err = ""
    if proc.returncode != 0:
        rc = proc.returncode
        err = f"sim_rc={proc.returncode}"
    elif not tft_path.is_file() or tft_path.stat().st_size == 0:
        rc = 1
        err = "missing_tft"
    elif eval_err:
        rc = 1
        err = f"eval_err(reload={reload_n},demo={demo_n},ok={ok_n})"
    elif reload_n < 1 or demo_n < 1 or ok_n < 2:
        rc = 1
        err = f"incomplete(reload={reload_n},demo={demo_n},ok={ok_n})"

    return {
        "rc": rc,
        "err": err,
        "c0": c0,
        "c1": c1,
        "tft": tft_path,
        "log": log_path,
    }


def compare_images(off_png: Path, on_png: Path) -> dict:
    with Image.open(off_png) as ia, Image.open(on_png) as ib:
        a = np.asarray(ia.convert("RGB"), dtype=np.uint8)
        b = np.asarray(ib.convert("RGB"), dtype=np.uint8)
    if a.shape != b.shape:
        raise ValueError(f"shape mismatch: {a.shape} vs {b.shape}")
    diff = np.abs(a.astype(np.int16) - b.astype(np.int16))
    total_px = a.shape[0] * a.shape[1]
    exact_px = int(np.sum(np.all(diff == 0, axis=2)))
    exact_pct = 100.0 * exact_px / total_px
    mae = float(np.mean(diff))
    max_delta = int(np.max(diff))
    pa = (a[:, :, 0].astype(np.uint32) << 16) | (a[:, :, 1].astype(np.uint32) << 8) | a[:, :, 2].astype(np.uint32)
    pb = (b[:, :, 0].astype(np.uint32) << 16) | (b[:, :, 1].astype(np.uint32) << 8) | b[:, :, 2].astype(np.uint32)
    unique_off = int(np.unique(pa).size)
    unique_on = int(np.unique(pb).size)
    return {
        "exact_px": exact_px,
        "exact_pct": exact_pct,
        "mae": mae,
        "max_delta": max_delta,
        "unique_off": unique_off,
        "unique_on": unique_on,
    }


def save_compressed_png(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        im.convert("RGB").save(dst, format="PNG", optimize=True, compress_level=9)


def main() -> int:
    parser = argparse.ArgumentParser(description="84-app OFF/ON A/B sweep runner")
    parser.add_argument("--inventory", default="artifacts/r287/app-inventory-84.txt")
    parser.add_argument("--baseline-csv", default="artifacts/r287/pixel-ab-84.csv")
    parser.add_argument("--off-fw", required=True)
    parser.add_argument("--on-fw", required=True)
    parser.add_argument("--out-csv", default="artifacts/r304/pixel-ab-84.csv")
    parser.add_argument("--out-log", default="artifacts/r304/sweep84.log")
    parser.add_argument("--work-dir", default="/tmp/lume-r304-sweep")
    parser.add_argument("--keep-png-dir", default="/tmp/lume-r304-kept")
    parser.add_argument("--seconds", type=int, default=8)
    parser.add_argument("--board", default="lume-amoled216")
    parser.add_argument("--apps", default="", help="Optional comma-separated app names")
    parser.add_argument("--parallel-ab", action="store_true", default=True)
    parser.add_argument("--no-parallel-ab", dest="parallel_ab", action="store_false")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[1]
    sim_bin = Path(os.environ.get("EMU_BIN", str(root / "tools/emu/.cache/bin/esp32sim")))
    if not sim_bin.is_file():
        print(f"esp32sim not found: {sim_bin}", file=sys.stderr)
        return 1
    rom_path = find_rom(os.environ.get("EMU_ROM"))
    off_fw = Path(args.off_fw)
    on_fw = Path(args.on_fw)
    for label, fw in (("OFF", off_fw), ("ON", on_fw)):
        for fn in ("bootloader.bin", "partition-table.bin", "lume.bin"):
            if not (fw / fn).is_file():
                print(f"{label} firmware file missing: {fw / fn}", file=sys.stderr)
                return 1

    inv_path = root / args.inventory
    inv_lines = [ln.strip() for ln in inv_path.read_text().splitlines() if ln.strip()]
    apps = [Path(ln).parent.name for ln in inv_lines]
    if args.apps:
        wanted = {x.strip() for x in args.apps.split(",") if x.strip()}
        apps = [a for a in apps if a in wanted]

    baseline = load_baseline(root / args.baseline_csv)
    out_csv = root / args.out_csv
    out_log = root / args.out_log
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    out_log.parent.mkdir(parents=True, exist_ok=True)
    work_root = Path(args.work_dir)
    work_root.mkdir(parents=True, exist_ok=True)
    keep_root = Path(args.keep_png_dir)
    keep_root.mkdir(parents=True, exist_ok=True)

    t0_all = time.monotonic()
    with out_csv.open("w", newline="") as csv_f, out_log.open("w") as log_f:
        writer = csv.DictWriter(csv_f, fieldnames=CSV_FIELDS)
        writer.writeheader()
        csv_f.flush()

        header_msg = f"Found {len(apps)} executable apps (inventory={args.inventory})"
        print(header_msg, flush=True)
        log_f.write(header_msg + "\n")
        log_f.flush()

        for idx, app in enumerate(apps, 1):
            t0 = time.monotonic()
            app_dir = root / "examples" / app
            app_work = work_root / app
            if app_work.exists():
                shutil.rmtree(app_work)
            app_work.mkdir(parents=True, exist_ok=True)

            actions_path = prepare_frame_and_actions(root, app_dir, app_work)
            off_dir = app_work / "off"
            on_dir = app_work / "on"

            if args.parallel_ab:
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    fut_off = pool.submit(
                        run_sim, sim_bin, rom_path, off_fw, actions_path,
                        off_dir, args.seconds, args.board,
                    )
                    fut_on = pool.submit(
                        run_sim, sim_bin, rom_path, on_fw, actions_path,
                        on_dir, args.seconds, args.board,
                    )
                    res_off = fut_off.result()
                    res_on = fut_on.result()
            else:
                res_off = run_sim(
                    sim_bin, rom_path, off_fw, actions_path,
                    off_dir, args.seconds, args.board,
                )
                res_on = run_sim(
                    sim_bin, rom_path, on_fw, actions_path,
                    on_dir, args.seconds, args.board,
                )

            wall_s = time.monotonic() - t0
            if res_off["tft"].is_file() and res_on["tft"].is_file():
                pix = compare_images(res_off["tft"], res_on["tft"])
            else:
                pix = {
                    "exact_px": 0, "exact_pct": 0.0, "mae": 255.0,
                    "max_delta": 255, "unique_off": 0, "unique_on": 0,
                }

            base_row = baseline.get(app)
            features = base_row["features"] if base_row else detect_features(app_dir)
            base_exact = float(base_row["exact_pct"]) if base_row else None

            row = {
                "app": app,
                "off_rc": res_off["rc"],
                "on_rc": res_on["rc"],
                "off_err": res_off["err"],
                "on_err": res_on["err"],
                "off_c0": res_off["c0"],
                "off_c1": res_off["c1"],
                "on_c0": res_on["c0"],
                "on_c1": res_on["c1"],
                "exact_px": pix["exact_px"],
                "exact_pct": f"{pix['exact_pct']:.2f}",
                "mae": f"{pix['mae']:.2f}",
                "max_delta": pix["max_delta"],
                "unique_off": pix["unique_off"],
                "unique_on": pix["unique_on"],
                "features": features,
                "wall_s": f"{wall_s:.1f}",
            }
            writer.writerow(row)
            csv_f.flush()

            should_keep_png = (
                app in ANCHORS
                or app in WIRE_OP_APPS
                or pix["exact_pct"] < 90.0
                or res_off["rc"] != 0
                or res_on["rc"] != 0
                or (base_exact is not None and pix["exact_pct"] < base_exact - 1.0)
            )
            if should_keep_png:
                kdir = keep_root / app
                kdir.mkdir(parents=True, exist_ok=True)
                if res_off["tft"].is_file():
                    save_compressed_png(res_off["tft"], kdir / "off-tft.png")
                if res_on["tft"].is_file():
                    save_compressed_png(res_on["tft"], kdir / "on-tft.png")
                shutil.copy2(res_off["log"], kdir / "off-serial.log")
                shutil.copy2(res_on["log"], kdir / "on-serial.log")

            # Clean per-app working files immediately to keep disk usage tiny.
            shutil.rmtree(app_work, ignore_errors=True)

            elapsed = time.monotonic() - t0_all
            err_s = res_on["err"] or res_off["err"]
            delta_s = ""
            if base_exact is not None:
                delta_s = f" d={pix['exact_pct'] - base_exact:+6.2f}pp"
            line = (
                f"[{idx:2d}/{len(apps)}] {app:<18s} "
                f"exact={pix['exact_pct']:6.2f}% mae={pix['mae']:5.2f} "
                f"off={res_off['rc']} on={res_on['rc']} err={err_s}{delta_s} "
                f"({elapsed:.0f}s)"
            )
            print(line, flush=True)
            log_f.write(line + "\n")
            log_f.flush()

        total_s = time.monotonic() - t0_all
        done_line = f"DONE {len(apps)} apps in {total_s:.1f}s -> {out_csv}"
        print(done_line, flush=True)
        log_f.write(done_line + "\n")
        log_f.flush()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
