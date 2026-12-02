# The selected board's directory (Kconfig choice LUME_BOARD -> LUME_BOARD_DIR)
# supplies lume_board_profile.h on the public include path. All board values
# are compile-time constants there; no runtime board-switching code is linked.
set(LUME_BOARD_SRCS "lume_board.c" "lume_pmic.c" "lume_display.c" "lume_touch.c")
# K4: the freestanding raw point helper is only linked for the optional render
# engine. The default LVGL build keeps the pre-K4 source list (0 B delta).
if(CONFIG_LUME_RENDER_ENGINE)
    list(APPEND LUME_BOARD_SRCS "lume_touch_raw.c")
endif()
idf_component_register(
    SRCS ${LUME_BOARD_SRCS}
    INCLUDE_DIRS "include" "${CMAKE_SOURCE_DIR}/boards/${CONFIG_LUME_BOARD_DIR}"
    # r176: one-way dependency -- this component registers into the HAL at
    # boot; lume-board-hal never includes or requires lume-board.
    REQUIRES lume-board-hal
    PRIV_REQUIRES driver esp_lcd esp_timer lvgl lume-ui-bridge lume-perf
)
