#pragma once
#include "platform/windows/widget_ui/plugin_view.h"
#include "platform/windows/widget_ui/widget_gpu_presenter.h"

namespace kongdesktop::platform::windows {
// One transparent foreground per parent HWND. The parent still owns its
// material, system controls, input bitmap and software-only transitions.
class PluginCompositor final {
    struct Entry {
        std::shared_ptr<const WidgetGpuFrame> scene;
        WidgetRect area;
        float width, height, opacity;
        std::function<void(const char*)> report;
    };
    std::vector<Entry> entries_;
    std::unique_ptr<WidgetGpuPresenter> presenter_;
    std::optional<WidgetParticles> particles_;
    bool failed_ = false, enabled_ = false;
    bool hasPresented_ = false;

  public:
    void Reset() {
        presenter_.reset();
        entries_.clear();
        particles_.reset();
        failed_ = enabled_ = hasPresented_ = false;
    }
    void Begin(bool supported) {
        entries_.clear();
        particles_.reset();
        enabled_ = supported && !failed_;
    }
    bool Add(const PluginView& view, WidgetRect area, float opacity = 1) {
        if (!view.scene || !view.scene->paint || view.width <= 0 || view.height <= 0)
            return false;
        if (opacity <= 0 || area.width <= 0 || area.height <= 0)
            return true;
        const WidgetRenderPolicy policy{WidgetRenderPolicy::Mode(), WidgetOutput::Embedded, WidgetHitMode::Panel,
                                        failed_, enabled_ && !(view.scene->particles && particles_)};
        if (const auto reason = policy.Fallback()) {
            if (view.report)
                view.report(reason);
            return false;
        }
        if (view.scene->particles) {
            particles_ = view.scene->particles;
            particles_->bounds.width *= area.width / view.width;
            particles_->bounds.height *= area.height / view.height;
        }
        entries_.push_back({view.scene, area, view.width, view.height, opacity, view.report});
        // Keep the caller's software bitmap visible until the asynchronous
        // foreground has actually presented its first frame. Creating the
        // D3D device and DirectComposition surface on first use can otherwise
        // leave a newly opened plugin detail page blank for several frames.
        return hasPresented_;
    }
    void Draw(WidgetCanvas& canvas, const PluginView& view, WidgetRect area, float opacity, float scale = 1,
              float x = 0) {
        const WidgetRect dest{area.x * scale + x, area.y * scale, area.width * scale, area.height * scale};
        if (!Add(view, dest, opacity))
            canvas.ImageBitmap(view.Bitmap(), area, opacity);
    }
    void Submit(HWND parent, unsigned w, unsigned h, unsigned dpi) {
        if (entries_.empty() || !w || !h) {
            presenter_.reset();
            hasPresented_ = false;
            return;
        }
        if (!presenter_) {
            presenter_ = std::make_unique<WidgetGpuPresenter>(parent, parent);
            presenter_->Visible(IsWindowVisible(parent) != FALSE);
        }
        WidgetGpuFrame frame;
        frame.particles = particles_;
        frame.paint = [items = entries_](WidgetCanvas& canvas) {
            for (const auto& item : items)
                canvas.InViewport(item.area, item.width, item.height, item.opacity, [&] { item.scene->paint(canvas); });
        };
        frame.accepted = [items = std::move(entries_)] {
            for (const auto& item : items) {
                if (item.scene->accepted)
                    item.scene->accepted();
                if (item.report)
                    item.report("mixed-container");
            }
        };
        presenter_->Submit(std::move(frame), w, h, dpi);
    }
    // True requests a software repaint after a device failure.
    bool Message(HWND hwnd, UINT message, WPARAM w) {
        if (!presenter_)
            return false;
        if (message == WM_SHOWWINDOW)
            presenter_->Visible(w != 0);
        if (message == WM_WINDOWPOSCHANGED)
            presenter_->Visible(IsWindowVisible(hwnd) != FALSE);
        if (message == WM_DISPLAYCHANGE || message == WM_DPICHANGED)
            presenter_->RefreshRate(WidgetRefreshRate(hwnd));
        if (message != WidgetGpuPresenter::Ready)
            return false;
        WidgetGpuResult result;
        if (!presenter_->Take(result))
            return false;
        if (FAILED(result.error)) {
            failed_ = true;
            presenter_.reset();
            hasPresented_ = false;
            return true;
        }
        hasPresented_ = true;
        if (result.accepted)
            result.accepted();
        return false;
    }
};
} // namespace kongdesktop::platform::windows
