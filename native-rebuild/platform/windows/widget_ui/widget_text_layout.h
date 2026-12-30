#pragma once
#include "widget_canvas.h"
#include "ui_font.h"
#include <algorithm>
#include <dwrite.h>
#include <wrl/client.h>

namespace kongdesktop::platform::windows::widget_text {
using Microsoft::WRL::ComPtr;

// Both Taffy's worker and the drawing canvas use the same DirectWrite rules.
// The worker and UI thread each own their own objects.
inline bool Layout(IDWriteFactory* factory, IDWriteTextFormat* format, std::wstring_view text, float width,
                   float height, bool wrap, unsigned clamp, bool truncate, IDWriteTextLayout** output,
                   WidgetLineMetrics& metrics) {
    if (FAILED(factory->CreateTextLayout(text.data(), static_cast<UINT32>(text.size()), format, width,
                                         wrap ? 100000.f : height, output)))
        return false;
    auto* layout = *output;
    if (wrap && (FAILED(layout->SetWordWrapping(DWRITE_WORD_WRAPPING_EMERGENCY_BREAK)) ||
                 FAILED(layout->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_NEAR))))
        return false;
    DWRITE_TEXT_METRICS natural{};
    if (FAILED(layout->GetMetrics(&natural)))
        return false;
    metrics.width = wrap ? natural.width : natural.widthIncludingTrailingWhitespace;
    metrics.height = natural.height;
    metrics.lines = natural.lineCount;
    metrics.requiredHeight = natural.height;
    const bool exceeded = wrap && clamp && natural.lineCount > clamp;
    if (exceeded) {
        // At most 96 UTF-16 units plus a possible final empty line.
        DWRITE_LINE_METRICS lines[97]{};
        UINT32 count = 0;
        if (FAILED(layout->GetLineMetrics(lines, 97, &count)) || count < clamp)
            return false;
        metrics.requiredHeight = 0;
        for (unsigned i = 0; i < clamp; ++i)
            metrics.requiredHeight += lines[i].height;
    }
    if (wrap && FAILED(layout->SetMaxHeight(std::min(height, metrics.requiredHeight))))
        return false;
    if (exceeded || (truncate && metrics.width > width)) {
        ComPtr<IDWriteInlineObject> ellipsis;
        const DWRITE_TRIMMING trimming{DWRITE_TRIMMING_GRANULARITY_CHARACTER, 0, 0};
        if (FAILED(factory->CreateEllipsisTrimmingSign(format, ellipsis.GetAddressOf())) ||
            FAILED(layout->SetTrimming(&trimming, ellipsis.Get())))
            return false;
        DWRITE_LINE_METRICS visible[97]{};
        UINT32 count = 0;
        if (FAILED(layout->GetLineMetrics(visible, 97, &count)))
            return false;
        for (unsigned i = 0; i < count; ++i)
            metrics.trimmed |= visible[i].isTrimmed != FALSE;
    }
    return true;
}
} // namespace kongdesktop::platform::windows::widget_text
