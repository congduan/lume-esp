/* r255 host harness: compile the REAL firmware mp3_decoder.c and exercise its
 * seek primitives against fixed-frame fixtures from make_apic_fixtures.py.
 *
 * cc -Wall -Wextra -Itests/host/idf \
 *    -Ifirmware/components/mp3_decoder/include \
 *    -Ifirmware/components/mp3_decoder/vendor \
 *    tests/mp3_seek.c firmware/components/mp3_decoder/id3v2.c \
 *    -o /tmp/lume-mp3-seek-test -lm
 *
 * The ESP-IDF/SDMMC headers are empty host stubs (tests/host/idf/): without
 * LUME_PIN_SD_* the card block is #if'd out, so stdio + minimp3 are all the
 * seek path needs. Including the .c (rather than linking it) lets this harness
 * build a handle over a local fixture file without an actual TF card. */
#include "../firmware/components/mp3_decoder/mp3_decoder.c"
#include <assert.h>

#define PCM_BYTES (int)(2304 * sizeof(int16_t))

static struct mp3_decoder *open_fixture(const char *path)
{
    FILE *f = fopen(path, "rb");
    assert(f);
    assert(fseek(f, 0, SEEK_END) == 0);
    long n = ftell(f);
    assert(n > 0);
    rewind(f);
    struct mp3_decoder *h = calloc(1, sizeof *h);
    assert(h);
    h->file = f; h->size = (size_t)n; mp3dec_init(&h->decoder);
    return h;
}
static int next_frame(struct mp3_decoder *h, int16_t *pcm, mp3_frame_info_t *info)
{
    memset(info, 0, sizeof *info);
    return mp3_decoder_decode(h, pcm, info);
}
static size_t frame_size(int kbps)
{ return (size_t)(1152 * kbps * 125 / 44100); }
static void check(int ok, const char *label)
{
    if (!ok) { fprintf(stderr, "FAIL %s\n", label); exit(1); }
    printf("PASS %s\n", label);
}
static void check_code(int got, int want, const char *label)
{
    if (got != want) {
        fprintf(stderr, "FAIL %s: rc=%d want=%d\n", label, got, want);
        exit(1);
    }
    printf("PASS %s (rc=%d)\n", label, got);
}

