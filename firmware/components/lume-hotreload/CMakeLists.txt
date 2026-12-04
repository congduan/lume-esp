# lume-hotreload: JS app push channels (USB Serial/JTAG M1 + WiFi TCP OTA r26).
# lume_frame.c is portable C (no RTOS/ESP deps); both transports feed it.
# Dependency direction (one-way, no cycle):
#   lume-hotreload -> lume-engine (reload chain), lume-net (WiFi gate),
#                     lume-board (SHOT screen capture), esp_driver_usb_serial_jtag (USB),
#                     nvs_flash (token), lwip (TCP sockets),
#                     esp_hw_support (esp_fill_random), mbedtls (base64 reply lines).
# The engine reaches otaStatus via a registered function pointer, NOT a link
# dependency, so lume-engine does NOT need lume-hotreload in REQUIRES.
set(hotreload_src "lume_hotreload.c" "lume_frame.c" "lume_cmd.c")
set(hotreload_deps lume-engine lume-net lume-board lume-storage joltwallet__littlefs esp_driver_usb_serial_jtag nvs_flash lwip esp_hw_support mbedtls)
if(CONFIG_LUME_OTA_FW)
    list(APPEND hotreload_src "lume_ota_fw.c" "lume_ota_fw_esp.c")
    list(APPEND hotreload_deps app_update)
endif()
idf_component_register(
    SRCS ${hotreload_src}
    INCLUDE_DIRS "include"
    REQUIRES ${hotreload_deps}
)
