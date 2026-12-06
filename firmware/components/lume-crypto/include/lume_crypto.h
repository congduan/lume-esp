#pragma once

#include "quickjs.h"

/* Register the lume.crypto namespace into the given `lume` object. */
void lume_crypto_register(JSContext *ctx, JSValue lume);

/* Release all active streaming digest contexts (called on JS runtime reset). */
void lume_crypto_digest_reset(void);

/* Register the lume.base64 namespace into the given `lume` object (r331). */
void lume_base64_register(JSContext *ctx, JSValue lume);
