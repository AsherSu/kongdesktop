#pragma once
#include "platform/windows/webview_page_window.h"
#include <shellapi.h>

namespace kongdesktop::hub {
inline bool HandleLink(platform::windows::WebViewPageWindow& window, std::wstring_view message) {
    // Only the three fixed, user-activated links in About and Feedback may leave the view.
    const wchar_t* url = nullptr;
    if (message == LR"("hub-link:author")")
        url = L"https://github.com/AsherSu";
    if (message == LR"("hub-link:releases")")
        url = L"https://github.com/AsherSu/kongdesktop/releases";
    if (message == LR"("hub-link:sdk")")
        url = L"https://github.com/AsherSu/kongdesktop/releases/download/v1.0.2/KongdesktopWidgetSDK-1.0.0.zip";
    if (message == LR"("hub-link:help")")
        url = L"https://www.lumedesktop.com/bugs.html";
    if (url)
        ShellExecuteW(window.Handle(), L"open", url, nullptr, nullptr, SW_SHOWNORMAL);
    return url != nullptr;
}
} // namespace kongdesktop::hub
