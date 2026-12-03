# The selected board's directory (Kconfig choice LUME_BOARD -> LUME_BOARD_DIR)
# supplies lume_board_profile.h on the public include path. All board values
# are compile-time constants there; no runtime board-switching code is linked.
# IDF gathers REQUIRES in a separate CMake script process without importing
# the selected sdkconfig. Read its ON flag here so early resolution sees the
# same renderer choice as source registration (including on a fresh build).
if(CMAKE_SCRIPT_MODE_FILE)
    idf_build_get_property(_lume_sdkconfig SDKCONFIG)
    if(EXISTS "${_lume_sdkconfig}")
        file(STRINGS "${_lume_sdkconfig}" _lume_renderer_enabled
             REGEX "^CONFIG_LUME_RENDER_ENGINE=y$")
        if(_lume_renderer_enabled)
            set(CONFIG_LUME_RENDER_ENGINE y)
        endif()
    endif()
endif()
set(LUME_BOARD_SRCS "lume_board.c" "lume_pmic.c")
set(LUME_BOARD_PRIV_REQUIRES driver esp_lcd esp_timer lume-ui-bridge lume-perf)
# K4: the freestanding raw point helper is only linked for the optional render
# engine. The default LVGL build keeps the pre-K4 source list (0 B delta).
if(CONFIG_LUME_RENDER_ENGINE)
    list(APPEND LUME_BOARD_SRCS "lume_display_render.c" "lume_touch_render.c" "lume_touch_raw.c")
else()
    list(APPEND LUME_BOARD_SRCS "lume_display.c" "lume_touch.c")
    list(APPEND LUME_BOARD_PRIV_REQUIRES lvgl)
endif()
idf_component_register(
    SRCS ${LUME_BOARD_SRCS}
    INCLUDE_DIRS "include" "${CMAKE_SOURCE_DIR}/boards/${CONFIG_LUME_BOARD_DIR}"
    # r176: one-way dependency -- this component registers into the HAL at
    # boot; lume-board-hal never includes or requires lume-board.
    REQUIRES lume-board-hal
    PRIV_REQUIRES ${LUME_BOARD_PRIV_REQUIRES}
)
