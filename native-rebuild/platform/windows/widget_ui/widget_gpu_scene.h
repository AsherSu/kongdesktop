#pragma once
#include "widget_gpu_resources.h"
#include <d2d1_1.h>
#include <d3d11.h>
#include <wrl/client.h>
namespace kongdesktop::platform::windows {
class WidgetSceneRenderer {
    template <class T> using Ptr = Microsoft::WRL::ComPtr<T>;
    struct Pipeline;
    std::shared_ptr<Pipeline> pipeline_;
    Ptr<ID3D11RenderTargetView> hdr_, output_;
    Ptr<ID3D11DepthStencilView> depth_;
    Ptr<ID3D11ShaderResourceView> lights_;
    Ptr<ID2D1Bitmap1> image_;
    Ptr<ID3D11Buffer> constants_;
    struct Tween {
        float start = 0, end = 0, duration = 0;
        double at = 0;
    };
    std::array<Tween, 256> tweens_{};
    unsigned width_ = 0, height_ = 0, target_ = 0;
    bool active_ = false;
    double lastTime_ = 0;
    std::array<float, 4> pointer_{};
    void Resize(ID3D11Device*, ID2D1DeviceContext*, unsigned, unsigned);

  public:
    bool Active() const {
        return active_;
    }
    ID2D1Bitmap* Render(ID3D11Device*, ID3D11DeviceContext*, ID2D1DeviceContext*, const WidgetGpuLayer&, unsigned,
                        double);
};
} // namespace kongdesktop::platform::windows
