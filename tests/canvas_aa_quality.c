/* Host AA-quality gate (r239): pixel-level quality assertions on the
 * lume_raster.h output consumed by apply_canvas_draw(). Freestanding: includes
 * the header directly, no LVGL / bridge / build-system dependency.
 *
 *   gcc -std=c11 -Wall -Wextra -Werror \
 *     -I firmware/components/lume-ui-bridge/include \
 *     tests/canvas_aa_quality.c -o /tmp/lume_canvas_aa_quality -lm \
 *     && /tmp/lume_canvas_aa_quality
 *
 * This is a quality GATE, not a raster rewrite: every threshold below was
 * measured against the current lume_raster.h before it was written down
 * (raw distributions in artifacts/r239/00-threshold-probes.log).
 *
 * Coverage model inherited from r47 (all integer, 8.8 fixed point):
 * alpha is 0..256 (AA_8_8_ONE), the feather is AA_FEATHER_PX = 1 px wide,
 * hw = (width-1)/2, and a pixel is opaque for d <= hw, zero for d >= hw+1,
 * linear in between. White (0xFFFF) over black (0x0000) makes the RGB565 blue
 * channel an exact 0..31 coverage proxy, so the assertions below read blue.
 *
 * MEASURED REALITY (why some sub-cases are shaped the way they are):
 *  - An exact 45-degree line with integer endpoints has pixel centres at
 *    |x-y| * sqrt(1/2) from the centreline, so its width=4 feather band
 *    contains exactly ONE intermediate blue value (18) per flank, not 8.
 *    The r47 "8 transition colours" observation was on a curved r=158 arc,
 *    where d varies continuously. A ">=3 intermediate levels" demand on the
 *    exact-45 line would be a false assertion: it is applied instead to a
 *    companion near-45 line (27 distinct levels measured), while the exact-45
 *    case gates interpolation (band has bg + intermediate + fg) and the
 *    absence of a hard-step run.
 *  - A circle of integer radius centred on an integer pixel has axis-aligned
 *    edges that land exactly on pixel centres: the cardinal-azimuth radial
 *    scan has no partial pixel (r47's accepted axis-aligned simplification).
 *    Transition checks therefore use a 7x7 neighbourhood at each edge and
 *    filter by radial distance; all 8 azimuths have 4-7 partial pixels there.
 *  - Angle normalisation compares equal SWEEPS: arc(300,60) has raw=-240 =>
 *    120 deg, so it equals arc(300,420), arc(-60,60), arc(660,420) and
 *    arc(-420,-660). arc(300,-300) has raw=-600 => the full-ring fast path.
 */
#include "lume_raster.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

#define W 256
#define H 256
#define STRIDE 260

/* Named thresholds. AA_8_8_ONE / AA_FEATHER_PX are the r47 contract. */
#define AA_8_8_ONE          256    /* alpha range of the 8.8 coverage model */
#define AA_BLUE_FULL         31    /* blue bits of 0xFFFF over 0x0000       */
#define AA_FEATHER_PX         1    /* r47: one-pixel linear feather         */
#define AA_W4_HW              1    /* (4-1)/2 for the width=4 line          */
#define AA_W6_HW              2    /* (6-1)/2 for the width=6 ring          */
#define AA_EDGE_OFFSET        2     /* exact 45deg: d=sqrt(2) at |x-y|=2     */
#define AA_MID_LO            10    /* measured 18; allow 10..26, reject 0/31 */
#define AA_MID_HI            26
#define AA_BAND_COLORS_MIN    3    /* bg + interpolated + fg                */
#define AA_MAX_HARD_RUN       1    /* 2+ consecutive hard rows = staircase  */
#define AA_LEVELS_MIN         3    /* >=3 intermediate levels (<r47's ~8)   */
#define AA_RING_R           100
#define AA_RADIUS_TOL         1
#define AA_PATCH_R            3    /* 7x7 neighbourhood at each edge        */
#define AA_DIST_SLACK       0.5    /* half-pixel tolerance on radial bins   */
#define AA_PATCH_PARTIAL_MIN  1    /* measured 4..7 at every azimuth        */
#define AA_BAND_BINS_MIN      1    /* measured 1..2 radial bins             */
#define AA_BAND_BINS_MAX      3
#define AA_CAP_CX            64
#define AA_CAP_CY            64
#define AA_CAP_R             40
#define AA_CAP_PATCH_R        5    /* 11x11; 9 distinct levels measured     */
#define AA_CAP_BEYOND         2    /* hw+1 = 2 px past the cap endpoint     */
#define AA_DEGEN_R            5
#define AA_DEGEN_W           16    /* width > 2*r: inner hole must close    */
#define AA_DEGEN_HW          ((AA_DEGEN_W - 1) / 2)  /* 7; outer edge r+7    */

