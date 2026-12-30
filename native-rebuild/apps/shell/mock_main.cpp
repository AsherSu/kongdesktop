#include "apps/shell/hub_links.h"
#include "vendor/nlohmann/json.hpp"

// The preview owns only its window. It never starts the desktop sessions, updater,
// account transports, startup tasks or global shortcuts of the installed client.
int WINAPI WinMain(HINSTANCE instance, HINSTANCE, LPSTR, int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    kongdesktop::platform::windows::WebViewPageWindow window;
    window.UseBrowserZoom();
    window.ConfigureApplicationCommands([&window](std::wstring_view message) {
        const auto request = nlohmann::json::parse(message.begin(), message.end(), nullptr, false);
        if (request.is_object() && request.size() == 4 && request["scope"] == "hub-session" &&
            request["version"] == 1 && request["action"] == "load" && request["token"] == "") {
            window.Post(LR"({"version":1,"type":"hub-session-state","token":""})");
            return;
        }
        kongdesktop::hub::HandleLink(window, message);
    });
    return window.Run(instance, {});
}
