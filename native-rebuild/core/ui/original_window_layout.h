#pragma once

namespace kongdesktop::ui {

struct PageBounds {
    int x;
    int y;
    int width;
    int height;
};

// All coordinates and sizes are device-independent pixels (DIP).
PageBounds CalculateOriginalWindowBounds(PageBounds workArea) noexcept;
double CalculateOriginalZoom(int widthDip, int heightDip) noexcept;
// Open the manager at 1080x720 DIP (3:2), centred in the work area. Smaller
// screens fit proportionally with a 16-DIP margin wherever space permits.
PageBounds CalculateManagerWindowBounds(PageBounds workArea) noexcept;
// Scale the existing layout around its top-left, preserving its logical canvas.
PageBounds ScaleManagerWindowBounds(PageBounds baseline, int percent) noexcept;
// Windowed pages use a 1296x864 logical canvas so the narrower window keeps
// readable controls. Fullscreen retains CalculateOriginalZoom.
double CalculateManagerZoom(int baselineWidthDip, int baselineHeightDip, int percent) noexcept;

// Restore a saved physical-pixel rectangle relative to the current work area,
// preserving its aspect ratio when a smaller monitor requires it to shrink.
PageBounds RestoreOriginalWindowBounds(PageBounds savedPixels, PageBounds savedWorkAreaPixels,
                                      PageBounds currentWorkAreaPixels, int savedDpi,
                                      int currentDpi) noexcept;

}  // namespace kongdesktop::ui