static uint16_t buf[STRIDE * H];
static uint16_t ref[STRIDE * H];
static lume_raster_surf_t surf;
static int failures;

static void bg_black(void)
{
    memset(buf, 0, sizeof(buf));
    surf.px = buf; surf.w = W; surf.h = H; surf.stride = STRIDE;
    lume_raster_set_color(&surf, 0xFFFF);
}
static int px(int x, int y) { return buf[(size_t)y * STRIDE + x]; }
static int blue(int x, int y) { return px(x, y) & AA_BLUE_FULL; }
static int iabs(int v) { return v < 0 ? -v : v; }

static void report(const char *name, int ok, const char *why)
{
    if (ok) { printf("PASS %s\n", name); return; }
    printf("FAIL %s: %s\n", name, why);
    failures++;
}
#define REQUIRE(cond, msg) do { \
    if (!(cond)) { ok = 0; snprintf(why, sizeof(why), "%s", (msg)); } \
} while (0)

/* Count distinct radial integer bins carrying partial coverage in a 7x7
 * neighbourhood, restricted to one edge's distance window. */
static int ring_band_bins(int ex, int ey, double lo, double hi, int *partials)
{
    int bins[256] = {0}, nb = 0;
    *partials = 0;
    for (int dy = -AA_PATCH_R; dy <= AA_PATCH_R; dy++) {
        for (int dx = -AA_PATCH_R; dx <= AA_PATCH_R; dx++) {
            int x = ex + dx, y = ey + dy;
            if (x < 0 || x >= W || y < 0 || y >= H) continue;
            int v = blue(x, y);
            if (v <= 0 || v >= AA_BLUE_FULL) continue;
            double d = sqrt((double)(x - 128) * (x - 128) +
                            (double)(y - 128) * (y - 128));
            if (d <= lo || d >= hi) continue;
            (*partials)++;
            int bin = (int)d;
            if (!bins[bin]) { bins[bin] = 1; nb++; }
        }
    }
    return nb;
}

/* Distinct intermediate coverage levels in a square patch. */
static int patch_levels(int cx, int cy, int rad)
{
    int seen[AA_BLUE_FULL + 1] = {0}, n = 0;
    for (int y = cy - rad; y <= cy + rad; y++) {
        for (int x = cx - rad; x <= cx + rad; x++) {
            int v = blue(x, y);
            if (v > 0 && v < AA_BLUE_FULL && !seen[v]) { seen[v] = 1; n++; }
        }
    }
    return n;
}

static void draw_line(void) { lume_raster_line(&surf, 8, 8, 56, 56, 4); }
static void draw_ring(void) { lume_raster_ring(&surf, 128, 128, AA_RING_R, 6); }
static void draw_arc(void)
{
    lume_raster_arc(&surf, AA_CAP_CX, AA_CAP_CY, AA_CAP_R, 0, 90, 4);
}
static int same_twice(void (*draw)(void))
{
    bg_black(); draw(); memcpy(ref, buf, sizeof(buf));
    bg_black(); draw(); return memcmp(ref, buf, sizeof(buf)) == 0;
}

