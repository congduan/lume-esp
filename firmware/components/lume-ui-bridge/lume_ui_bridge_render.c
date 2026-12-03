/* Queue A adapter for the Lume renderer. The LVGL adapter remains in
 * lume_ui_bridge.c and is compiled only in fallback builds. */
#include <stdlib.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "lume_ui_bridge.h"
#include "lume_render_output.h"
#include "lume_perf.h"
#include "lume_wake_edge.h"

_Static_assert(sizeof(lume_ui_msg_t) <= 128, "UI queue record size budget");
#define UI_QUEUE_LEN 384
#define LUME_POST_MAX_ATTEMPTS 8
#define UI_BACKPRESSURE_DROP_MAX 64
#define UI_BACKPRESSURE_HOLD_MAX 16

static const char *TAG = "lume-ui-bridge";
static QueueHandle_t s_ui_queue;
static bool s_queue_high_water_logged;
static void (*s_wake_cb)(void);
static lume_wake_edge_t s_wake_edge;
static lume_press_sink_fn s_press_sink;
static lume_scroll_sink_fn s_scroll_sink;
static lume_gesture_sink_fn s_gesture_sink;

void lume_ui_bridge_set_transition_sink(lume_transition_sink_fn fn)
{
    lume_render_output_set_transition_sink(fn);
}
void lume_ui_bridge_set_anim_sink(lume_anim_sink_fn fn)
{
    lume_render_output_set_anim_sink(fn);
}
void lume_ui_bridge_set_press_sink(lume_press_sink_fn fn)
{
    s_press_sink = fn;
    lume_render_output_set_sinks(s_press_sink, s_gesture_sink, s_scroll_sink);
}
void lume_ui_bridge_set_scroll_sink(lume_scroll_sink_fn fn)
{
    s_scroll_sink = fn;
    lume_render_output_set_sinks(s_press_sink, s_gesture_sink, s_scroll_sink);
}
void lume_ui_bridge_set_gesture_sink(lume_gesture_sink_fn fn)
{
    s_gesture_sink = fn;
    lume_render_output_set_sinks(s_press_sink, s_gesture_sink, s_scroll_sink);
}
void lume_ui_bridge_set_wake_cb(void (*fn)(void)) { s_wake_cb = fn; }

void lume_ui_bridge_init(void)
{
    if (s_ui_queue) return;
    s_ui_queue = xQueueCreate(UI_QUEUE_LEN, sizeof(lume_ui_msg_t));
    if (!s_ui_queue) { ESP_LOGE(TAG, "init: ui queue create failed (OOM)"); abort(); }
    s_queue_high_water_logged = false;
    lume_wake_edge_init(&s_wake_edge);
    lume_render_output_init();
    ESP_LOGI(TAG, "init: queue=%u msgs, on-demand event-driven render loop", UI_QUEUE_LEN);
}

