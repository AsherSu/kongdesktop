# Only trusted layout and animation code is linked. QuickJS runs in the restricted EXE.
find_program(KONG_CARGO cargo REQUIRED)
find_program(KONG_NODE node REQUIRED)
get_filename_component(repo "${CMAKE_CURRENT_SOURCE_DIR}/.." ABSOLUTE)
set(render "${repo}/kong-render")
set(sdk "${repo}/kong-plugin-sdk")
set(demo "${CMAKE_CURRENT_SOURCE_DIR}/apps/shell/plugins/widget-fixture")
set(host "${CMAKE_BINARY_DIR}/KongPluginHost.exe")
set(demo_header "${CMAKE_BINARY_DIR}/generated/bundled_widget_fixture.h")
set(scene_lib "${CMAKE_BINARY_DIR}/cargo/x86_64-pc-windows-msvc/release/kong_render.lib")
add_custom_command(
  OUTPUT "${host}" "${scene_lib}"
  COMMAND "${CMAKE_COMMAND}" -E env "RUSTFLAGS=-C target-feature=+crt-static" "${KONG_CARGO}" build --locked --release
          --target x86_64-pc-windows-msvc --target-dir "${CMAKE_BINARY_DIR}/cargo"
  COMMAND "${CMAKE_COMMAND}" -E copy "${CMAKE_BINARY_DIR}/cargo/x86_64-pc-windows-msvc/release/KongPluginHost.exe"
          "${host}"
  WORKING_DIRECTORY "${render}"
  DEPENDS "${render}/Cargo.lock"
          "${render}/Cargo.toml"
          "${render}/src/main.rs"
          "${render}/src/patch_wire.rs"
          "${render}/src/lib.rs"
          "${render}/src/fields.rs"
          "${render}/src/motion.rs"
          "${render}/src/retained.rs"
          "${render}/src/ffi.rs"
          "${render}/src/grid.rs"
          "${render}/src/gpu_scene.rs"
          "${render}/src/assets.rs"
          "${render}/src/canvas.rs"
          "${render}/src/effects.rs"
          "${render}/build.rs"
          "${render}/src/measure.rs"
          "${render}/src/measure.cpp"
          platform/windows/widget_ui/widget_canvas.h
          platform/windows/widget_ui/widget_text_layout.h
          platform/windows/widget_ui/ui_font.h
          "${sdk}/schema/contract.json"
  VERBATIM)
file(GLOB widget_sdk_sources CONFIGURE_DEPENDS "${sdk}/src/*.js" "${sdk}/src/*.mjs" "${sdk}/src/*.d.ts"
     "${sdk}/vendor/weaver/*" "${sdk}/schema/*.json")
list(FILTER widget_sdk_sources EXCLUDE REGEX "\\.test\\.mjs$")
add_custom_command(
  OUTPUT "${demo_header}"
  COMMAND "${KONG_NODE}" "${sdk}/cli.mjs" header "${demo}" "${demo_header}"
  DEPENDS "${demo}/manifest.json" "${demo}/widget.tsx" "${sdk}/cli.mjs" "${sdk}/package-lock.json" ${widget_sdk_sources}
  VERBATIM)
add_custom_target(kongdesktop-plugin-runtime DEPENDS "${host}" "${scene_lib}")
add_library(kongdesktop-system-media STATIC platform/windows/dynamic_island/system_media_session.cpp
                                            platform/windows/dynamic_island/player_position.cpp)
