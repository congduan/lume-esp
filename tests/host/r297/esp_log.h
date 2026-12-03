#pragma once
/* r297 host harness: logging is silent; message text is still asserted by the
 * harness where it matters (budget/rejection paths call the same macros). */
#define ESP_LOGE(tag, ...) ((void)(tag))
#define ESP_LOGW(tag, ...) ((void)(tag))
#define ESP_LOGI(tag, ...) ((void)(tag))
