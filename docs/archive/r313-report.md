# r313 touch sampling IRQ report

## Measurement before the change

`tests/r313_touch_sampling.js` feeds a synthetic 120 Hz, 240 px/s, 300 ms
trajectory through the firmware prelude's actual `__gestureStep` function. The
test also checks that the r312 ON loop used `CONFIG_LUME_REFRESH_PERIOD_MS=33`
for its touch deadline (the first commit `6c55988d` preserves that source
assertion). Raw host output before the IRQ edit:

```
r313 sampling {"period":33,"dx":[14,22,30,38,46,54,62,70],"maxJump":8}
r313 sampling {"period":16,"dx":[14,18,22,26,30,34,38,42,46,50,52,56,60,64,68],"maxJump":4}
r313 sampling {"period":8,"dx":[14,16,18,20,22,24,26,28,30,32,34,36,38,40,42,44,46,48,50,50,52,54,56,58,60,62,64,66,68,70],"maxJump":2}
```

The esp32sim action stream contains 73 pressed `touch` actions from 3.200 s
to 3.800 s at 120 Hz (x=100+round(i*2.2), y=240), then a release at 3.850 s.
It first measured
`sample_avg=13ms max=17ms n=39` with a 10 ms active fallback. That exceeded
the 16 ms target, so the fallback was lowered to 8 ms. Raw final ON serial:

```
I (3385) lume-touch: touch p=(104,240) sample_avg=0ms max=0ms n=0
I (3895) lume-touch: touch p=(239,240) sample_avg=11ms max=15ms n=46
```

This proves the emulator's continuous pressed interval stayed at or below
15 ms in that 510 ms window. It does not measure hardware IRQ cadence.

This proves the scheduling bottleneck for that input stream: the 33 ms loop
has 8 px pan jumps, versus 4/2 px at 16/8 ms. It is a host simulation of a
controller trajectory, not a measurement of the physical CST9220.

## Implementation

- The ON touch driver is `lume_touch_render.c`; `lume_touch.c` is the OFF/LVGL
  driver. The ON CST9220 GPIO11 interrupt is now negative edge. Its ISR only
  marks a pending wake and calls `vTaskNotifyGiveFromISR`; I2C reads remain in
  the render task. The existing TE ISR service is reused if already installed.
- The render loop consumes the pending IRQ and reads immediately. It also
  reads every 8 ms while a finger is down and every 20 ms while idle, so a
  missed edge cannot leave a gesture stuck. The ON device handle has a mutex
  covering the full address-delay-receive transaction, including HAL callers.
- The OFF CST9220 driver installs the same negative-edge notification, while
  its LVGL indev read callback and 15 ms input timer remain in the LVGL task.
  The CST816S profile is unchanged. The old `LV_DEF_REFR_PERIOD=33ms` comment
  was corrected; `lv_conf.h` defines 15 ms.
