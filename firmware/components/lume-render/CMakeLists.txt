if(CONFIG_LUME_RENDER_ENGINE)
    idf_component_register(SRCS "lume_render.c" "lume_render_text.c"
        "lume_render_font.c" "lume_render_fonts.c" "lume_render_layout.c"
        "lume_render_hit.c"
        INCLUDE_DIRS "include"
        PRIV_INCLUDE_DIRS "../lume-ui-bridge/include")
else()
    idf_component_register()
endif()
