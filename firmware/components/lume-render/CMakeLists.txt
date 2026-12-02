if(CONFIG_LUME_RENDER_ENGINE)
    idf_component_register(SRCS "lume_render.c" INCLUDE_DIRS "include"
        PRIV_INCLUDE_DIRS "../lume-ui-bridge/include")
else()
    idf_component_register()
endif()