void lume_ui_bridge_drain(void)
{
#if CONFIG_LUME_PERF_PROFILE
    int64_t drain_start = lume_perf_now();
#endif
    lume_ui_msg_t m;
    lume_wake_edge_on_drain_begin(&s_wake_edge);
    while (s_ui_queue && xQueueReceive(s_ui_queue, &m, 0) == pdTRUE) {
        if (m.text_len > LUME_TEXT_LIMIT ||
            (!m.text_heap && m.text_len >= LUME_TEXT_MAX)) {
            ESP_LOGE(TAG, "drain: invalid text length %u", (unsigned)m.text_len);
            heap_caps_free(m.text_heap);
            /* No apply() ran, so every owned payload is still ours to free. */
            if (m.op == LUME_OP_CANVAS_BATCH || m.op == LUME_OP_IMAGE_SOURCE ||
                m.op == LUME_OP_CANVAS_PATH_DEFINE || m.op == LUME_OP_CANVAS_SPRITE_DEFINE)
                heap_caps_free(m.image_pixels);
            else if (m.op == LUME_OP_RAYCAST_RENDER) free(m.image_pixels);
            continue;
        }
        if (m.text_heap) m.text_heap[m.text_len] = '\0';
        else m.text[m.text_len] = '\0';
        bool consumed = false;
        if (m.op == LUME_OP_RAYCAST_BARRIER) {
            if (m.image_pixels) xSemaphoreGive((SemaphoreHandle_t)m.image_pixels);
        } else {
            consumed = lume_render_output_apply(&m);
        }
        heap_caps_free(m.text_heap);
        /* r297: a consumed IMAGE_SOURCE / SPRITE_DEFINE payload is owned by the
         * output layer now; everything else keeps the pre-existing free path. */
        if (m.op == LUME_OP_CANVAS_BATCH || m.op == LUME_OP_IMAGE_SOURCE ||
            m.op == LUME_OP_CANVAS_PATH_DEFINE || m.op == LUME_OP_CANVAS_SPRITE_DEFINE) {
            if (!consumed) heap_caps_free(m.image_pixels);
        } else if (m.op == LUME_OP_RAYCAST_RENDER) free(m.image_pixels);
    }
    lume_render_output_commit();
#if CONFIG_LUME_PERF_PROFILE
    lume_perf_add(LUME_PERF_DRAIN, lume_perf_now() - drain_start);
#endif
}

int lume_ui_bridge_post(const lume_ui_msg_t *msg)
{
    if (!s_ui_queue) return -1;
    for (int attempt = 0; attempt < LUME_POST_MAX_ATTEMPTS; attempt++) {
        if (xQueueSend(s_ui_queue, msg, pdMS_TO_TICKS(2)) == pdTRUE) {
            if (s_wake_cb && lume_wake_edge_on_post(&s_wake_edge)) s_wake_cb();
            return 0;
        }
    }
    if (msg->op == LUME_OP_CANVAS_DRAW || msg->op == LUME_OP_CANVAS_INVALIDATE ||
        msg->op == LUME_OP_CANVAS_BATCH) {
        int dropped = 0, held_n = 0;
        lume_ui_msg_t head;
        lume_ui_msg_t held[UI_BACKPRESSURE_HOLD_MAX];
        for (int i = 0; i < UI_BACKPRESSURE_DROP_MAX &&
                        xQueueReceive(s_ui_queue, &head, 0) == pdTRUE; i++) {
            bool stale = (head.op == LUME_OP_CANVAS_DRAW ||
                          head.op == LUME_OP_CANVAS_INVALIDATE ||
                          head.op == LUME_OP_CANVAS_BATCH) &&
                         head.node_id == msg->node_id;
            if (!stale) {
                if (held_n == UI_BACKPRESSURE_HOLD_MAX) {
                    xQueueSendToFront(s_ui_queue, &head, 0);
                    break;
                }
                held[held_n++] = head;
                continue;
            }
            if (head.text_heap) heap_caps_free(head.text_heap);
            if (head.op == LUME_OP_CANVAS_BATCH) heap_caps_free(head.image_pixels);
            dropped++;
        }
        for (int j = held_n - 1; j >= 0; j--) xQueueSendToFront(s_ui_queue, &held[j], 0);
        if (dropped > 0 && xQueueSend(s_ui_queue, msg, 0) == pdTRUE) {
            if (s_wake_cb && lume_wake_edge_on_post(&s_wake_edge)) s_wake_cb();
            if (!s_queue_high_water_logged) {
                s_queue_high_water_logged = true;
                ESP_LOGW(TAG, "ui queue high-water: dropped %d stale canvas draws (node=%u); backpressure active",
                         dropped, (unsigned)msg->node_id);
            }
            return 0;
        }
    }
    ESP_LOGE(TAG, "post: ui queue full after %d attempts (op=%u id=%u); JS/UI state may diverge (M1 log-only, resync in M3)",
             LUME_POST_MAX_ATTEMPTS, (unsigned)msg->op, (unsigned)msg->node_id);
    return -1;
}
