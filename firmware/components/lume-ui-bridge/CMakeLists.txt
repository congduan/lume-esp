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
set(LUME_BRIDGE_SRCS "lume_ui_bridge.c")
set(LUME_BRIDGE_REQUIRES lvgl lume-perf lume-raycast esp_timer)
# K5: the option-on output layer consumes lume-render. Default OFF keeps the
# exact pre-K5 source list, requirements and link surface.
set(LUME_BRIDGE_PRIV_INCLUDES "")
if(CONFIG_LUME_RENDER_ENGINE)
    set(LUME_BRIDGE_SRCS "lume_ui_bridge_render.c" "lume_render_output.c")
    set(LUME_BRIDGE_REQUIRES lume-perf lume-raycast esp_timer lume-render)
    # IDF does not propagate lume-render's public include here (its K1 CMake
    # registers the include only inside its own gate); pin it explicitly so
    # the option-on translation unit sees the render headers.
    list(APPEND LUME_BRIDGE_PRIV_INCLUDES
        "../lume-render/lume-render-ext/include"
        "../lume-render/lume-render-ext/include/lume")
endif()
idf_component_register(
    SRCS ${LUME_BRIDGE_SRCS}
    INCLUDE_DIRS "include"
    PRIV_INCLUDE_DIRS ${LUME_BRIDGE_PRIV_INCLUDES}
    REQUIRES ${LUME_BRIDGE_REQUIRES}
    PRIV_REQUIRES lume-engine   # r4 P2: lume_engine_notify_removed() on remove
)
if(CONFIG_LUME_RENDER_ENGINE)
    # IDF's component solver drops the lume-render edge (lume-render's K1 CMake
    # references this component's headers). Link its archive explicitly; the
    # public include is pinned above. Default builds never run this branch.
    idf_component_get_property(LUME_RENDER_LIB lume-render COMPONENT_LIB)
    target_link_libraries(${COMPONENT_LIB} PUBLIC ${LUME_RENDER_LIB})
endif()