- Waveshare's [CST9217-family driver](https://github.com/waveshareteam/Waveshare-ESP32-components/blob/master/display/touch/esp_lcd_touch_cst9217/esp_lcd_touch_cst9217.c)
  configures negative edge and reads `0xD000` without a separate ACK write.
  Its [Arduino IRQ example](https://github.com/waveshareteam/ESP32-S3-Touch-AMOLED-1.75/blob/main/examples/arduino/10_Touch_CST9217/10_Touch_CST9217.ino)
  uses a pull-up and FALLING interrupt, then reads points in its main loop.
  Its code does not state the precise INT deassertion timing for this board's
  CST9220. That timing remains a board acceptance item.

## Verification and limits

The host measurement's active 8 ms model produces pan jumps no larger than
2 px (raw final line below). The ON driver logs
`touch p=(...) sample_avg=...ms max=...ms n=...` at most every 500 ms while
pressed, so a board run can check its real sampling cadence
without flooding serial. The emulator's CST9220 model does not drive INT;
its touch run exercises the active fallback, not IRQ electrical timing.

```
r313 sampling {"period":8,"dx":[14,16,18,20,22,24,26,28,30,32,34,36,38,40,42,44,46,48,50,50,52,54,56,58,60,62,64,66,68,70],"maxJump":2}
```

Board acceptance remains deferred for actual INT polarity and deassertion,
IRQ jitter under rendering/DMA load, touch feel, and pressed sampling intervals
on a physical device. Host and emulator results do not certify those items.

### Host and emulator gates

Raw command excerpts:

```
$ node tests/gestures.js
PASS 25 r21+r305 gesture cases
$ PLAYWRIGHT_MODULE=/tmp/r313-pw/node_modules/playwright node tools/playground/verify_gesture_clock.mjs
ALL 5 PLAYGROUND GESTURE CLOCK CHECKS PASSED
$ for t in tests/*.js; do node "$t"; done
PASS all tests/*.js
$ npm test --prefix tools/lume
# tests 90
# pass 90
# fail 0
$ bash scripts/r290_c_sweep.sh
EXIT canvas_blit rc=0
EXIT canvas_prims rc=0
$ EMU_BUILD_DIR=/tmp/r313-on-build node tools/lume/lume.js check examples/counter
RESULT: PASS (4 steps, 0 failed; exit 0)
$ esptool merge_bin ...
Wrote 0x912000 bytes to file /tmp/r313-on-8ms-merged.bin, ready to flash to offset 0x0
```

The standard esp32sim screenshot runs for `counter`, `files`,
`image_gallery`, `games_2048`, and `gravity_ball` all completed with a valid
app reload and a TFT PNG. An initial `firmware/build` run was excluded from ON
evidence: its cached CMake source list still selected `lume_touch.c` (OFF)
despite `firmware/sdkconfig` selecting ON. Isolated build directories and
explicit `SDKCONFIG` were used for the final comparison.

### Firmware size (raw `idf.py size` values)

The baseline is a detached, source-identical r312 checkout at `ca7514ac`,
built with the same ON sdkconfig as r313. Both used a temporary `-g0` on the
vendored QuickJS component because this host's limited RAM made its debug
assembly stall. The flag affects debug information only and was removed from
the working source after the builds. No vendored source change is committed.
The three `idf.py build && idf.py size` commands exited 0. Raw terminal lines:

```
r312 ON
[100%] Built target app
Total image size: 2592979 bytes (.bin may be padded larger)
r313 ON
[100%] Built target app
Total image size: 2594687 bytes (.bin may be padded larger)
r313 OFF
[100%] Built target app
Total image size: 3056667 bytes (.bin may be padded larger)
```

| Dimension, bytes | r312 ON | r313 ON | Delta |
| --- | ---: | ---: | ---: |
| Flash Code | 1,831,624 | 1,832,644 | +1,020 |
| Flash Data | 620,052 | 620,372 | +320 |
| DIRAM | 181,215 | 181,615 | +400 |
| IRAM | 16,384 | 16,384 | 0 |
| Total image | 2,592,979 | 2,594,687 | +1,708 |

The r313 OFF build also passed with Flash Code 2,058,624 B, Flash Data
856,420 B, DIRAM 248,215 B, IRAM 16,384 B, and total image 3,056,667 B.
RTC FAST/SLOW remained 72/32 B in both current builds. The IRAM hard limit
remained 16,384 B used, 0 B remaining.

### Four anchor pixel A/B

`scripts/r304_sweep84.py --apps counter,dashboard,watchface,launcher_grid`
compared the isolated r312 ON firmware to the final r313 ON firmware using
the same app frames. In the generic [CSV](../artifacts/r313/anchors.csv),
`off_*` labels the r312 ON image and `on_*` labels the r313 ON image. Raw
summary:

```
counter       exact=230400/230400 (100.00%) off=0 on=0
dashboard     exact=230400/230400 (100.00%) off=0 on=0
launcher_grid exact=230400/230400 (100.00%) off=0 on=0
watchface     exact=230400/230400 (100.00%) off=0 on=0
```

`git diff ca7514ac -- firmware/components/lume-ui-bridge/lume_render_output.c`
is empty. Rendering and blending semantics were not edited.
