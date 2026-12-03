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
if(NOT CONFIG_LUME_RENDER_ENGINE)
    idf_component_register()
    return()
endif()
idf_component_register(
    SRCS "lodepng.c" "tjpgd.c"
    INCLUDE_DIRS "include"
)
target_compile_definitions(${COMPONENT_LIB} PRIVATE LODEPNG_NO_COMPILE_DISK)
