#pragma once
#include <windows.h>
#include <string_view>
namespace kongdesktop::platform::windows {
enum class RenderMode {
    Auto,
    DComp,
    Software
};
enum class WidgetOutput {
    Desktop,
    Embedded,
    Preview,
    Capture
};
enum class WidgetHitMode {
    Panel,
    FixedShape,
    StaticAlpha,
    DynamicAlpha
};
struct WidgetRenderPolicy {
    RenderMode mode = RenderMode::Auto;
    WidgetOutput output = WidgetOutput::Desktop;
    WidgetHitMode hit = WidgetHitMode::Panel;
    bool failed = false, available = true;
    const char* Fallback() const {
        if (mode == RenderMode::Software)
            return "software-forced";
        if (failed)
            return "software-device";
        if (!available)
            return "software-container";
        if (hit == WidgetHitMode::DynamicAlpha)
            return "software-dynamic-alpha";
        return nullptr;
    }
    static const char* Name() {
        const auto mode = Mode();
        return mode == RenderMode::Auto ? "auto" : mode == RenderMode::DComp ? "dcomp" : "software";
    }
    static RenderMode Mode() {
        wchar_t option[24]{};
        const auto n = GetEnvironmentVariableW(L"KONG_WIDGET_PRESENTER", option, 24);
        if (!n || n >= 24)
            return RenderMode::Auto;
        const std::wstring_view value(option, n);
        if (value == L"software")
            return RenderMode::Software;
        return value == L"dcomp" ? RenderMode::DComp : RenderMode::Auto;
    }
};
inline unsigned WidgetRefreshRate(HWND window) {
    MONITORINFOEXW monitor{};
    monitor.cbSize = sizeof(monitor);
    DEVMODEW mode{};
    mode.dmSize = sizeof(mode);
    if (window && GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor) &&
        EnumDisplaySettingsW(monitor.szDevice, ENUM_CURRENT_SETTINGS, &mode) && mode.dmDisplayFrequency >= 24)
        return mode.dmDisplayFrequency > 144 ? 144u : mode.dmDisplayFrequency;
    return 60;
}
} // namespace kongdesktop::platform::windows
