#pragma once

#include "quickjs.h"

/* Register the lume.crypto namespace into the given `lume` object. */
void lume_crypto_register(JSContext *ctx, JSValue lume);

/* Register the lume.base64 namespace into the given `lume` object (r331). */
void lume_base64_register(JSContext *ctx, JSValue lume);
