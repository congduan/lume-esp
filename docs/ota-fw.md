# Firmware OTA from the phone (r309)

The Android app's **Flash FW** button selects a local `lume.bin`, asks for the
board IP and its 32-hex OTA token, and streams the complete firmware image to
the authenticated WiFi OTA port (default TCP 8765). This is separate from JS
app hot reload.

## Migration and physical limit

The Waveshare ESP32-S3-Touch-AMOLED-2.16 now uses factory + two 3 MiB OTA
slots, 8 KiB `otadata`, and LittleFS at `0x920000`. Changing the partition
table means **an old board must be flashed once over USB with esptool**, using
the new bootloader, partition table, factory `lume.bin`, and OTA data image.
Back up files first; the LittleFS offset changed. The first Lume installation
also always requires USB and esptool: the ROM loader has no WiFi stack.
Later `lume.bin` upgrades can use the phone.

The OTA file is the app image `lume.bin`, not a merged flash image. Maximum
image size is the selected 3 MiB slot. The device boots factory until an OTA
slot is selected; factory is never an OTA destination.
The r309 ON image leaves roughly 76 KiB in that slot; future firmware growth
must stay within the slot or the build/BEGIN budget check will reject it.

## Wire protocol

First perform the existing per-connection HMAC-SHA256 challenge response:
`CHALLENGE <32hex>\n`, `AUTH <64hex>\n`, `AUTH OK\n`. The token is a 16-byte
key encoded as 32 hex characters and is never sent on the wire. All OTA-FW
commands use CRC-32 protected `LUMC` frames (12-byte header: `LUMC`, payload
length uint32 LE, CRC-32 uint32 LE, then payload). Only authenticated TCP
sessions can execute them; USB commands return `ota-auth`.

| Payload | Reply | Meaning |
|---|---|---|
| `OTAFW\tINFO\n` | `FW INFO <running> <target> <slot-size> <pending>\n` | Inspect slots. |
| `OTAFW\tBEGIN\t<size>\t<sha256-hex>\n` | `FW OK begin\n` | Validate target and budget, pause rendering, open OTA handle. |
| `OTAFW\tDATA\t<offset>\n<raw bytes>` | `FW OK data\n` | Sequential chunk, at most 16 KiB; phone sends 4 KiB. |
| `OTAFW\tEND\t<sha256-hex>\n` | `FW OK end\n` | Check length, declared and computed hashes, image integrity; select boot slot. ACK precedes restart. |
| `OTAFW\tABORT\n` | `FW OK abort\n` | Cancel transfer and resume rendering. |

Failures reply `FW ERR <reason>\n`. A disconnect or socket timeout aborts the
transfer and restores rendering. The phone waits for each ACK before sending
the next frame. `BEGIN` and `END` SHA-256 values must match the streaming
hash of every byte. `esp_ota_end` also validates the ESP image. The target
must be `ota_0` or `ota_1`, never factory, and must differ from the running
slot. Bootloader rollback is enabled: after board and hotreload setup, the
first boot confirms a pending image only when the engine has evaluated a boot
app; board init failure or a 10-second engine-ready timeout requests rollback.
Real board power-loss and reboot behavior remains to be tested.
The payload is sent in plaintext on the LAN; SHA-256 detects transfer changes
but does not sign a release. Keep the OTA token private and use a trusted WiFi
network.

## Build and verification

`CONFIG_LUME_OTA_FW` defaults to `n`; the Waveshare board default enables it.
Build ON and OFF in separate ESP-IDF build directories. The host safety harness
is `tests/ota_fw.c`, included in `scripts/r290_c_sweep.sh`. See
`artifacts/r309-otafw/` for logs. On-device acceptance is deferred until a
board is available: full transfer, flash timing, reboot slot selection,
rollback after failed boot, and power interruption during DATA.
