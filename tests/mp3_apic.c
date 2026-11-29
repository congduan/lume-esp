/* r254 host harness: compile the real firmware APIC parser.
 * cc -Wall -Wextra -Ifirmware/components/mp3_decoder/include \
 *    tests/mp3_apic.c firmware/components/mp3_decoder/id3v2.c -o /tmp/lume-mp3-apic-test
 * Fixtures come from tests/fixtures/make_apic_fixtures.py. */
#include "../firmware/components/mp3_decoder/include/id3v2.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define APIC_TEST_MAX (320u * 1024u)
static uint8_t body_buf[APIC_TEST_MAX];

static uint8_t *slurp(const char *path, size_t *len)
{
    FILE *f = fopen(path, "rb");
    assert(f);
    assert(fseek(f, 0, SEEK_END) == 0);
    long n = ftell(f);
    assert(n > 0);
    rewind(f);
    uint8_t *b = malloc((size_t)n);
    assert(b);
    assert(fread(b, 1, (size_t)n, f) == (size_t)n);
    fclose(f);
    *len = (size_t)n;
    return b;
}
static void emit_frame(uint8_t *out, size_t *n, const char *id,
                       const uint8_t *data, size_t len, int v4,
                       uint8_t f0, uint8_t f1)
{
    memcpy(out + *n, id, 4); *n += 4;
    if (v4) {
        out[(*n)++] = (len >> 21) & 127; out[(*n)++] = (len >> 14) & 127;
        out[(*n)++] = (len >> 7) & 127; out[(*n)++] = len & 127;
    } else {
        out[(*n)++] = (len >> 24) & 255; out[(*n)++] = (len >> 16) & 255;
        out[(*n)++] = (len >> 8) & 255; out[(*n)++] = len & 255;
    }
    out[(*n)++] = f0; out[(*n)++] = f1;
    memcpy(out + *n, data, len); *n += len;
}
static FILE *make_tag(int v4, int unsync, const uint8_t *body, size_t body_len)
{
    FILE *f = tmpfile();
    assert(f);
    uint8_t h[10] = {'I', 'D', '3', (uint8_t)(v4 ? 4 : 3), 0,
        (uint8_t)(unsync ? 0x80 : 0),
        (body_len >> 21) & 127, (body_len >> 14) & 127,
        (body_len >> 7) & 127, body_len & 127};
    assert(fwrite(h, 1, 10, f) == 10);
    assert(fwrite(body, 1, body_len, f) == body_len);
    rewind(f);
    return f;
}
/* Serialize encoding + MIME + picture type + description; apply tag-level
 * unsynchronisation only to these header bytes (picture stays binary). */
static size_t make_apic(uint8_t *out, uint8_t enc, const char *mime, uint8_t ptype,
                        const uint8_t *desc, size_t desc_len,
                        const uint8_t *pic, size_t pic_len, int unsync)
{
    size_t n = 0;
#define emit(b) do { out[n++] = (uint8_t)(b); \
        if (unsync && (uint8_t)(b) == 0xff) out[n++] = 0; } while (0)
    emit(enc);
    for (const char *p = mime; *p; ++p) emit(*p);
    emit(0);
    emit(ptype);
    for (size_t i = 0; i < desc_len; i++) emit(desc[i]);
    if (enc == 1 || enc == 2) { emit(0); emit(0); } else emit(0);
#undef emit
    memcpy(out + n, pic, pic_len);
    return n + pic_len;
}
static void expect_code(int got, int want, const char *label)
{
    if (got != want) {
        fprintf(stderr, "FAIL %s: rc=%d want=%d\n", label, got, want);
        exit(1);
    }
    printf("PASS %s (rc=%d)\n", label, got);
}
static void expect_cover(const char *label, FILE *f, const char *want_mime,
                         const uint8_t *want_pic, size_t want_len)
{
    char mime[32] = "";
    uint8_t *data = NULL;
    size_t len = 0;
    int rc = id3v2_apic(f, mime, &data, &len);
    expect_code(rc, 1, label);
    if (strcmp(mime, want_mime) || len != want_len || !data ||
        memcmp(data, want_pic, want_len)) {
        fprintf(stderr, "FAIL %s: mime=%s len=%zu want=%s/%zu\n",
                label, mime, len, want_mime, want_len);
        exit(1);
    }
    free(data);
    printf("PASS %s bytes: mime=%s len=%zu byte-identical\n", label, mime, len);
}
static void expect_no_cover(const char *label, FILE *f)
{
    char mime[32] = "x";
    uint8_t *data = (uint8_t *)1;
    size_t len = 9;
    expect_code(id3v2_apic(f, mime, &data, &len), 0, label);
    assert(mime[0] == 0 && data == NULL && len == 0);
    printf("PASS %s: outputs cleared\n", label);
}
static void expect_error(const char *label, FILE *f, int want)
{
    char mime[32];
    uint8_t *data = NULL;
    size_t len = 0;
    expect_code(id3v2_apic(f, mime, &data, &len), want, label);
    assert(data == NULL && len == 0);
}