int main(void)
{
    /* Keep the header-only blit referenced under -Werror (same as canvas_aa). */
    (void)lume_raster_blit;

    /* 1. Exact 45-degree width=4 line: both edge flanks interpolated, no
     *    hard-step run, and the band shows bg + intermediate + fg colours. */
    bg_black();
    draw_line();
    {
        char why[192] = "";
        int ok = 1, maxrun[2] = {0, 0};
        int seen[AA_BLUE_FULL + 1] = {0}, ncolors = 0;
        for (int side = 0; side < 2; side++) {
            int run = 0, last = -1;
            for (int y = 10; y <= 54; y++) {
                int off = side ? AA_EDGE_OFFSET : -AA_EDGE_OFFSET;
                int v = blue(y + off, y);
                if (!seen[v]) { seen[v] = 1; ncolors++; }
                /* One column out is background: part of the band's palette. */
                int out = blue(y + off + (side ? 1 : -1), y);
                if (!seen[out]) { seen[out] = 1; ncolors++; }
                if (v <= 0 || v >= AA_BLUE_FULL) {
                    REQUIRE(0, "edge column is a hard 0/31 step");
                    REQUIRE(v >= AA_MID_LO && v <= AA_MID_HI,
                            "edge coverage outside the 45deg feather band");
                }
                int cls = (v == AA_BLUE_FULL) ? 1 : (v == 0) ? 0 : 2;
                if (cls == last && cls != 2) {
                    run++;
                    if (run > maxrun[side]) maxrun[side] = run;
                } else { run = 1; last = cls; }
            }
        }
        for (int y = 10; y <= 54; y++) {
            if (!seen[blue(y, y)]) { seen[blue(y, y)] = 1; ncolors++; }
        }
        REQUIRE(ncolors >= AA_BAND_COLORS_MIN,
                "edge band lacks a background/intermediate/foreground triplet");
        REQUIRE(maxrun[0] <= AA_MAX_HARD_RUN && maxrun[1] <= AA_MAX_HARD_RUN,
                "hard full/zero run at edge column exceeds the staircase limit");
        report("diag45 width=4: interpolated flanks, no hard-step run", ok, why);
    }

    /* 2. Generic slope: at least three distinct intermediate coverage levels.
     *    A near-45 companion is used because the exact-45 band quantises to a
     *    single level (see header comment); 27 levels were measured here. */
    bg_black();
    lume_raster_line(&surf, 8, 8, 56, 55, 4);
    {
        char why[192] = "";
        int ok = 1, seen[AA_BLUE_FULL + 1] = {0}, levels = 0;
        for (int y = 12; y <= 50; y++) {
            for (int d = -3; d <= 3; d++) {
                int v = blue(y + d, y);
                if (v > 0 && v < AA_BLUE_FULL && !seen[v]) { seen[v] = 1; levels++; }
            }
        }
        REQUIRE(levels >= AA_LEVELS_MIN, "sloped edge has too few AA levels");
        report("sloped edge: >=3 distinct intermediate levels", ok, why);
    }

    /* 3. Ring R=100 width=6: at 8 azimuths the radial ink boundaries stay
     *    within 1 px of the nominal inner/outer band edges. */
    bg_black();
    draw_ring();
    {
        char why[192] = "";
        int ok = 1;
        for (int a = 0; a < 360; a += 45) {
            double rad = a * 3.141592653589793 / 180.0;
            double co = cos(rad), si = sin(rad);
            int first = 999, last = -1;
            for (int k = 94; k <= 107; k++) {
                int x = 128 + (int)(k * co + 0.5);
                int y = 128 + (int)(k * si + 0.5);
                if (px(x, y) == 0) continue;
                if (k < first) first = k;
                if (k > last) last = k;
            }
            if (iabs(first - (AA_RING_R - AA_W6_HW)) > AA_RADIUS_TOL ||
                iabs(last - (AA_RING_R + AA_W6_HW)) > AA_RADIUS_TOL) {
                snprintf(why, sizeof(why), "azimuth %d ink [%d,%d] off nominal [%d,%d]",
                         a, first, last, AA_RING_R - AA_W6_HW, AA_RING_R + AA_W6_HW);
                ok = 0;
            }
        }
        report("ring R100 w6: 8-azimuth radii within 1px", ok, why);
    }

    /* 4. Ring transition band: both edges carry partial coverage at all 8
     *    azimuths, in 1..3 radial bins (1 px feather plus sampling slack). */
    {
        char why[192] = "";
        int ok = 1;
        for (int a = 0; a < 360; a += 45) {
            double rad = a * 3.141592653589793 / 180.0;
            double co = cos(rad), si = sin(rad);
            for (int edge = 0; edge < 2; edge++) {
                int r = edge ? AA_RING_R + AA_W6_HW : AA_RING_R - AA_W6_HW - 1;
                int ex = 128 + (int)(r * co + 0.5);
                int ey = 128 + (int)(r * si + 0.5);
                double lo, hi;
                if (edge) {
                    lo = AA_RING_R + AA_W6_HW - AA_DIST_SLACK;
                    hi = AA_RING_R + AA_W6_HW + AA_FEATHER_PX + AA_DIST_SLACK;
                } else {
                    lo = AA_RING_R - AA_W6_HW - AA_FEATHER_PX - AA_DIST_SLACK;
                    hi = AA_RING_R - AA_W6_HW + AA_DIST_SLACK;
                }
                int partials = 0;
                int bins = ring_band_bins(ex, ey, lo, hi, &partials);
                if (partials < AA_PATCH_PARTIAL_MIN ||
                    bins < AA_BAND_BINS_MIN || bins > AA_BAND_BINS_MAX) {
                    snprintf(why, sizeof(why),
                             "azimuth %d %s edge: partials=%d bins=%d",
                             a, edge ? "outer" : "inner", partials, bins);
                    ok = 0;
                }
            }
        }
        report("ring R100 w6: inner/outer transition 1..3px at 8 azimuths", ok, why);
    }

    /* 5. Ring gradient quality: many distinct intermediate levels overall. */
    {
        char why[192] = "";
        int ok = 1, seen[AA_BLUE_FULL + 1] = {0}, levels = 0;
        for (int y = 0; y < H; y++) {
            for (int x = 0; x < W; x++) {
                int v = blue(x, y);
                if (v > 0 && v < AA_BLUE_FULL && !seen[v]) { seen[v] = 1; levels++; }
            }
        }
        REQUIRE(levels >= AA_LEVELS_MIN, "ring has too few intermediate levels");
        report("ring R100 w6: >=3 distinct intermediate levels", ok, why);
    }

    /* 6. Arc end caps: both ends have a multi-level AA transition (not a hard
     *    cut) and ink stops by hw+1 past the endpoint. */
    bg_black();
    draw_arc();
    {
        char why[192] = "";
        int ok = 1;
        int sx = AA_CAP_CX + AA_CAP_R, sy = AA_CAP_CY;
        int ex = AA_CAP_CX, ey = AA_CAP_CY + AA_CAP_R;
        REQUIRE(patch_levels(sx, sy, AA_CAP_PATCH_R) >= AA_LEVELS_MIN,
                "start cap is a hard cut");
        REQUIRE(patch_levels(ex, ey, AA_CAP_PATCH_R) >= AA_LEVELS_MIN,
                "end cap is a hard cut");
        REQUIRE(blue(sx + AA_CAP_BEYOND, sy) == 0,
                "start cap ink exceeds hw+1");
        REQUIRE(blue(ex, ey + AA_CAP_BEYOND) == 0,
                "end cap ink exceeds hw+1");
        report("arc 90deg: both end caps AA, ink bounded at hw+1", ok, why);
    }

    /* 7. Angle normalisation: negative / over-360 starts describing the same
     *    sweep rasterise bit-identically (r48 semantics). */
    bg_black();
    lume_raster_arc(&surf, AA_CAP_CX, AA_CAP_CY, AA_CAP_R, 300, 60, 4);
    memcpy(ref, buf, sizeof(buf));
    {
        char why[192] = "";
        int ok = 1;
        const int pairs[][2] = {{300, 420}, {-60, 60}, {660, 420}, {-420, -660}};
        for (unsigned i = 0; i < sizeof(pairs) / sizeof(pairs[0]); i++) {
            bg_black();
            lume_raster_arc(&surf, AA_CAP_CX, AA_CAP_CY, AA_CAP_R,
                            pairs[i][0], pairs[i][1], 4);
            if (memcmp(ref, buf, sizeof(buf)) != 0) {
                snprintf(why, sizeof(why), "arc(300,60) differs from arc(%d,%d)",
                         pairs[i][0], pairs[i][1]);
                ok = 0;
            }
        }
        report("arc angle normalisation: negative/over-360 equivalent", ok, why);
    }

    /* 8. Full sweep uses the r47 ring fast path: bit-identical output. */
    bg_black();
    lume_raster_ring(&surf, AA_CAP_CX, AA_CAP_CY, AA_CAP_R, 4);
    memcpy(ref, buf, sizeof(buf));
    bg_black();
    lume_raster_arc(&surf, AA_CAP_CX, AA_CAP_CY, AA_CAP_R, 300, -300, 4);
    report("arc full sweep: bit-identical to ring fast path",
           memcmp(ref, buf, sizeof(buf)) == 0,
           "full-sweep arc differs from ring");

    /* 9. Degenerate width=1: feather may collapse, but the centreline stays
     *    continuously opaque (no dropped pixels). */
    bg_black();
    lume_raster_line(&surf, 8, 8, 56, 56, 1);
    {
        char why[192] = "";
        int ok = 1, broken = 0;
        for (int k = 8; k <= 56; k++) if (px(k, k) != 0xFFFF) broken++;
        REQUIRE(broken == 0, "width=1 centreline has gaps");
        report("width=1 line: centreline continuous", ok, why);
    }

    /* 10. width > 2R ring: hole closes, outer envelope bounded. */
    bg_black();
    lume_raster_ring(&surf, 128, 128, AA_DEGEN_R, AA_DEGEN_W);
    {
        char why[192] = "";
        int ok = 1;
        REQUIRE(px(128, 128) == 0xFFFF, "wide ring centre not filled");
        REQUIRE(px(128, 128 - (AA_DEGEN_R + AA_DEGEN_HW)) == 0xFFFF,
                "wide ring outer band not full");
        REQUIRE(px(128, 128 - (AA_DEGEN_R + AA_DEGEN_HW + 2)) == 0,
                "wide ring ink beyond the feather envelope");
        report("width>2R ring: hole closed, envelope bounded", ok, why);
    }

    /* 11. width > 2R arc: filled sector, still respects the angular gap. */
    bg_black();
    lume_raster_arc(&surf, 128, 128, AA_DEGEN_R, 0, 90, AA_DEGEN_W);
    {
        char why[192] = "";
        int ok = 1;
        REQUIRE(px(128, 128) == 0xFFFF, "wide arc centre not filled");
        REQUIRE(px(132, 132) == 0xFFFF, "wide arc 45deg sector not filled");
        REQUIRE(px(121, 128) == 0, "wide arc painted into the 180deg gap");
        report("width>2R arc: filled sector, gap preserved", ok, why);
    }

    /* 12. Determinism: identical inputs produce bit-identical buffers. */
    {
        char why[192] = "";
        int ok = 1;
        REQUIRE(same_twice(draw_line), "line output is not deterministic");
        REQUIRE(same_twice(draw_ring), "ring output is not deterministic");
        REQUIRE(same_twice(draw_arc), "arc output is not deterministic");
        report("determinism: line/ring/arc bit-identical", ok, why);
    }

    if (failures) {
        printf("%d CANVAS AA QUALITY GATE(S) FAILED\n", failures);
        return 1;
    }
    puts("ALL CANVAS AA QUALITY GATES PASSED");
    return 0;
}
