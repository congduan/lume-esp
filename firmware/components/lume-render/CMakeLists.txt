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
    # r311: opt the ON-only draw-list into the LVGL-exact 5/6/5 mask mix.
    # Defined only for CONFIG_LUME_RENDER_ENGINE builds; the OFF/LVGL bridge
    # compiles the legacy mix565 and remains byte-identical.
    target_compile_definitions(${COMPONENT_LIB} PRIVATE LUME_R311_LVGL_EXACT_MIX=1)
else()
    idf_component_register()
endif()
