/* Host prototype: cc -std=c11 -O2 -Wall -Wextra -Werror
 * -I firmware/components/lume-render/include
 * -I firmware/components/lume-ui-bridge/include
 * tests/lume_render.c firmware/components/lume-render/{lume_render,lume_render_text,lume_render_font,lume_render_fonts}.c
 * -o /tmp/lume_render
 */
#include "lume_render.h"
#include "lume_raster.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#define W 64
#define H 64
#define S 68
static uint16_t got[S * H], ref[S * H];

static void direct(lume_draw_cmd_t c)
{
    lume_raster_surf_t s = {.px=ref, .w=W, .h=H, .stride=S};
    lume_raster_set_color(&s, c.color);
    if (c.kind == LUME_DRAW_RECT) lume_raster_fill_rect(&s,c.x,c.y,c.w,c.h);
    if (c.kind == LUME_DRAW_ROUNDED_RECT)
        lume_raster_fill_rounded_rect(&s,c.x,c.y,c.w,c.h,c.radius);
    if (c.kind == LUME_DRAW_ARC)
        lume_raster_arc(&s,c.x,c.y,c.w,c.from_deg,c.to_deg,c.h);
}

int main(void)
{
    (void)lume_raster_line;
    (void)lume_raster_blit;
    lume_draw_cmd_t cmds[200];
    lume_draw_list_t list;
    lume_render_init(&list, cmds, 200);
    for (int i=0;i<S*H;i++) got[i]=ref[i]=0x1357;
    lume_draw_cmd_t a={.kind=LUME_DRAW_RECT,.x=-3,.y=2,.w=12,.h=9,.color=0xffff};
    lume_draw_cmd_t b={.kind=LUME_DRAW_ROUNDED_RECT,.x=45,.y=49,.w=24,.h=20,.radius=7,.color=0xf800};
    lume_draw_cmd_t c={.kind=LUME_DRAW_ARC,.x=31,.y=30,.w=17,.h=4,.from_deg=30,.to_deg=280,.color=0x07e0};
    assert(lume_render_push(&list,a)==0 && lume_render_push(&list,b)==0 && lume_render_push(&list,c)==0);
    direct(a); direct(b); direct(c);
    lume_render_execute(&list,got,W,H,S);
    assert(memcmp(got,ref,sizeof(got))==0);
    assert(list.dirty.valid && list.dirty.x0==0 && list.dirty.y0==2 &&
           list.dirty.x1==W && list.dirty.y1==H);
    puts("PASS rect/rounded/arc pixel-identical to direct raster, stride intact, dirty union clipped");
    for (int i=0;i<100;i++) {
        cmds[i]=(lume_draw_cmd_t){.kind=LUME_DRAW_RECT,.x=i%50,.y=i%40,.w=10,.h=8,.color=0xffff};
        cmds[100+i]=(lume_draw_cmd_t){.kind=LUME_DRAW_ARC,.x=32,.y=32,.w=8+i%15,.h=2,
            .from_deg=0,.to_deg=180,.color=0x07e0};
    }
    list.count=200;
    clock_t start=clock();
    for (int n=0;n<100;n++) lume_render_execute(&list,got,W,H,S);
    double ms=1000.0*(clock()-start)/CLOCKS_PER_SEC;
    printf("BENCH 100 rect + 100 arc x100: %.3f ms, %.1f ops/ms (host CPU)\n",
           ms,ms>0?20000.0/ms:0.0);
    assert(lume_render_push(&list,a)==-1);
    puts("PASS fixed-capacity overflow rejected");

    /* K6: clipped execution bit-for-bit equivalence across rect, rounded rect,
     * arc (incl. inner-hole cull), text, and image blit. */
    {
        static uint16_t img[32 * 24];
        for (int i = 0; i < 32 * 24; i++) img[i] = (uint16_t)(0x1000u + (i * 37u));
        lume_draw_cmd_t scene[8];
        lume_draw_list_t slist;
        lume_render_init(&slist, scene, 8);
        assert(lume_render_push(&slist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_RECT, .x=0, .y=0, .w=W, .h=H, .color=0x0841}) == 0);
        assert(lume_render_push(&slist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_ROUNDED_RECT, .x=4, .y=6, .w=56, .h=52, .radius=10, .color=0x1925}) == 0);
        assert(lume_render_push(&slist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_IMAGE, .x=16, .y=18, .w=32, .h=24, .pixels=img, .src_w=32, .src_h=24}) == 0);
        assert(lume_render_push(&slist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_ARC, .x=32, .y=32, .w=26, .h=5, .from_deg=135, .to_deg=45, .color=0x3693}) == 0);
        assert(lume_render_push(&slist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_TEXT, .x=8, .y=22, .w=48, .h=20, .color=0xFFFF,
            .utf8="LUME", .font=&lume_font_14, .text_mode=LUME_TEXT_CLIP,
            .text_align=LUME_TEXT_CENTER}) == 0);

        for (int i = 0; i < S * H; i++) ref[i] = got[i] = 0x5A5A;
        lume_render_execute(&slist, ref, W, H, S);

        /* Render the identical draw list in disjoint 16x16 tiles. */
        for (int ty = 0; ty < H; ty += 16) {
            for (int tx = 0; tx < W; tx += 16) {
                lume_render_dirty_t tile = {tx, ty, tx + 16, ty + 16, 1};
                lume_render_execute_clipped(&slist, got, W, H, S, &tile);
                assert(!slist.dirty.valid ||
                       (slist.dirty.x0 >= tx && slist.dirty.y0 >= ty &&
                        slist.dirty.x1 <= tx + 16 && slist.dirty.y1 <= ty + 16));
            }
        }
        assert(memcmp(got, ref, sizeof(got)) == 0);

        /* Inner-hole arc cull: clip strictly inside r_in-2 must skip arc. */
        lume_draw_cmd_t only_arc[1] = {{
            .kind=LUME_DRAW_ARC, .x=32, .y=32, .w=26, .h=5,
            .from_deg=135, .to_deg=45, .color=0xF800
        }};
        lume_draw_list_t alist;
        lume_render_init(&alist, only_arc, 1);
        alist.count = 1;
        lume_render_dirty_t hole = {24, 24, 40, 40, 1};
        lume_render_execute_clipped(&alist, got, W, H, S, &hole);
        assert(!alist.dirty.valid);
        assert(memcmp(got, ref, sizeof(got)) == 0);
        puts("PASS clipped tiled render bit-identical to full-frame, arc inner-hole cull exact");
    }

    /* K6 host M3-style microbenchmark: speedometer-like 480x480 scene,
     * full-frame execute vs 120x90 dirty-rect clipped execute. */
    {
        static uint16_t fb_full[480 * 480], fb_dirty[480 * 480], dial[432 * 344];
        memset(dial, 0x12, sizeof(dial));
        lume_draw_cmd_t cmds480[16];
        lume_draw_list_t dlist;
        lume_render_init(&dlist, cmds480, 16);
        assert(lume_render_push(&dlist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_RECT, .x=0, .y=0, .w=480, .h=480, .color=0x08A4}) == 0);
        assert(lume_render_push(&dlist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_IMAGE, .x=24, .y=64, .w=432, .h=344,
            .pixels=dial, .src_w=432, .src_h=344}) == 0);
        assert(lume_render_push(&dlist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_ARC, .x=240, .y=242, .w=158, .h=5,
            .from_deg=135, .to_deg=270, .color=0x3693}) == 0);
        assert(lume_render_push(&dlist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_ARC, .x=240, .y=242, .w=158, .h=5,
            .from_deg=270, .to_deg=345, .color=0xFD80}) == 0);
        assert(lume_render_push(&dlist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_ARC, .x=240, .y=242, .w=158, .h=5,
            .from_deg=345, .to_deg=45, .color=0xFB4F}) == 0);
        assert(lume_render_push(&dlist, (lume_draw_cmd_t){
            .kind=LUME_DRAW_TEXT, .x=180, .y=20, .w=120, .h=24, .color=0xFFFF,
            .utf8="SPEED", .font=&lume_font_20, .text_mode=LUME_TEXT_CLIP,
            .text_align=LUME_TEXT_CENTER}) == 0);
        lume_render_dirty_t needle = {180, 190, 300, 280, 1};
        lume_render_execute(&dlist, fb_full, 480, 480, 480);
        memcpy(fb_dirty, fb_full, sizeof(fb_full));
        lume_render_execute_clipped(&dlist, fb_dirty, 480, 480, 480, &needle);
        assert(memcmp(fb_dirty, fb_full, sizeof(fb_full)) == 0);

        clock_t t0 = clock();
        for (int n = 0; n < 40; n++) lume_render_execute(&dlist, fb_full, 480, 480, 480);
        double full_ms = 1000.0 * (clock() - t0) / CLOCKS_PER_SEC / 40.0;
        clock_t t1 = clock();
        for (int n = 0; n < 400; n++)
            lume_render_execute_clipped(&dlist, fb_dirty, 480, 480, 480, &needle);
        double dirty_ms = 1000.0 * (clock() - t1) / CLOCKS_PER_SEC / 400.0;
        printf("BENCH host 480x480 speedometer-like: full=%.3f ms/frame, dirty(120x90)=%.4f ms/frame (%.1fx faster)\n",
               full_ms, dirty_ms, dirty_ms > 0 ? full_ms / dirty_ms : 0.0);
    }
    return 0;
}
