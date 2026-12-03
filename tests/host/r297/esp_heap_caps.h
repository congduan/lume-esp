#pragma once
/* r297 host harness: minimal heap_caps surface used by lume_render_output.c. */
#include <stddef.h>
#include <stdint.h>
#define MALLOC_CAP_SPIRAM (1u << 11)
void *heap_caps_malloc(size_t size, uint32_t caps);
void heap_caps_free(void *ptr);
size_t heap_caps_get_free_size(uint32_t caps);
