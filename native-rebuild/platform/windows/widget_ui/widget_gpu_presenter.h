#pragma once
#include "platform/windows/widget_ui/widget_canvas.h"
#include "platform/windows/widget_ui/widget_render_policy.h"
#include <functional>
#include "widget_gpu_resources.h"
#include <optional>
#include <vector>
#include <array>

namespace kongdesktop::platform::windows {
struct WidgetParticles {
    unsigned target, seed, count, snow, burst;
    float speed, yaw, tilt, bloom;
    bool paused;
    WidgetRect bounds;
    bool dragRotate = false;
};
// paint owns immutable drawing data. accepted is only called on the UI thread.
struct WidgetGpuFrame {
    std::function<void(WidgetCanvas&)> paint;
    std::function<void()> accepted;
    std::optional<WidgetParticles> particles;
    bool rectangular = false;
    // Static, bounded alpha can be reproduced once without reading a GPU texture.
    std::shared_ptr<const void> staticAlpha = {};
    std::optional<WidgetGpuLayer> scene = {};
    std::optional<WidgetGpuLayer> captureStart = {};
    std::vector<std::array<float, 4>> regions = {};
    int opacity = 100;
    unsigned Rate(unsigned hz) const {
        if (scene)
            return scene->fps < hz ? scene->fps : hz;
        return particles && !particles->paused ? hz : 0;
    }
};
struct WidgetGpuResult {
    HRESULT error = S_OK;
    uint64_t presents = 0, skipped = 0;
    double drawMs = 0, seconds = 0;
    std::optional<double> gpuMs = {};
    uint64_t cacheHits = 0, cacheBytes = 0;
    unsigned targetHz = 0;
    uint64_t adapter = 0, reservedBytes = 0, readbackBytes = 0;
    std::function<void()> accepted;
};
class WidgetGpuPresenter final {
  public:
    static constexpr UINT Ready = WM_APP + 0x674;
    static bool Requested();
    // Explicit offline capture only. Never called by the animation loop.
    static HRESULT Capture(const WidgetGpuFrame&, unsigned, unsigned, unsigned, double, WidgetBitmap&);
    WidgetGpuPresenter(HWND display, HWND notify);
    ~WidgetGpuPresenter();
    WidgetGpuPresenter(const WidgetGpuPresenter&) = delete;
    WidgetGpuPresenter& operator=(const WidgetGpuPresenter&) = delete;
    void Submit(WidgetGpuFrame frame, unsigned width, unsigned height, unsigned dpi);
    void Visible(bool visible);
    void RefreshRate(unsigned hz);
    bool Take(WidgetGpuResult& result);

  private:
    struct Service;
    struct Slot;
    std::shared_ptr<Slot> slot_;
};
} // namespace kongdesktop::platform::windows
