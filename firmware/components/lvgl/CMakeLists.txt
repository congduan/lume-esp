# LVGL v9.3.0 as ESP-IDF component (hidden render backend)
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
# K7 r290: when the self-developed renderer is enabled, do not compile or export
# LVGL at all (0 B Flash / 0 B RAM contribution). Default OFF keeps LVGL intact.
if(CONFIG_LUME_RENDER_ENGINE)
    idf_component_register()
    return()
endif()

file(GLOB_RECURSE LVGL_SOURCES ${CMAKE_CURRENT_LIST_DIR}/src/*.c)

idf_component_register(
    SRCS ${LVGL_SOURCES}
    INCLUDE_DIRS "." "${CMAKE_CURRENT_LIST_DIR}"
    PRIV_INCLUDE_DIRS "."
)

# lv_conf.h resolution: LV_CONF_PATH points at our component-root config
target_compile_definitions(${COMPONENT_LIB} PUBLIC
    LV_CONF_PATH="${CMAKE_CURRENT_LIST_DIR}/lv_conf.h"
    LV_CONF_SKIP=1
)
target_compile_options(${COMPONENT_LIB} PRIVATE -Wno-unused-function -Wno-type-limits)