int main(void)
{
    int16_t pcm[2304], ref[2304];
    mp3_frame_info_t info, rinfo;
    struct mp3_decoder *h;

    /* 1: seek(0) is byte-identical to a fresh open. */
    h = open_fixture("tests/fixtures/seek-cbr128.mp3");
    size_t ref_off[6]; int ref_samples[6];
    for (int i = 0; i < 6; i++) {
        int r = next_frame(h, ref, &rinfo);
        check(r == 1 && rinfo.samples == 1152, "fresh open decodes frame i");
        ref_off[i] = rinfo.byte_offset; ref_samples[i] = rinfo.samples;
        if (i == 0) check(rinfo.file_bytes == h->size, "file_bytes reports whole file");
    }
    check_code(mp3_decoder_seek(h, 0), 0, "seek(0)");
    for (int i = 0; i < 6; i++) {
        int r = next_frame(h, pcm, &info);
        check(r == 1 && info.byte_offset == ref_off[i] &&
              info.samples == ref_samples[i] && info.sample_rate == 44100 &&
              memcmp(pcm, ref, PCM_BYTES) == 0, "seek(0) stream byte-identical");
    }
    mp3_decoder_close(h);

    /* 2: seek to a known frame boundary lands on that exact frame. */
    h = open_fixture("tests/fixtures/seek-cbr128.mp3");
    const size_t boundary = 10 * 417;
    /* byte_offset is the NEXT frame start, so frame #10 is the 11th decode. */
    for (int i = 0; i < 11; i++) next_frame(h, ref, &rinfo);
    check_code(mp3_decoder_seek(h, boundary), 0, "seek known frame boundary");
    int r = next_frame(h, pcm, &info);
    check(r == 1 && info.byte_offset == rinfo.byte_offset &&
          info.samples == rinfo.samples && info.bitrate_kbps == 128 &&
          memcmp(pcm, ref, PCM_BYTES) == 0, "frame at boundary is byte-identical");
    mp3_decoder_close(h);

    /* 3: ms seek snaps inside a 2-frame error bound (CBR and VBR). */
    struct { const char *path; int ms; } cases[] = {
        {"tests/fixtures/seek-cbr128.mp3", 1000},
        {"tests/fixtures/seek-cbr128.mp3", 1800},
        {"tests/fixtures/seek-cbr96.mp3", 1000},
        {"tests/fixtures/seek-vbr.mp3", 1000},
        {"tests/fixtures/seek-vbr.mp3", 2000},
    };
    for (unsigned c = 0; c < sizeof cases / sizeof cases[0]; c++) {
        h = open_fixture(cases[c].path);
        int kbps = 0, first_frame = 0;
        check_code(mp3_probe_bitrate(h, &kbps, &first_frame), 0, "probe mean bitrate");
        check_code(mp3_decoder_seek_ms(h, cases[c].ms, 0), 0, "seek_ms no-hint");
        r = next_frame(h, pcm, &info);
        check(r == 1 && info.samples == 1152 && info.bitrate_kbps > 0,
              "first frame after seek_ms is valid");
        size_t target = (size_t)((int64_t)cases[c].ms * kbps / 8);
        size_t land = info.byte_offset - frame_size(info.bitrate_kbps);
        size_t tol = 2 * frame_size(info.bitrate_kbps);
        size_t diff = land > target ? land - target : target - land;
        printf("  land=%zu target=%zu diff=%zu tol=%zu\n", land, target, diff, tol);
        check(diff <= tol, "seek_ms landing within 2-frame bound");
        mp3_decoder_close(h);
    }

    /* 4: caller byte hint is a precise jump. */
    h = open_fixture("tests/fixtures/seek-cbr128.mp3");
    check_code(mp3_decoder_seek_ms(h, 999, 4170), 0, "seek_ms byte hint");
    r = next_frame(h, pcm, &info);
    check(r == 1 && info.byte_offset == 10 * 417 + 417, "byte hint lands exactly");
    mp3_decoder_close(h);

    /* 5: out-of-range clamps, bad handles report negative codes. */
    check_code(mp3_decoder_seek(NULL, 0), -1, "seek NULL handle");
    check_code(mp3_decoder_seek_ms(NULL, 100, 0), -1, "seek_ms NULL handle");
    h = open_fixture("tests/fixtures/seek-cbr128.mp3");
    size_t past_eof = h->size + 4096;
    check_code(mp3_decoder_seek(h, past_eof), 0, "seek past EOF clamps");
    check(next_frame(h, pcm, &info) == 0, "clamped EOF decodes no frame");
    check_code(mp3_decoder_seek_ms(h, 1000, past_eof), 0, "byte hint past EOF clamps");
    check(next_frame(h, pcm, &info) == 0, "clamped hint decodes no frame");
    check_code(mp3_decoder_seek_ms(h, -500, 0), 0, "negative ms clamps to zero");
    r = next_frame(h, pcm, &info);
    check(r == 1 && info.byte_offset == 417, "negative ms starts at first frame");
    mp3_decoder_close(h);

    /* 6: consecutive seeks are stable and byte_offset stays monotonic. */
    h = open_fixture("tests/fixtures/seek-cbr128.mp3");
    check_code(mp3_decoder_seek(h, 417 * 20), 0, "seek A");
    r = next_frame(h, pcm, &info);
    size_t a_off = info.byte_offset;
    memcpy(ref, pcm, PCM_BYTES);
    check_code(mp3_decoder_seek(h, 417 * 50), 0, "seek B");
    next_frame(h, pcm, &info);
    check_code(mp3_decoder_seek(h, 417 * 20), 0, "seek A again");
    r = next_frame(h, pcm, &info);
    check(r == 1 && info.byte_offset == a_off && memcmp(pcm, ref, PCM_BYTES) == 0,
          "repeated seek returns identical frame");
    size_t prev = info.byte_offset;
    for (int i = 0; i < 5; i++) {
        r = next_frame(h, pcm, &info);
        check(r == 1 && info.byte_offset > prev, "byte_offset monotonic after seek");
        prev = info.byte_offset;
    }
    mp3_decoder_close(h);

    printf("ALL MP3 SEEK CASES PASS\n");
    return 0;
}
