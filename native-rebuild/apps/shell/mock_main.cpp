#include "apps/shell/hub_links.h"

// The preview owns only its window. It never starts the desktop sessions, updater,
// account transports, startup tasks or global shortcuts of the installed client.
int WINAPI WinMain(HINSTANCE instance, HINSTANCE, LPSTR, int) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    kongdesktop::platform::windows::WebViewPageWindow window;
    window.UseBrowserZoom();
    window.ConfigureApplicationCommands([&window](std::wstring_view message) {
        kongdesktop::hub::HandleLink(window, message);
    });
    return window.Run(instance, {});
}
