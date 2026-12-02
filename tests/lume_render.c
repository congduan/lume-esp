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
    return 0;
}
