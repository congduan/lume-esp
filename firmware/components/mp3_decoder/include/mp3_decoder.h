#pragma once
#include <stddef.h>
#include <stdint.h>

typedef struct mp3_decoder mp3_decoder_t;
typedef struct {
    int samples; /* samples per channel */
    int sample_rate;
    int channels;
    int bitrate_kbps;
    size_t byte_offset;
    size_t file_bytes;
} mp3_frame_info_t;
/* Paths are relative to the TF card root. One open file at a time per handle. */
int mp3_decoder_list(const char *dir, void (*emit)(void *, const char *), void *arg);
int mp3_decoder_read_text(const char *path, char *out, size_t cap);
int mp3_decoder_id3v2(const char *path, char title[128], char artist[128], char album[128]);
/* First APIC cover: 0 found (caller frees *data_out), 1 no cover, -1 bad
 * argument/malformed tag, -2 unsupported MIME or no card/file, -3 over
 * 256 KiB, -4 allocation failure. */
int mp3_decoder_id3v2_apic(const char *path, char mime_out[32], uint8_t **data_out, size_t *len_out);
int mp3_decoder_id3v1(const char *path, char *title, char *artist);
int mp3_decoder_open(const char *path, mp3_decoder_t **out);
int mp3_decoder_decode(mp3_decoder_t *h, int16_t *pcm, mp3_frame_info_t *info);
/* Reposition the current handle at byte_offset. Drops the buffered input
 * window and resets the MA decoder so the next decode resyncs from scratch.
 * Offsets past EOF clamp to EOF. 0 success, -1 bad argument, -2 file failure. */
int mp3_decoder_seek(mp3_decoder_t *h, size_t byte_offset);
/* Time-domain seek. byte_hint > 0 jumps to that byte offset exactly; otherwise
 * the byte is estimated from the frame bitrate and snapped back to a complete
 * frame boundary (3-frame scan window). 0 success, negative family code. */
int mp3_decoder_seek_ms(mp3_decoder_t *h, int ms, size_t byte_hint);
void mp3_decoder_close(mp3_decoder_t *h);