target_include_directories(kongdesktop-system-media PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
target_compile_definitions(kongdesktop-system-media PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX
                                                            _WIN32_WINNT=0x0A00 WINVER=0x0A00)
target_link_libraries(kongdesktop-system-media PRIVATE runtimeobject ole32 oleaut32 crypt32 uiautomationcore)
kongdesktop_enable_native_warnings(kongdesktop-system-media)
add_executable(KongGpuCompiler apps/gpu-compiler/main.cpp)
target_include_directories(KongGpuCompiler PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}")
target_link_libraries(KongGpuCompiler PRIVATE d3dcompiler)
add_library(kongdesktop-widget-plugins STATIC apps/shell/plugins/widget_host.cpp apps/shell/plugins/widget_catalog.cpp
                                              apps/shell/plugins/plugin_installer.cpp "${demo_header}")
add_dependencies(kongdesktop-widget-plugins kongdesktop-plugin-runtime KongGpuCompiler)
target_sources(
  kongdesktop-widget-plugins
  PRIVATE apps/shell/plugins/widget_web_scene.cpp apps/shell/plugins/embedded_widget_host.cpp
          apps/shell/plugins/plugin_instance_registry.cpp apps/shell/plugins/plugin_settings.cpp
          apps/shell/plugins/widget_media.cpp apps/shell/plugins/widget_docker.cpp)
target_include_directories(kongdesktop-widget-plugins SYSTEM
                           PRIVATE "${KONGDESKTOP_WEBVIEW2_PACKAGE}/build/native/include")
target_link_libraries(
  kongdesktop-widget-plugins PRIVATE kongdesktop-system-media windowscodecs ole32 dcomp shlwapi
                                     "${KONGDESKTOP_WEBVIEW2_PACKAGE}/build/native/x64/WebView2LoaderStatic.lib")
target_include_directories(kongdesktop-widget-plugins PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
target_compile_definitions(kongdesktop-widget-plugins PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX
                                                              _WIN32_WINNT=0x0A00 WINVER=0x0A00)
target_link_libraries(
  kongdesktop-widget-plugins
  PUBLIC kongdesktop-widget-window kongdesktop-platform-windows
  PRIVATE userenv comdlg32 "${scene_lib}" ws2_32 ntdll bcrypt crypt32 advapi32 psapi synchronization)
kongdesktop_enable_native_warnings(kongdesktop-widget-plugins)

# Older CMake and UTF-8 Ninja builds can disagree on the encoding of the localized /showIncludes prefix. Never mix
# different Package layouts.
if(MSVC AND CMAKE_GENERATOR MATCHES "Ninja")
  set_property(
    SOURCE apps/shell/desktop_application.cpp
           apps/shell/desktop_templates.cpp
           apps/shell/performance_session.cpp
           apps/shell/plugins/desktop_widgets.cpp
           apps/shell/plugins/embedded_widget_host.cpp
           apps/shell/plugins/plugin_installer.cpp
           apps/shell/plugins/plugin_instance_registry.cpp
           apps/shell/plugins/plugin_options.cpp
           apps/shell/plugins/plugin_settings.cpp
           apps/shell/plugins/widget_host.cpp
           apps/shell/plugins/widget_catalog.cpp
           apps/plugin-preview/main.cpp
           apps/plugin-preview/benchmark.cpp
    APPEND
    PROPERTY OBJECT_DEPENDS "${CMAKE_CURRENT_SOURCE_DIR}/apps/shell/plugins/widget_catalog.h")
endif()

add_executable(KongPluginPreview EXCLUDE_FROM_ALL apps/plugin-preview/main.cpp)
target_compile_definitions(KongPluginPreview PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX _WIN32_WINNT=0x0A00
                                                     WINVER=0x0A00)
target_link_libraries(KongPluginPreview PRIVATE kongdesktop-widget-plugins kongdesktop-performance-runtime ole32)
kongdesktop_enable_native_warnings(KongPluginPreview)

add_executable(KongPluginBenchmark EXCLUDE_FROM_ALL apps/plugin-preview/benchmark.cpp)
target_compile_definitions(KongPluginBenchmark PRIVATE UNICODE _UNICODE WIN32_LEAN_AND_MEAN NOMINMAX
                                                       _WIN32_WINNT=0x0A00 WINVER=0x0A00)
target_link_libraries(KongPluginBenchmark PRIVATE kongdesktop-widget-plugins kongdesktop-performance-runtime ole32
                                                  psapi dwmapi pdh)
kongdesktop_enable_native_warnings(KongPluginBenchmark)

add_custom_target(
  kongdesktop-widget-sdk
  COMMAND "${KONGDESKTOP_POWERSHELL}" -NoProfile -ExecutionPolicy Bypass -File "${sdk}/build-sdk-package.ps1" -HostPath
          "${host}"
  VERBATIM)
add_dependencies(kongdesktop-widget-sdk kongdesktop-plugin-runtime KongPluginPreview KongPluginBenchmark)

# Optional. Keep the wgpu dependency graph out of the desktop and script binaries.
add_custom_target(
  KongWidgetVello
  COMMAND "${KONG_CARGO}" build --release --locked --manifest-path "${render}/gpu/Cargo.toml" --target-dir
          "${CMAKE_BINARY_DIR}/vello"
  COMMAND "${CMAKE_COMMAND}" -E copy_if_different "${CMAKE_BINARY_DIR}/vello/release/kong_widget_vello.dll"
          "${CMAKE_BINARY_DIR}/kong_widget_vello.dll"
  VERBATIM)
