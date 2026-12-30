find_program(KONGDESKTOP_ARCHITECTURE_NODE NAMES node node.exe)
if(KONGDESKTOP_ARCHITECTURE_NODE)
  add_test(NAME kongdesktop-source-boundaries-test
           COMMAND "${KONGDESKTOP_ARCHITECTURE_NODE}" "${PROJECT_SOURCE_DIR}/tests/scripts/source-boundaries-test.mjs")
  set_tests_properties(kongdesktop-source-boundaries-test PROPERTIES TIMEOUT 15 LABELS "isolated;architecture")
  add_test(NAME kongdesktop-launcher-forward-test
           COMMAND "${KONGDESKTOP_ARCHITECTURE_NODE}" "${PROJECT_SOURCE_DIR}/tests/scripts/launcher-test.mjs"
                   "$<TARGET_FILE:KongdesktopLauncher>")
  add_test(NAME kongdesktop-page-ranges-test COMMAND "${KONGDESKTOP_ARCHITECTURE_NODE}"
                                                     "${PROJECT_SOURCE_DIR}/tools/generate-page-ranges.mjs" --check)
endif()
