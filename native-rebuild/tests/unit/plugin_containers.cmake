# Compile the actual authoring examples so the SDK, CLI and installed host use the same protocol. The native test
# creates its own disposable profile.
set(repo "$ENV{KONG_TEST_ROOT}")
set(examples "${repo}/kong-plugins")
if(DEFINED ENV{KONG_PLUGIN_EXAMPLES})
  file(TO_CMAKE_PATH "$ENV{KONG_PLUGIN_EXAMPLES}" examples)
endif()
foreach(name apple-weather dock-cpu dock-media dock-network island-weather island-network island-reply dock-lagoon
             island-night)
  execute_process(COMMAND "$ENV{KONG_TEST_NODE}" "${repo}/kong-plugin-sdk/cli.mjs" pack "${examples}/${name}" --out
                          "$ENV{KONG_TEST_BIN}/plugin-fixtures/${name}.kong" COMMAND_ERROR_IS_FATAL ANY)
endforeach()
execute_process(COMMAND "$ENV{KONG_TEST_EXE}" --container-fixtures "$ENV{KONG_TEST_BIN}/plugin-fixtures"
                        COMMAND_ERROR_IS_FATAL ANY)
