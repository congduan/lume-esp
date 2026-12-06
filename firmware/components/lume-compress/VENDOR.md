# VENDOR.md — lume-compress vendored sources

## miniz 3.1.0 tinfl (DEFLATE decompressor)

- **File:** `miniz_tinfl.c` (single self-contained file, included by `lume_compress.c`)
- **Upstream:** https://github.com/richgel999/miniz — `miniz_tinfl.c`,
  `miniz_tinfl.h`, `miniz_common.h` at tag 3.1.0 (last updated 2013-10-13).
- **Author:** Rich Geldreich; Copyright 2013-2014 RAD Game Tools and Valve
  Software; Copyright 2010-2014 Rich Geldreich and Tenacious Software LLC.
- **License:** public domain (Unlicense) / MIT, permissive. Upstream license
  text is reproduced verbatim at the top of `miniz_tinfl.c`. Vendoring a copy
  is explicitly permitted.
- **What it implements:** RFC 1951 raw DEFLATE and RFC 1950 zlib wrapper via
  the `tinfl_decompress` coroutine. No dynamic allocation in the coroutine.
- **Lume modifications (all documented at the top of `miniz_tinfl.c`):**
  1. Merged the type/flag/status/struct declarations from `miniz_common.h` +
     `miniz_tinfl.h` into the single `.c` so there are no external miniz
     headers and no build-system dependency.
  2. Kept only `tinfl_init`, `tinfl_clear_tree` and `tinfl_decompress`; the
     malloc-based high-level helpers were intentionally dropped (Lume uses a
     caller-owned fixed-size output buffer).
  3. Forced `TINFL_USE_64BIT_BITBUF 0` so host (x86_64) and firmware (Xtensa)
     compile the identical 32-bit code path; inflate output is bit-width
     independent.
  4. The inflate coroutine body (upstream lines 36-671) is byte-for-byte
     verbatim; the exact slice boundaries are marked in the file.

## miniz 3.1.0 tdefl (DEFLATE compressor, r335)

- **File:** `miniz_tdef.c` (single self-contained file, included by `lume_compress.c`)
- **Upstream:** https://github.com/richgel999/miniz -- `miniz_tdef.c`,
  `miniz_tdef.h`, `miniz_common.h`, `miniz.h`, and `mz_adler32` from `miniz.c`
  at tag 3.1.0.
- **Author:** Rich Geldreich; Copyright 2013-2014 RAD Game Tools and Valve
  Software; Copyright 2010-2014 Rich Geldreich and Tenacious Software LLC.
- **License:** public domain (Unlicense) / MIT, permissive. Upstream license
  text is summarized at the top of `miniz_tdef.c`. Vendoring a copy is
  explicitly permitted.
- **What it implements:** RFC 1951 raw DEFLATE and RFC 1950 zlib wrapper
  (2-byte CMF/FLG header + Adler-32 trailer via `mz_adler32`) using
  `tdefl_init`, `tdefl_compress`, `tdefl_compress_buffer`, and
  `tdefl_create_comp_flags_from_zip_params`. No dynamic allocation happens
  inside the vendored code; `lume_compress.c` allocates `tdefl_compressor`
  transiently via `js_malloc`/`js_free` (PSRAM on ESP32-S3) and streams output
  directly into the caller-owned `Uint8Array` via a fixed-capacity `put_buf`
  callback.
- **Lume modifications (all documented at the top of `miniz_tdef.c`):**
  1. Merged the type/flag/status/struct declarations from `miniz_common.h` +
     `miniz.h` + `miniz_tdef.h` into the single `.c` so there are no external
     miniz headers and no new ESP-IDF component dependency.
  2. Kept only the low-level non-allocating core (`tdefl_init`,
     `tdefl_compress`, `tdefl_compress_buffer`, `tdefl_get_prev_return_status`,
     `tdefl_get_adler32`, `tdefl_create_comp_flags_from_zip_params`) plus
     `mz_adler32`. Dropped the malloc/realloc/PNG high-level helpers
     (`tdefl_compress_mem_to_output`, `tdefl_compress_mem_to_heap`,
     `tdefl_compress_mem_to_mem`, `tdefl_write_image_to_png_file_in_memory*`,
     `tdefl_compressor_alloc`/`free`).
  3. Forced `MINIZ_USE_UNALIGNED_LOADS_AND_STORES 0`,
     `MINIZ_HAS_64BIT_REGISTERS 0`, and `TDEFL_LESS_MEMORY 1` so host (x86_64)
     and firmware (Xtensa 32-bit) execute the identical deterministic code path
     (`tdefl_compress_normal` + 32-bit bit packing + ~167 KiB compressor state
     with full 32 KiB LZ window).
  4. Prefixed the exported symbols via preprocessor macros (`lume_tdefl_*` /
     `lume_mz_adler32`) before the verbatim slices so they cannot collide with
     or be shadowed by ESP32-S3 mask ROM miniz symbols
     (`esp32s3.rom.ld:70-81`), whose struct layout and flags differ from
     miniz 3.1.0 `TDEFL_LESS_MEMORY=1`.
  5. The three upstream slices (`miniz.c` lines 40-66, `miniz_tdef.c` lines
     36-1384, and `miniz_tdef.c` lines 1461-1480) are byte-for-byte verbatim;
     exact slice boundaries are marked in the file.

No other third-party code is vendored here. No upstream file under
`firmware/components/quickjs-ng/` or `firmware/components/lvgl/` was touched.
