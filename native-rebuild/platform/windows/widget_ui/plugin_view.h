#pragma once
#include "platform/windows/widget_ui/widget_canvas.h"
#include <functional>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>
namespace kongdesktop::platform::windows {
struct CircleSummary {
    struct Metric {
        std::string label, value;
    };
    std::string value, hint, state = "unknown";
    int badge = -1;
    float progress = -1;
    bool visible = true;
    std::string detailTemplate, detailTitle;
    std::vector<Metric> detailMetrics;
};
struct ContainerTheme {
    unsigned background = 0, accent = 0xffffff;
    float opacity = 0, radius = 34;
    int speed = 0;
    int shape = -1, bounce = -2, motion = -1;
};
struct WidgetGpuFrame;
struct PluginView {
    std::string id, name, slot;
    std::shared_ptr<const WidgetBitmap> bitmap;
    std::function<void(float, float)> press;
    std::function<void(bool)> hover;
    ContainerTheme theme;
    std::shared_ptr<const WidgetGpuFrame> scene = {};
    float width = 0, height = 0;
    std::function<std::shared_ptr<const WidgetBitmap>()> raster = {};
    std::function<void(const char*)> report = {};
    std::optional<CircleSummary> circle = {};
    std::function<void(std::uintptr_t, bool)> detail = {};
    std::function<bool()> ready = {};
    std::function<bool(float, float, float)> wheel = {};
    std::function<bool(unsigned, bool)> navigate = {};
    std::shared_ptr<const WidgetBitmap> Bitmap() const {
        return bitmap ? bitmap : raster ? raster() : nullptr;
    }
};
using PluginViews = std::vector<PluginView>;
} // namespace kongdesktop::platform::windows
