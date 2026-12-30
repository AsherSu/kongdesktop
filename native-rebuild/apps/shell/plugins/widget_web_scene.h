#pragma once
#include <windows.h>
#include <functional>
#include <map>
#include <memory>
#include <string>

namespace kongdesktop::shell::plugins {
struct WebLayer {
    std::string source;
    std::wstring settings;
    bool pointer = false, wheel = false;
    int dragHeight = 0; // Logical pixels at the top of an unlocked desktop scene.
    float radius = 0;   // Logical pixels, shared with the fallback and hit surface.
    bool transparent = false;
};

// UI apartment only. The renderer thread publishes just a WebLayer descriptor.
class WidgetWebScene {
    struct Session;
    std::shared_ptr<Session> session_;

  public:
    bool Update(HWND window, const std::map<std::string, std::string>& assets, const WebLayer& layer, RECT bounds,
                bool visible, std::function<void(bool)> changed);
    void Reset() {
        session_.reset();
    }
    void Visible(bool visible);
    bool Input(UINT message, WPARAM keys, LPARAM position, void (*beginMove)(HWND, POINT));
};
} // namespace kongdesktop::shell::plugins
