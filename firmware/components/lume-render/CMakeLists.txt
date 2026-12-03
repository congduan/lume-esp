if(CONFIG_LUME_RENDER_ENGINE)
    set(LUME_RENDER_EXT "${CMAKE_CURRENT_LIST_DIR}/lume-render-ext")
    idf_component_register(
        SRCS
            "${LUME_RENDER_EXT}/src/lume_render.c"
            "${LUME_RENDER_EXT}/src/lume_render_text.c"
            "${LUME_RENDER_EXT}/src/lume_render_font.c"
            "${LUME_RENDER_EXT}/src/lume_render_fonts.c"
            "${LUME_RENDER_EXT}/src/lume_render_layout.c"
            "${LUME_RENDER_EXT}/src/lume_render_hit.c"
        INCLUDE_DIRS
            "${LUME_RENDER_EXT}/include"
            "${LUME_RENDER_EXT}/include/lume"
    )
else()
    idf_component_register()
endif()