int main(void)
{
    size_t jpeg_len = 0, png_len = 0, b = 0;
    uint8_t *jpeg = slurp("tests/fixtures/apic-cover.jpg", &jpeg_len);
    uint8_t *png = slurp("tests/fixtures/apic-cover.png", &png_len);

    /* 1/2: Python-built full MP3 fixtures (v2.3 JPEG + v2.4 PNG). */
    size_t n = 0;
    uint8_t *mp3 = slurp("tests/fixtures/apic-jpeg-v23.mp3", &n);
    FILE *f = tmpfile(); assert(f);
    assert(fwrite(mp3, 1, n, f) == n); rewind(f);
    expect_cover("v2.3 fixture jpeg", f, "image/jpeg", jpeg, jpeg_len);
    fclose(f); free(mp3);
    mp3 = slurp("tests/fixtures/apic-png-v24.mp3", &n);
    f = tmpfile(); assert(f);
    assert(fwrite(mp3, 1, n, f) == n); rewind(f);
    expect_cover("v2.4 fixture png", f, "image/png", png, png_len);
    fclose(f); free(mp3);

    /* 3: no APIC frame at all. */
    n = 0;
    emit_frame(body_buf, &n, "TIT2", (const uint8_t *)"hi", 2, 0, 0, 0);
    f = make_tag(0, 0, body_buf, n);
    expect_no_cover("no APIC", f); fclose(f);

    /* 4: unsupported MIME -> explicit -2. */
    n = 0;
    b = make_apic(body_buf, 0, "image/gif", 3, NULL, 0, jpeg, jpeg_len, 0);
    {
        uint8_t framebuf[APIC_TEST_MAX];
        size_t fn = 0;
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0, 0);
        f = make_tag(0, 0, framebuf, fn);
        expect_error("unsupported MIME", f, -2); fclose(f);
    }

    /* 5: >256 KiB picture -> -3. */
    {
        static uint8_t huge[257u * 1024u];
        memset(huge, 0x5a, sizeof huge);
        uint8_t framebuf[APIC_TEST_MAX];
        size_t fn = 0;
        b = make_apic(body_buf, 0, "image/png", 3, NULL, 0, huge, sizeof huge, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0, 0);
        f = make_tag(0, 0, framebuf, fn);
        expect_error("picture over 256 KiB", f, -3); fclose(f);
    }

    /* 6/7: compressed/encrypted APIC frames are skipped. */
    {
        uint8_t framebuf[APIC_TEST_MAX];
        size_t fn = 0;
        b = make_apic(body_buf, 0, "image/gif", 3, NULL, 0, png, png_len, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0x80, 0);
        b = make_apic(body_buf, 0, "image/png", 3, NULL, 0, png, png_len, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0, 0);
        f = make_tag(0, 0, framebuf, fn);
        expect_cover("v2.3 compressed APIC skipped", f, "image/png", png, png_len);
        fclose(f);
        fn = 0;
        b = make_apic(body_buf, 0, "image/png", 3, NULL, 0, png, png_len, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 1, 0, 0x08);
        f = make_tag(1, 0, framebuf, fn);
        expect_no_cover("v2.4 compressed APIC skipped", f); fclose(f);
        fn = 0;
        b = make_apic(body_buf, 0, "image/png", 3, NULL, 0, png, png_len, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 1, 0, 0x04);
        f = make_tag(1, 0, framebuf, fn);
        expect_no_cover("v2.4 encrypted APIC skipped", f); fclose(f);
    }

    /* 8: tag-level unsync, UTF-16LE description, binary JPEG left untouched. */
    {
        uint8_t framebuf[APIC_TEST_MAX];
        size_t fn = 0;
        static const uint8_t desc[] = {0xff, 0xfe, 'f', 0, 'r', 0, 'o', 0, 'n', 0, 't', 0};
        b = make_apic(body_buf, 1, "image/jpeg", 3, desc, sizeof desc, jpeg, jpeg_len, 1);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0, 0);
        f = make_tag(0, 1, framebuf, fn);
        expect_cover("v2.3 unsync + UTF-16LE description", f, "image/jpeg", jpeg, jpeg_len);
        fclose(f);
    }

    /* 9: v2.4 frame-level unsync + UTF-16BE empty description. */
    {
        uint8_t framebuf[APIC_TEST_MAX];
        size_t fn = 0;
        b = make_apic(body_buf, 2, "image/png", 3, NULL, 0, png, png_len, 1);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 1, 0, 0x02);
        f = make_tag(1, 0, framebuf, fn);
        expect_cover("v2.4 frame unsync + UTF-16BE empty desc", f, "image/png", png, png_len);
        fclose(f);
    }

    /* 10: MIME alias "jpg" normalizes to image/jpeg. */
    {
        uint8_t framebuf[APIC_TEST_MAX];
        size_t fn = 0;
        b = make_apic(body_buf, 3, "JPG", 3, NULL, 0, jpeg, jpeg_len, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0, 0);
        f = make_tag(0, 0, framebuf, fn);
        expect_cover("MIME alias JPG", f, "image/jpeg", jpeg, jpeg_len);
        fclose(f);
    }

    /* 11/12: absent tag and malformed header. */
    f = tmpfile(); assert(f);
    expect_no_cover("no ID3 tag", f); fclose(f);
    {
        uint8_t bad[10] = {'I', 'D', '3', 2, 0, 0, 0, 0, 0, 0};
        f = tmpfile(); assert(f);
        assert(fwrite(bad, 1, 10, f) == 10); rewind(f);
        expect_error("ID3v2.2 not supported", f, -1); fclose(f);
    }

    /* 13: empty picture data. */
    {
        uint8_t framebuf[64];
        size_t fn = 0;
        b = make_apic(body_buf, 0, "image/png", 3, NULL, 0, png, 0, 0);
        emit_frame(framebuf, &fn, "APIC", body_buf, b, 0, 0, 0);
        f = make_tag(0, 0, framebuf, fn);
        expect_error("empty picture data", f, -1); fclose(f);
    }

    free(jpeg); free(png);
    printf("ALL MP3 APIC CASES PASS\n");
    return 0;
}
