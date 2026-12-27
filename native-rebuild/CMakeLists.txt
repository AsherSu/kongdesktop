cmake_minimum_required(VERSION 3.25)
project(Kongdesktop VERSION 1.0.0 LANGUAGES CXX)
set(KONGDESKTOP_RELEASE_BUILD 100)
if(NOT DEFINED KONGDESKTOP_BUILD_NO OR KONGDESKTOP_BUILD_NO LESS KONGDESKTOP_RELEASE_BUILD)
  set(KONGDESKTOP_BUILD_NO ${KONGDESKTOP_RELEASE_BUILD})
endif()
foreach(part IN ITEMS MAJOR MINOR PATCH)
  if(PROJECT_VERSION_${part} GREATER 65535)
    message(FATAL_ERROR "Windows version fields cannot exceed 65535")
  endif()
endforeach()
configure_file(core/product_version.h.in generated/core/product_version.h @ONLY)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

if(MSVC)
  # kong_render.lib includes C++ objects built with /MT by Cargo in every configuration.
  # Match their CRT and STL iterator ABI while keeping Debug symbols and /Od.
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded")
  add_compile_definitions(_CRT_SECURE_NO_WARNINGS)
endif()

include(CTest)
include(cmake/NativeWarnings.cmake)
include(cmake/WebView2Sdk.cmake)

include(cmake/Backend.cmake)
if(NOT KONGDESKTOP_BUILD_NO MATCHES "^[1-9][0-9]*$" OR KONGDESKTOP_BUILD_NO GREATER 2147483647)
  message(FATAL_ERROR "KONGDESKTOP_BUILD_NO must be a positive 32-bit integer")
endif()
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${backend_config}")
configure_file(core/service_endpoints.h.in generated/core/service_endpoints.h @ONLY)
include_directories("${CMAKE_CURRENT_BINARY_DIR}/generated")

# Only the public CDN origin is used by the client. Upload credentials stay on kong-server.
set(QINIU_PUBLIC_ORIGIN "$ENV{QINIU_PUBLIC_ORIGIN}" CACHE STRING "HTTPS origin of the public store CDN, without path")
string(REGEX REPLACE "/+$" "" QINIU_PUBLIC_ORIGIN "${QINIU_PUBLIC_ORIGIN}")
string(TOLOWER "${QINIU_PUBLIC_ORIGIN}" QINIU_PUBLIC_ORIGIN)
if(QINIU_PUBLIC_ORIGIN AND NOT QINIU_PUBLIC_ORIGIN MATCHES "^https://[A-Za-z0-9][A-Za-z0-9.-]*\\.[A-Za-z0-9-]+$")
  message(FATAL_ERROR "QINIU_PUBLIC_ORIGIN must be a public HTTPS origin, with no path or credentials")
endif()

set(KONGDESKTOP_SIGNED_TASKBAR_SOURCE "" CACHE PATH "Verified and signed taskbar payload prepared by the package script")
set(kongdesktop_taskbar_source "${CMAKE_CURRENT_SOURCE_DIR}/vendor/taskbar-runtime/2026.1")
if(KONGDESKTOP_SIGNED_TASKBAR_SOURCE)
  set(kongdesktop_taskbar_source "${KONGDESKTOP_SIGNED_TASKBAR_SOURCE}")
endif()

include(cmake/LayerCore.cmake)
include(cmake/LayerPlatform.cmake)
include(cmake/LayerSessions.cmake)
include(cmake/LayerApps.cmake)

add_subdirectory(tests/unit)

# Packaging consumes exact paths for a focused release probe set. Broader
# developer tests remain available through CTest and are not a release gate.
set(kongdesktop_acceptance_probe_targets
  kongdesktop-webview-page-window-test kongdesktop-organizer-icon-fixture kongdesktop-ui-integrity-test
  kongdesktop-application-settings-protocol-test
  kongdesktop-application-settings-file-test kongdesktop-application-settings-session-test
  kongdesktop-local-settings-file-store-test kongdesktop-desktop-hub-window-test
  kongdesktop-control-center-native-test kongdesktop-application-tray-menu-test
  kongdesktop-desktop-dock-settings-test kongdesktop-dock-context-menu-test
  kongdesktop-dock-interaction-test kongdesktop-dock-application-layer-test
  kongdesktop-organizer-drop-target-test kongdesktop-organizer-icons-test kongdesktop-organizer-session-test
  kongdesktop-desktop-icons-session-test kongdesktop-taskbar-runtime-test kongdesktop-taskbar-session-test
  kongdesktop-taskbar-payload-test kongdesktop-taskbar-frameworks-test
  kongdesktop-installer-shutdown-test kongdesktop-application-settings-installer-test
  kongdesktop-shell-activation-test)
set(kongdesktop_acceptance_probe_json "{\n")
set(kongdesktop_acceptance_probe_separator "")
foreach(probe IN LISTS kongdesktop_acceptance_probe_targets)
  string(APPEND kongdesktop_acceptance_probe_json
    "${kongdesktop_acceptance_probe_separator}  \"${probe}\": \"$<TARGET_FILE:${probe}>\"")
  set(kongdesktop_acceptance_probe_separator ",\n")
endforeach()
string(APPEND kongdesktop_acceptance_probe_json "\n}\n")
file(GENERATE OUTPUT "${CMAKE_BINARY_DIR}/acceptance-probes-$<CONFIG>.json"
  CONTENT "${kongdesktop_acceptance_probe_json}")
