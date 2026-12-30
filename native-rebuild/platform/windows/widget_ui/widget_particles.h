#pragma once
#include "platform/windows/widget_ui/widget_gpu_presenter.h"
#include <d2d1_1.h>
#include <d3d11.h>
#include <wrl/client.h>

namespace kongdesktop::platform::windows {
class WidgetParticleRenderer {
    template <class T> using Ptr = Microsoft::WRL::ComPtr<T>;
    Ptr<ID3D11VertexShader> treeVS_, bloomVS_;
    Ptr<ID3D11PixelShader> treePS_, bloomPS_;
    Ptr<ID3D11BlendState> additive_;
    Ptr<ID3D11SamplerState> sampler_;
    Ptr<ID3D11Buffer> constants_;
    Ptr<ID3D11ShaderResourceView> instances_, lights_;
    Ptr<ID3D11RenderTargetView> emission_, output_;
    Ptr<ID2D1Bitmap1> image_;
    WidgetParticles previous_{};
    double start_ = 0, burst_ = -10;
    unsigned width_ = 0, height_ = 0;
    void Initialize(ID3D11Device*);
    void Resize(ID3D11Device*, ID2D1DeviceContext*, unsigned, unsigned);

  public:
    ID2D1Bitmap* Render(ID3D11Device*, ID3D11DeviceContext*, ID2D1DeviceContext*, const WidgetParticles&, unsigned,
                        unsigned, double);
};
} // namespace kongdesktop::platform::windows
