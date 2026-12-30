#include "widget_text_layout.h"

using namespace kongdesktop::platform::windows;
using Microsoft::WRL::ComPtr;

// No script callbacks or window/COM apartment dependencies. This function is
// also linked into the standalone CLI host for identical fixture geometry.
extern "C" int kong_measure_text(const wchar_t* label, UINT32 count, float size, UINT32 weight, float width,
                                 UINT32 wrap, UINT32 clamp, float* w, float* h) noexcept {
    try {
        thread_local ComPtr<IDWriteFactory> factory;
        if (!factory && FAILED(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory),
                                                   reinterpret_cast<IUnknown**>(factory.GetAddressOf()))))
            return 0;
        std::wstring_view text(label, count);
        ComPtr<IDWriteTextFormat> format;
        if (FAILED(factory->CreateTextFormat(ui_font::Family(text), nullptr, static_cast<DWRITE_FONT_WEIGHT>(weight),
                                             DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, size, L"zh-CN",
                                             format.GetAddressOf())) ||
            FAILED(format->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP)))
            return 0;
        ComPtr<IDWriteTextLayout> layout;
        WidgetLineMetrics metrics{};
        if (!widget_text::Layout(factory.Get(), format.Get(), text, width, 100000.f, wrap != 0, clamp, false,
                                 layout.GetAddressOf(), metrics))
            return 0;
        *w = metrics.width;
        *h = metrics.requiredHeight;
        return 1;
    } catch (...) {
        return 0;
    }
}
