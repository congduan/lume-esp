#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cc -std=c11 -Wall -Wextra -Werror -I firmware/components/lume-hotreload/include \
  tests/ota_fw.c firmware/components/lume-hotreload/lume_ota_fw.c \
  firmware/components/lume-hotreload/lume_frame.c -lcrypto -o "$tmp/ota_fw"
"$tmp/ota_fw"
printf 'EXIT ota_fw rc=0\n'
rdir=firmware/components/lume-render/lume-render-ext
bdir=firmware/components/lume-ui-bridge
common=(-std=c11 -O2 -Wall -Wextra -Werror -I "$rdir/include" -I "$rdir/include/lume" -I "$bdir/include")
render_src=("$rdir/src/lume_render.c" "$rdir/src/lume_render_text.c" "$rdir/src/lume_render_font.c" "$rdir/src/lume_render_fonts.c")
for name in lume_render lume_damage_band lume_pipeline_slice lume_render_transition lume_render_text lume_render_layout lume_render_hit; do
  src=("${render_src[@]}")
  if [[ $name == lume_render_layout || $name == lume_render_hit ]]; then
    src+=("$rdir/src/lume_render_layout.c")
  fi
  if [[ $name == lume_render_hit ]]; then src+=("$rdir/src/lume_render_hit.c"); fi
  cc "${common[@]}" "tests/$name.c" "${src[@]}" -lm -o "$tmp/$name"
  "$tmp/$name"
  printf 'EXIT %s rc=0\n' "$name"
done
cc -std=c11 -Wall -Wextra -Werror -I firmware/components/lume-board/include \
  tests/lume_touch_raw.c firmware/components/lume-board/lume_touch_raw.c \
  -o "$tmp/lume_touch_raw"
"$tmp/lume_touch_raw"
printf 'EXIT lume_touch_raw rc=0\n'
cc -std=c11 -Wall -Wextra -Werror -I firmware/components/lume-board \
  tests/lume_te_sync.c -o "$tmp/lume_te_sync"
"$tmp/lume_te_sync"
printf 'EXIT lume_te_sync rc=0\n'
cc -std=c11 -Wall -Wextra -Werror -I "$bdir/include" \
  -I firmware/components/lume-engine/include \
  -I firmware/components/lume-hotreload/include \
  -c tests/bridge_protocol.c -o "$tmp/bridge_protocol.o"
printf 'EXIT bridge_protocol rc=0\n'
# r297/r303: ON output-layer ownership harnesses. Both #include the ON-only
# lume_render_output.c and link the real raycast core, so they need the host
# stubs plus the render/render raycast include roots.
host_flags=(-std=c11 -O1 -Wall -Wextra -Werror -I tests/host/r297
  -I "$bdir" -I "$bdir/include" -I firmware/components/lume-raycast/include
  -I "$rdir/include" -I "$rdir/include/lume"
  -I firmware/components/lume-perf/include)
host_src=("$rdir/src/lume_render.c" "$rdir/src/lume_render_text.c"
  "$rdir/src/lume_render_font.c" "$rdir/src/lume_render_fonts.c"
  "$rdir/src/lume_render_layout.c" "$rdir/src/lume_render_hit.c"
  firmware/components/lume-raycast/lume_raycast.c)
for name in r297_payload r303_wire_ops r306_parent_clip; do
  cc "${host_flags[@]}" "tests/$name.c" "${host_src[@]}" -lm -o "$tmp/$name"
  "$tmp/$name"
  printf 'EXIT %s rc=0\n' "$name"
done
for name in canvas_aa canvas_aa_quality canvas_blit canvas_prims; do
  cc -std=c11 -Wall -Wextra -Werror -I "$bdir/include" "tests/$name.c" \
    -lm -o "$tmp/$name"
  "$tmp/$name"
  printf 'EXIT %s rc=0\n' "$name"
done
