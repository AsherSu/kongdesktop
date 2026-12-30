#pragma once
#include <stdexcept>

namespace kongdesktop::shell {
template <class Handle>
bool RestoreScreenshotForeground(Handle original, Handle manager, Handle afterHide, Handle current) {
    return original == manager && current == afterHide;
}

template <class Port> auto CaptureWithoutClient(Port& port) {
    if (!port.Ready())
        throw std::runtime_error("客户端窗口不可见，无法截图");
    try {
        port.Hide();
        if (!port.Hidden())
            throw std::runtime_error("无法隐藏客户端窗口");
        port.WaitForComposition();
        auto image = port.Capture();
        port.Restore();
        if (!port.Ready())
            throw std::runtime_error("无法恢复客户端窗口");
        return image;
    } catch (...) {
        port.Restore();
        if (!port.Ready())
            throw std::runtime_error("无法恢复客户端窗口");
        throw;
    }
}
} // namespace kongdesktop::shell
