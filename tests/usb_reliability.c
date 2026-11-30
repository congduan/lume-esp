/**
 * r258 host harness for USB CDC frame-stream reliability. Compiles the SAME
 * portable codec the firmware links (lume_frame.c) with no RTOS/ESP headers:
 *   - sliding-window resync after bad magic / bad CRC / garbage
 *   - dropped-byte accounting exposed to the firmware RX task for logging
 *   - idle-timeout abort that PRESERVES the sync window (no frame re-init)
 *   - a torn frame followed immediately by a new frame (the one case where
 *     the length-counted body legitimately swallows the next magic)
 *   - control frames PAUS/RESM/BACK still parse with no payload
 */
#include "lume_frame.h"
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int g_fail;
static int g_checks;
#define CHECK(cond, msg) do {                                             \
    g_checks++;                                                           \
    if (!(cond)) {                                                        \
        printf("FAIL %s (line %d)\n", (msg), __LINE__);                   \
        g_fail++;                                                         \
    } else {                                                              \
        printf("PASS %s\n", (msg));                                       \
    }                                                                     \
} while (0)

typedef struct {
    int data, err, pause, resume, back;
    char reason[32];
    size_t err_len;
} rec_t;

static void *host_alloc(size_t n) { return malloc(n); }
static void host_free(void *p) { free(p); }

static void on_event(lume_frame_ev_t ev, const uint8_t *payload, size_t len,
                     const char *reason, void *user)
{
    rec_t *r = (rec_t *)user;
    (void)payload;
    switch (ev) {
    case LUME_FRAME_EV_DATA: r->data++; break;
    case LUME_FRAME_EV_ERR:
        r->err++;
        r->err_len = len;
        snprintf(r->reason, sizeof(r->reason), "%s", reason ? reason : "?");
        break;
    case LUME_FRAME_EV_PAUSE: r->pause++; break;
    case LUME_FRAME_EV_RESUME: r->resume++; break;
    case LUME_FRAME_EV_BACK: r->back++; break;
    default: break;
    }
}

static size_t make_frame(uint8_t *out, const char *magic, const char *text)
{
    size_t n = strlen(text);
    memcpy(out, magic, LUME_FRAME_MAGIC_LEN);
    out[4] = (uint8_t)n; out[5] = 0; out[6] = 0; out[7] = 0;
    uint32_t crc = lume_frame_crc32((const uint8_t *)text, n);
    out[8]  = (uint8_t)crc;
    out[9]  = (uint8_t)(crc >> 8);
    out[10] = (uint8_t)(crc >> 16);
    out[11] = (uint8_t)(crc >> 24);
    memcpy(out + LUME_FRAME_HDR_LEN, text, n);
    return LUME_FRAME_HDR_LEN + n;
}

static void feed(lume_frame_parser_t *p, const uint8_t *b, size_t n)
{
    for (size_t i = 0; i < n; i++) lume_frame_parser_feed(p, b[i]);
}

static void init(lume_frame_parser_t *p, rec_t *r)
{
    lume_frame_parser_init(p, host_alloc, host_free, on_event, r);
}

