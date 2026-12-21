#include "core/ui/original_window_layout.h"
#include "core/application_settings/interface_scale.h"

#include <algorithm>
#include <cmath>

namespace kongdesktop::ui {
namespace {
double ManagerScaleRatio(int percent) noexcept {
    return std::clamp(percent, interface_scale::Minimum, interface_scale::Maximum) /
           static_cast<double>(interface_scale::Default);
}

double JsRound(double value) noexcept {
    // JavaScript Math.round chooses the integer toward +infinity at ties.
    return std::floor(value + 0.5);
}
}  // namespace

// Port of calculateMainWindowBounds and calculateKongdesktopUiZoomFactor from
// history/lume1.0.1/src/kongdesktop-electron-shell/host/windowState.js.
// Keep the original rounding, clamp order, and 24-DIP vertical title-bar inset.
PageBounds CalculateOriginalWindowBounds(PageBounds workArea) noexcept {
    constexpr double aspectRatio = 16.0 / 9.0;
    const double maxWidth = std::max(640.0, workArea.width - 32.0);
    const double maxHeight = std::max(360.0, workArea.height - 32.0);
    double finalWidth = JsRound(workArea.width * 0.75);
    double finalHeight = JsRound(finalWidth / aspectRatio);
    const double scaledHeight = JsRound(workArea.height * 0.75);
    if (finalHeight > scaledHeight) {
        finalHeight = scaledHeight;
        finalWidth = JsRound(finalHeight * aspectRatio);
    }
    if (finalWidth < 960 && maxWidth >= 960 && maxHeight >= 540) {
        finalWidth = 960;
        finalHeight = 540;
    }
    if (finalWidth > maxWidth) {
        finalWidth = maxWidth;
        finalHeight = JsRound(finalWidth / aspectRatio);
    }
    if (finalHeight > maxHeight) {
        finalHeight = maxHeight;
        finalWidth = JsRound(finalHeight * aspectRatio);
    }

    const double centerY = workArea.y + std::floor((workArea.height - finalHeight) / 2.0);
    const double minY = workArea.y + 24.0;
    const double maxY = workArea.y + std::max(24.0, workArea.height - finalHeight - 24.0);
    return {
        static_cast<int>(workArea.x + std::floor((workArea.width - finalWidth) / 2.0)),
        static_cast<int>(std::min(maxY, std::max(minY, centerY))),
        static_cast<int>(finalWidth),
        static_cast<int>(finalHeight),
    };
}

PageBounds CalculateManagerWindowBounds(PageBounds workArea) noexcept {
    if (workArea.width <= 0 || workArea.height <= 0) {
        return {workArea.x, workArea.y, 0, 0};
    }
    constexpr double preferredWidth = 1080.0, preferredHeight = 720.0;
    const double fit = std::min({1.0,
        std::max(1.0, workArea.width - 32.0) / preferredWidth,
        std::max(1.0, workArea.height - 32.0) / preferredHeight});
    const int width = static_cast<int>(std::clamp(JsRound(preferredWidth * fit), 1.0,
                                                 static_cast<double>(workArea.width)));
    const int height = static_cast<int>(std::clamp(JsRound(preferredHeight * fit), 1.0,
                                                  static_cast<double>(workArea.height)));
    return {
        workArea.x + (workArea.width - width) / 2,
        workArea.y + (workArea.height - height) / 2,
        width,
        height,
    };
}

double CalculateOriginalZoom(int widthDip, int heightDip) noexcept {
    if (widthDip <= 0 || heightDip <= 0) return 1.0;
    return std::clamp(std::min(widthDip / 1536.0, heightDip / 864.0), 0.5, 2.0);
}

PageBounds ScaleManagerWindowBounds(PageBounds baseline, int percent) noexcept {
    const double ratio = ManagerScaleRatio(percent);
    baseline.width = std::max(1, static_cast<int>(JsRound(baseline.width * ratio)));
    baseline.height = std::max(1, static_cast<int>(JsRound(baseline.height * ratio)));
    return baseline;
}

double CalculateManagerZoom(int baselineWidthDip, int baselineHeightDip, int percent) noexcept {
    // Keep the existing 864-DIP design height and let the narrower manager use
    // responsive layout at 1296 DIP. This retains readable controls in 3:2.
    const double baselineZoom = baselineWidthDip > 0 && baselineHeightDip > 0
        ? std::clamp(std::min(baselineWidthDip / 1296.0, baselineHeightDip / 864.0), 0.5, 2.0)
        : 1.0;
    // Clamp before applying the ratio so small screens can scale below the
    // historical 0.5 floor without changing their existing logical layout.
    return baselineZoom * ManagerScaleRatio(percent);
}

PageBounds RestoreOriginalWindowBounds(PageBounds savedPixels, PageBounds savedWorkAreaPixels,
                                      PageBounds currentWorkAreaPixels, int savedDpi,
                                      int currentDpi) noexcept {
    if (currentWorkAreaPixels.width <= 0 || currentWorkAreaPixels.height <= 0) {
        return {currentWorkAreaPixels.x, currentWorkAreaPixels.y, 0, 0};
    }
    const double scale = static_cast<double>(currentDpi > 0 ? currentDpi : 96) /
                         (savedDpi > 0 ? savedDpi : 96);
    double width = std::max(1.0, JsRound(savedPixels.width * scale));
    double height = std::max(1.0, JsRound(savedPixels.height * scale));
    if (width > currentWorkAreaPixels.width || height > currentWorkAreaPixels.height) {
        const double fit = std::min(currentWorkAreaPixels.width / width,
                                    currentWorkAreaPixels.height / height);
        width = std::clamp(JsRound(width * fit), 1.0, static_cast<double>(currentWorkAreaPixels.width));
        height = std::clamp(JsRound(height * fit), 1.0, static_cast<double>(currentWorkAreaPixels.height));
    }
    const double x = currentWorkAreaPixels.x +
                     JsRound((static_cast<double>(savedPixels.x) - savedWorkAreaPixels.x) * scale);
    const double y = currentWorkAreaPixels.y +
                     JsRound((static_cast<double>(savedPixels.y) - savedWorkAreaPixels.y) * scale);
    return {
        static_cast<int>(std::clamp(x, static_cast<double>(currentWorkAreaPixels.x),
                                   currentWorkAreaPixels.x + currentWorkAreaPixels.width - width)),
        static_cast<int>(std::clamp(y, static_cast<double>(currentWorkAreaPixels.y),
                                   currentWorkAreaPixels.y + currentWorkAreaPixels.height - height)),
        static_cast<int>(width),
        static_cast<int>(height),
    };
}

}  // namespace kongdesktop::ui
