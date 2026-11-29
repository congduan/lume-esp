#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
/* Returns 1 for a valid v2.3/v2.4 tag, 0 when absent, -1 on malformed input.
 * Output fields are UTF-8 and always NUL terminated. */
int id3v2_parse(FILE *file, char title[128], char artist[128], char album[128]);
/* Extracts the first usable APIC cover from a v2.3/v2.4 tag. Returns 1 with
 * mime_out set to "image/jpeg" or "image/png" and a malloc'd picture in
 * *data_out / *len_out (caller frees), 0 when no APIC frame is present, or a
 * negative code: -1 malformed tag / I/O, -2 unsupported MIME, -3 picture over
 * 256 KiB, -4 allocation failure. Compressed/encrypted frames are skipped. */
int id3v2_apic(FILE *file, char mime_out[32], uint8_t **data_out, size_t *len_out);
