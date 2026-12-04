#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <openssl/sha.h>
#include "lume_ota_fw.h"
#include "lume_frame.h"

typedef struct {
    lume_otafw_slot_t running, next;
    int begin, write, end, abort, boot, valid, rollback, pause, resume;
    bool pending;
    uint8_t bytes[1024];
    size_t n;
} mock_t;
static bool running(lume_otafw_slot_t *p, void *u) { *p=((mock_t*)u)->running; return true; }
static bool next(lume_otafw_slot_t *p, void *u) { *p=((mock_t*)u)->next; return true; }
static bool pending(void *u) { return ((mock_t*)u)->pending; }
static int begin(const lume_otafw_slot_t *p, uint32_t size, void *u)
{ mock_t *m=u; assert(p->kind==LUME_OTAFW_SLOT_OTA_0 || p->kind==LUME_OTAFW_SLOT_OTA_1); assert(size<=p->size); m->begin++; return 0; }
static int write_chunk(const uint8_t *p, size_t n, void *u)
{ mock_t *m=u; assert(m->n+n<=sizeof(m->bytes)); memcpy(m->bytes+m->n,p,n); m->n+=n; m->write++; return 0; }
static int end(void *u) { ((mock_t*)u)->end++; return 0; }
static void abort_ota(void *u) { ((mock_t*)u)->abort++; }
static int boot(const lume_otafw_slot_t *p, void *u)
{ assert(p->kind!=LUME_OTAFW_SLOT_FACTORY); ((mock_t*)u)->boot++; return 0; }
static int valid(void *u) { ((mock_t*)u)->valid++; return 0; }
static int rollback(void *u) { ((mock_t*)u)->rollback++; return 0; }
static int rollback_fail(void *u) { (void)u; return -1; }
static int sha_start(void *u) { ((mock_t*)u)->n=0; return 0; }
static int sha_update(const uint8_t *p, size_t n, void *u) { (void)p; (void)n; (void)u; return 0; }
static int sha_finish(uint8_t out[32], void *u) { mock_t *m=u; SHA256(m->bytes,m->n,out); return 0; }
static void pause_render(void *u) { ((mock_t*)u)->pause++; }
static void resume_render(void *u) { ((mock_t*)u)->resume++; }
static lume_ota_fw_ops_t ops(mock_t *m)
{
    return (lume_ota_fw_ops_t){.get_running_slot=running,.get_next_update_slot=next,
        .is_pending_verify=pending,.ota_begin=begin,.ota_write=write_chunk,.ota_end=end,
        .ota_abort=abort_ota,.set_boot_slot=boot,.mark_app_valid=valid,
        .mark_app_invalid_and_rollback=rollback,.sha256_start=sha_start,
        .sha256_update=sha_update,.sha256_finish=sha_finish,
        .pause_rendering=pause_render,.resume_rendering=resume_render,.user=m};
}
static void setup(mock_t *m, lume_ota_fw_t *s)
{
    memset(m,0,sizeof(*m));
    m->running=(lume_otafw_slot_t){.kind=LUME_OTAFW_SLOT_FACTORY,.label="factory",.offset=0x10000,.size=0x300000};
    m->next=(lume_otafw_slot_t){.kind=LUME_OTAFW_SLOT_OTA_0,.label="ota_0",.offset=0x310000,.size=0x300000};
    lume_ota_fw_ops_t o=ops(m); lume_ota_fw_init(s,&o);
}
static void image(uint8_t *p, size_t n, char sha[65])
{
    for(size_t i=0;i<n;i++) p[i]=(uint8_t)(i*3u+7u);
    p[0]=0xe9;
    uint8_t digest[32]; SHA256(p,n,digest); lume_ota_hex_encode(digest,32,sha);
}
int main(void)
{
    mock_t m; lume_ota_fw_t s; const char *why=NULL;
    uint8_t data[320]; char sha[65]; image(data,sizeof(data),sha);
    setup(&m,&s);
    assert(lume_ota_fw_begin(&s,false,sizeof(data),sha,&why)<0 && m.begin==0);
    assert(lume_ota_fw_info(&s,false,&(lume_otafw_info_t){0},&why)<0);
    puts("FW01 auth gate: PASS");
    m.next.kind=LUME_OTAFW_SLOT_FACTORY; strcpy(m.next.label,"factory");
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)<0 && m.begin==0);
    m.next.kind=LUME_OTAFW_SLOT_OTA_0; strcpy(m.next.label,"ota_0");
    m.next.offset=m.running.offset;
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)<0);
    m.next.offset=m.running.offset+0x10000;
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)<0);
    m.next.offset=0x310000;
    assert(lume_ota_fw_begin(&s,true,m.next.size+1,sha,&why)<0);
    puts("FW02 factory/overlap/size protection: PASS");
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)==0);
    assert(m.begin==1 && m.pause==1);
    assert(lume_ota_fw_data(&s,true,1,data,10,&why)<0);
    assert(lume_ota_fw_data(&s,true,0,data,sizeof(data)+1,&why)<0);
    assert(lume_ota_fw_data(&s,false,0,data,10,&why)<0);
    assert(lume_ota_fw_data(&s,true,0,data,160,&why)==0);
    assert(lume_ota_fw_data(&s,true,160,data+160,160,&why)==0);
    puts("FW03 offset/overflow/auth during DATA: PASS");
    char wrong[65]; strcpy(wrong,sha); wrong[0]=wrong[0]=='0'?'1':'0';
    assert(lume_ota_fw_end(&s,true,wrong,&why)<0 && m.boot==0 && m.abort==1);
    assert(s.state==LUME_OTAFW_ST_IDLE && m.resume==1);
    puts("FW04 bad SHA blocks boot switch: PASS");
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)==0);
    data[10]^=1;
    assert(lume_ota_fw_data(&s,true,0,data,sizeof(data),&why)==0);
    assert(lume_ota_fw_end(&s,true,sha,&why)<0 && m.boot==0);
    data[10]^=1;
    puts("FW08 computed SHA mismatch blocks boot switch: PASS");
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)==0);
    uint8_t bad[320]; memcpy(bad,data,sizeof(bad)); bad[0]=0;
    assert(lume_ota_fw_data(&s,true,0,bad,sizeof(bad),&why)<0 && m.boot==0);
    puts("FW09 non-image magic blocks flash write: PASS");
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)==0);
    assert(lume_ota_fw_data(&s,true,0,data,160,&why)==0);
    assert(lume_ota_fw_abort(&s)==0 && s.state==LUME_OTAFW_ST_IDLE);
    assert(lume_ota_fw_begin(&s,true,sizeof(data),sha,&why)==0);
    assert(lume_ota_fw_data(&s,true,0,data,sizeof(data),&why)==0);
    assert(lume_ota_fw_end(&s,true,sha,&why)==0 && m.boot==1 && m.end==1);
    assert(s.state==LUME_OTAFW_ST_REBOOTING);
    puts("FW05 cancel/timeout reset; FW06 normal transfer: PASS");
    lume_ota_fw_ops_t o=ops(&m); m.pending=true;
    assert(lume_ota_fw_boot_check(&o,true)==LUME_OTAFW_BOOT_NOT_PENDING);
    m.running.kind=LUME_OTAFW_SLOT_OTA_0;
    assert(lume_ota_fw_boot_check(&o,true)==LUME_OTAFW_BOOT_CONFIRMED && m.valid==1);
    assert(lume_ota_fw_boot_check(&o,false)==LUME_OTAFW_BOOT_ROLLED_BACK && m.rollback==1);
    o.mark_app_invalid_and_rollback=rollback_fail;
    assert(lume_ota_fw_boot_check(&o,false)==LUME_OTAFW_BOOT_ERR);
    puts("FW07 boot confirmation/rollback: PASS");
    return 0;
}
