#!/usr/bin/env bash
# r301 Task A: one Tier-3 contention emu run.
# usage: run_one.sh LABEL CONFIG APP   (CONFIG=current|baseline)
set -uo pipefail
root=/home/ubuntu/lume
label=${1:?label}; config=${2:?config}; app=${3:?app}
appdir=$root/examples/$app
sub=${EMU_SUBDIR:-emu}
out=$root/artifacts/r299/tier3-contention/$sub/$config/$app
mkdir -p "$out"
if [[ $config == baseline ]]; then
  bdir=$root/firmware/build-r301-baseline
else
  bdir=$root/firmware/build
fi
node "$root/tools/emu/prepare.mjs" "$appdir" "$out/app.frame" > "$out/prepare.log" 2>&1
rm -f "$out"/app.frame.part-*
split -b 4096 "$out/app.frame" "$out/app.frame.part-"
t_ms=2500
: > "$out/actions.txt"
for part in "$out"/app.frame.part-*; do
  printf '%d.%03d serial-file %s\n' "$((t_ms / 1000))" "$((t_ms % 1000))" "$part" >> "$out/actions.txt"
  t_ms=$((t_ms + 10))
done
rom=/home/ubuntu/.espressif/tools/esp-rom-elfs/20241011/esp32s3_rev0_rom.elf
flags=(--spi2-timing --approximate-memory 12 --approximate-cache)
[[ ${EMU_CONTENTION:-1} == 1 ]] && flags+=(--memory-contention)
"$root/tools/emu/.cache/bin/esp32sim" --chip s3 --board lume-amoled216 --boot rom --rom "$rom" \
  --bootloader "$bdir/bootloader/bootloader.bin" \
  --ptable "$bdir/partition_table/partition-table.bin" \
  --app "$bdir/lume.bin" --flash-mb 16 --psram-mb 8 \
  --script "$out/actions.txt" --max-seconds 8 \
  --tft-png "$out/tft.png" --console all --no-dump \
  "${flags[@]}" \
  > "$out/serial.log" 2>&1
rc=$?
echo "EMU_RC=$rc label=$label config=$config app=$app frame_us_n=$(grep -c 'M3 frame_us' "$out/serial.log" || true)"
grep -E 'SRAM raster stripe ring|app eval ok; entering event loop|\[emu\] stop' "$out/serial.log" | head -5 || true
exit $rc