int main(void)
{
    uint8_t a[64], b[64], c[64];
    size_t na = make_frame(a, LUME_FRAME_MAGIC, "AAAAAAAAA");
    size_t nb = make_frame(b, LUME_FRAME_MAGIC, "BBBBBBBBB");
    size_t nc = make_frame(c, LUME_FRAME_MAGIC, "CCCCCCCCC");
    uint8_t stream[512];
    lume_frame_parser_t p;
    rec_t r;

    printf("[1] happy path: no bytes are ever reported as dropped\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    feed(&p, a, na);
    CHECK(r.data == 1 && r.err == 0 && lume_frame_parser_take_dropped(&p) == 0,
          "valid frame: 1 DATA, 0 ERR, 0 dropped bytes");

    printf("[2] garbage between frames: bad-magic + sliding-window resync\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    size_t n = 0;
    memcpy(stream, a, na); n += na;
    memset(stream + n, 0xff, 12); n += 12;
    memcpy(stream + n, b, nb); n += nb;
    feed(&p, stream, n);
    /* 4 garbage bytes -> bad-magic; 8 more skipped in ST_RESYNC; 3 bytes of
     * "UME" skipped before the next magic completes the rolling window. */
    CHECK(r.data == 2 && r.err == 1 && strcmp(r.reason, "bad-magic") == 0,
          "garbage: bad-magic emitted, both valid frames still delivered");
    CHECK(lume_frame_parser_take_dropped(&p) == 15,
          "garbage: 15 discarded bytes reported to the firmware log");

    printf("[3] one byte dropped in payload: bad-CRC then next frame recovers\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    n = 0;
    memcpy(stream, a, 12); n += 12;
    memcpy(stream + n, a + 12, 4); n += 4;      /* payload bytes 0..3 */
    memcpy(stream + n, a + 17, na - 17); n += na - 17; /* skip byte 4 */
    memcpy(stream + n, b, nb); n += nb;
    feed(&p, stream, n);
    /* 9-byte staged frame rejected (bad-crc) + 2 bytes of "UM" before the
     * next magic completes. The following frame is NOT lost. */
    CHECK(r.data == 1 && r.err == 1 && strcmp(r.reason, "bad-crc") == 0 &&
          r.err_len == 9,
          "byte drop: bad-crc on frame A, frame B parsed intact");
    CHECK(lume_frame_parser_take_dropped(&p) == 11,
          "byte drop: 11 discarded bytes reported");

    printf("[4] torn frame followed by a NEW frame (no device timeout)\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    n = 0;
    memcpy(stream, a, 16); n += 16;             /* header + 4 payload bytes */
    memcpy(stream + n, b, nb); n += nb;         /* B's magic is eaten as body */
    memcpy(stream + n, c, nc); n += nc;         /* C survives via resync */
    feed(&p, stream, n);
    CHECK(r.data == 1 && r.err == 1 && strcmp(r.reason, "bad-crc") == 0,
          "torn frame: body swallows the next magic, resync recovers the one after");
    CHECK(lume_frame_parser_take_dropped(&p) == 28,
          "torn frame: 28 discarded bytes reported");

    printf("[5] timeout abort preserves the rolling magic window\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    n = 0;
    memcpy(stream, a, 12); n += 12;             /* full header */
    memcpy(stream + n, a + 12, 2); n += 2;      /* 2 payload bytes */
    memcpy(stream + n, b, 3); n += 3;           /* first 3 magic bytes of B */
    feed(&p, stream, n);
    CHECK(p.state == LUME_FRAME_ST_BODY && p.payload_n == 5,
          "abort setup: parser stranded in ST_BODY with 5/9 bytes");
    lume_frame_parser_abort_frame(&p);
    CHECK(p.state == LUME_FRAME_ST_RESYNC && p.payload == NULL,
          "abort: staged PSRAM released, state returns to RESYNC");
    CHECK(lume_frame_parser_take_dropped(&p) == 5,
          "abort: 5 stranded bytes counted as dropped");
    feed(&p, b + 3, nb - 3);                    /* completing 'E' + B frame */
    CHECK(r.data == 1 && r.err == 0,
          "abort: new frame whose magic straddled the timeout is parsed");

    printf("[6] abort from ST_HDR counts header fragments only\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    feed(&p, a, 6);                             /* magic + 2 length bytes */
    CHECK(p.state == LUME_FRAME_ST_HDR && p.hdr_n == 2,
          "abort setup: parser stranded in ST_HDR with 2/8 bytes");
    lume_frame_parser_abort_frame(&p);
    CHECK(lume_frame_parser_take_dropped(&p) == 2,
          "abort: 2 stranded header bytes counted");

    printf("[7] control frames keep working with the new accounting\n");
    memset(&r, 0, sizeof(r)); init(&p, &r);
    feed(&p, (const uint8_t *)LUME_FRAME_CTRL_PAUSE, LUME_FRAME_MAGIC_LEN);
    feed(&p, (const uint8_t *)LUME_FRAME_CTRL_RESUME, LUME_FRAME_MAGIC_LEN);
    feed(&p, (const uint8_t *)LUME_FRAME_CTRL_BACK, LUME_FRAME_MAGIC_LEN);
    CHECK(r.pause == 1 && r.resume == 1 && r.back == 1 &&
          lume_frame_parser_take_dropped(&p) == 0,
          "PAUS/RESM/BACK emit control events with zero dropped bytes");

    printf("usb_reliability: %d checks, %d failures\n", g_checks, g_fail);
    return g_fail == 0 ? 0 : 1;
}
