#include "widget_gpu_scene.h"
#include "widget_BloomVS.h"
#include "widget_ScenePS.h"
#include <algorithm>
#include <cmath>
namespace kongdesktop::platform::windows {
namespace {
void Check(HRESULT hr) {
    if (FAILED(hr))
        throw hr;
}
struct Constants {
    float width, height, time, exposure;
    std::array<float, 4> mouse;
    std::array<float, 256> params;
    std::array<float, 4> weights;
};
} // namespace
struct WidgetSceneRenderer::Pipeline {
    struct Batch {
        Ptr<ID3D11VertexShader> vs;
        Ptr<ID3D11PixelShader> ps;
        Ptr<ID3D11ShaderResourceView> vertices;
        Ptr<ID3D11Buffer> indices;
    };
    std::shared_ptr<const GpuScene> scene;
    std::vector<Batch> batches;
    Ptr<ID3D11VertexShader> screen;
    Ptr<ID3D11PixelShader> composite;
    Ptr<ID3D11BlendState> blends[3];
    Ptr<ID3D11SamplerState> sampler;
    Ptr<ID3D11SamplerState> modelSampler;
    std::vector<Ptr<ID3D11ShaderResourceView>> textures;
    Ptr<ID3D11DepthStencilState> transparentDepth;
    Ptr<ID3D11RasterizerState> raster;
    // The catalog shares immutable scenes across instances. Never share targets or tweens.
    static std::shared_ptr<Pipeline> Get(ID3D11Device* d, const std::shared_ptr<const GpuScene>& source) {
        using Key = std::pair<ID3D11Device*, const GpuScene*>;
        static std::mutex mutex;
        static std::map<Key, std::weak_ptr<Pipeline>> cache;
        std::lock_guard lock(mutex);
        for (auto it = cache.begin(); it != cache.end();)
            if (it->second.expired())
                it = cache.erase(it);
            else
                ++it;
        auto& ref = cache[{d, source.get()}];
        if (auto found = ref.lock())
            return found;
        auto p = std::make_shared<Pipeline>(d, source);
        ref = p;
        return p;
    }
    Pipeline(ID3D11Device* d, std::shared_ptr<const GpuScene> source) : scene(std::move(source)) {
        Check(d->CreateVertexShader(BloomVS, sizeof BloomVS, nullptr, &screen));
        Check(d->CreatePixelShader(ScenePS, sizeof ScenePS, nullptr, &composite));
        D3D11_RASTERIZER_DESC rs{};
        rs.FillMode = D3D11_FILL_SOLID;
        rs.CullMode = D3D11_CULL_NONE;
        rs.DepthClipEnable = TRUE;
        Check(d->CreateRasterizerState(&rs, &raster));
        D3D11_SAMPLER_DESC sd{};
        sd.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
        sd.MaxLOD = D3D11_FLOAT32_MAX;
        sd.AddressU = sd.AddressV = sd.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
        sd.ComparisonFunc = D3D11_COMPARISON_NEVER;
        Check(d->CreateSamplerState(&sd, &sampler));
        sd.AddressU = sd.AddressV = sd.AddressW = D3D11_TEXTURE_ADDRESS_WRAP;
        Check(d->CreateSamplerState(&sd, &modelSampler));
        D3D11_DEPTH_STENCIL_DESC dd{};
        dd.DepthEnable = TRUE;
        dd.DepthFunc = D3D11_COMPARISON_LESS_EQUAL;
        dd.DepthWriteMask = D3D11_DEPTH_WRITE_MASK_ZERO;
        Check(d->CreateDepthStencilState(&dd, &transparentDepth));
        for (const auto& item : scene->textures) {
            const auto& image = item.second;
            D3D11_TEXTURE2D_DESC td{image.width,
                                    image.height,
                                    1,
                                    1,
                                    DXGI_FORMAT_R8G8B8A8_UNORM,
                                    {1, 0},
                                    D3D11_USAGE_IMMUTABLE,
                                    D3D11_BIND_SHADER_RESOURCE};
            D3D11_SUBRESOURCE_DATA data{image.rgba.data(), image.width * 4};
            Ptr<ID3D11Texture2D> texture;
            Check(d->CreateTexture2D(&td, &data, &texture));
            auto& srv = textures.emplace_back();
            Check(d->CreateShaderResourceView(texture.Get(), nullptr, &srv));
        }
        for (unsigned i = 1; i <= 2; ++i) {
            D3D11_BLEND_DESC bd{};
            bd.RenderTarget[0] = {TRUE,
                                  D3D11_BLEND_ONE,
                                  i == 1 ? D3D11_BLEND_ONE : D3D11_BLEND_INV_SRC_ALPHA,
                                  D3D11_BLEND_OP_ADD,
                                  i == 1 ? D3D11_BLEND_ZERO : D3D11_BLEND_ONE,
                                  i == 1 ? D3D11_BLEND_ONE : D3D11_BLEND_INV_SRC_ALPHA,
                                  D3D11_BLEND_OP_ADD,
                                  D3D11_COLOR_WRITE_ENABLE_ALL};
            Check(d->CreateBlendState(&bd, &blends[i]));
        }
        for (const auto& draw : scene->draws) {
            auto& b = batches.emplace_back();
            const auto& p = *draw.program;
            Check(d->CreateVertexShader(p.vs.data(), p.vs.size(), nullptr, &b.vs));
            Check(d->CreatePixelShader(p.ps.data(), p.ps.size(), nullptr, &b.ps));
            D3D11_BUFFER_DESC vb{static_cast<UINT>(draw.vertices->size()),
                                 D3D11_USAGE_IMMUTABLE,
                                 D3D11_BIND_SHADER_RESOURCE,
                                 0,
                                 D3D11_RESOURCE_MISC_BUFFER_STRUCTURED,
                                 16};
            D3D11_SUBRESOURCE_DATA data{draw.vertices->data()};
            Ptr<ID3D11Buffer> buffer;
            Check(d->CreateBuffer(&vb, &data, &buffer));
            Check(d->CreateShaderResourceView(buffer.Get(), nullptr, &b.vertices));
            if (draw.indices) {
                D3D11_BUFFER_DESC ib{static_cast<UINT>(draw.indices->size()), D3D11_USAGE_IMMUTABLE,
                                     D3D11_BIND_INDEX_BUFFER};
                data.pSysMem = draw.indices->data();
                Check(d->CreateBuffer(&ib, &data, &b.indices));
            }
        }
    }
};
void WidgetSceneRenderer::Resize(ID3D11Device* d, ID2D1DeviceContext* dc, unsigned w, unsigned h) {
    D3D11_TEXTURE2D_DESC td{w,
                            h,
                            0,
                            1,
                            DXGI_FORMAT_R16G16B16A16_FLOAT,
                            {1, 0},
                            D3D11_USAGE_DEFAULT,
                            D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE,
                            0,
                            D3D11_RESOURCE_MISC_GENERATE_MIPS};
    Ptr<ID3D11Texture2D> tex;
    Check(d->CreateTexture2D(&td, nullptr, &tex));
    Check(d->CreateRenderTargetView(tex.Get(), nullptr, &hdr_));
    Check(d->CreateShaderResourceView(tex.Get(), nullptr, &lights_));
    td.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    td.MipLevels = 1;
    td.MiscFlags = 0;
    Check(d->CreateTexture2D(&td, nullptr, &tex));
    Check(d->CreateRenderTargetView(tex.Get(), nullptr, &output_));
    Ptr<IDXGISurface> surface;
    Check(tex.As(&surface));
    const auto props =
        D2D1::BitmapProperties1(D2D1_BITMAP_OPTIONS_NONE, D2D1::PixelFormat(td.Format, D2D1_ALPHA_MODE_PREMULTIPLIED));
    Check(dc->CreateBitmapFromDxgiSurface(surface.Get(), &props, &image_));
    td.Format = DXGI_FORMAT_D32_FLOAT;
    td.BindFlags = D3D11_BIND_DEPTH_STENCIL;
    Check(d->CreateTexture2D(&td, nullptr, &tex));
    Check(d->CreateDepthStencilView(tex.Get(), nullptr, &depth_));
    D3D11_BUFFER_DESC cb{sizeof(Constants), D3D11_USAGE_DEFAULT, D3D11_BIND_CONSTANT_BUFFER};
    Check(d->CreateBuffer(&cb, nullptr, &constants_));
    width_ = w;
    height_ = h;
}
ID2D1Bitmap* WidgetSceneRenderer::Render(ID3D11Device* d, ID3D11DeviceContext* c, ID2D1DeviceContext* dc,
                                         const WidgetGpuLayer& layer, unsigned dpi, double time) {
    auto pixels = [&](float dip) {
        return static_cast<unsigned>(std::clamp(std::round(dip * dpi / 96.f), 1.f, 2048.f));
    };
    const auto w = pixels(layer.bounds.width), h = pixels(layer.bounds.height);
    const bool reset = !pipeline_ || layer.scene != pipeline_->scene || target_ != layer.target;
    if (reset) {
        pipeline_ = Pipeline::Get(d, layer.scene);
        target_ = layer.target;
    }
    if (w != width_ || h != height_)
        Resize(d, dc, w, h);
    auto& p = *pipeline_;
    const auto& spec = *layer.scene;
    Constants values{float(w),     float(h),    layer.fps ? float(time) : 0, spec.exposure, layer.mouse,
                     layer.values, spec.weights};
    active_ = false;
    if (reset || !layer.fps)
        pointer_ = layer.mouse;
    const float follow = 1 - std::exp(-24 * float(std::max(0., time - lastTime_)));
    lastTime_ = time;
    if (layer.mouse[2] && pointer_[2] < .01f) {
        pointer_[0] = layer.mouse[0];
        pointer_[1] = layer.mouse[1];
    }
    for (size_t k = 0; k < 3; ++k)
        if (layer.mouse[2] || k == 2)
            pointer_[k] += (layer.mouse[k] - pointer_[k]) * follow;
    pointer_[3] = layer.mouse[3];
    values.mouse = pointer_;
    for (size_t i = 0; i < tweens_.size(); ++i) {
        auto& t = tweens_[i];
        const auto goal = layer.values[i];
        if (reset)
            t = {goal, goal, 0, time};
        const float u = t.duration > 0 ? std::clamp(float(time - t.at) / t.duration, 0.f, 1.f) : 1.f;
        const float current = t.start + (t.end - t.start) * u * u * (3 - 2 * u);
        if (t.end != goal)
            t = {current, goal, layer.seconds[i], time};
        if (time < t.at + t.duration) {
            values.params[i] = current;
            active_ = true;
        }
    }
    c->ClearState();
    c->UpdateSubresource(constants_.Get(), 0, nullptr, &values, 0, 0);
    c->VSSetConstantBuffers(0, 1, constants_.GetAddressOf());
    c->PSSetConstantBuffers(0, 1, constants_.GetAddressOf());
    const D3D11_VIEWPORT viewport{0, 0, float(w), float(h), 0, 1};
    c->RSSetViewports(1, &viewport);
    c->RSSetState(p.raster.Get());
    const float zero[4]{};
    c->ClearRenderTargetView(hdr_.Get(), zero);
    c->ClearDepthStencilView(depth_.Get(), D3D11_CLEAR_DEPTH, 1, 0);
    for (size_t i = 0; i < p.batches.size(); ++i) {
        const auto& b = p.batches[i];
        const auto& draw = spec.draws[i];
        c->OMSetRenderTargets(1, hdr_.GetAddressOf(), draw.depth ? depth_.Get() : nullptr);
        c->OMSetBlendState(p.blends[draw.blend].Get(), nullptr, UINT_MAX);
        c->OMSetDepthStencilState(draw.blend == 2 ? p.transparentDepth.Get() : nullptr, 0);
        c->PSSetSamplers(0, 1, p.modelSampler.GetAddressOf());
        for (UINT j = 0; j < p.textures.size(); ++j)
            c->PSSetShaderResources(2 + j, 1, p.textures[j].GetAddressOf());
        c->VSSetShader(b.vs.Get(), nullptr, 0);
        c->PSSetShader(b.ps.Get(), nullptr, 0);
        c->VSSetShaderResources(0, 1, b.vertices.GetAddressOf());
        c->IASetPrimitiveTopology(draw.points ? D3D11_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP
                                              : D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
        if (draw.points)
            c->DrawInstanced(4, draw.count, 0, 0);
        else if (b.indices) {
            c->IASetIndexBuffer(b.indices.Get(), draw.indexWidth == 2 ? DXGI_FORMAT_R16_UINT : DXGI_FORMAT_R32_UINT, 0);
            c->DrawIndexed(draw.count, 0, 0);
        } else
            c->Draw(draw.count, 0);
    }
    c->OMSetRenderTargets(1, output_.GetAddressOf(), nullptr);
    c->OMSetBlendState(nullptr, nullptr, UINT_MAX);
    c->GenerateMips(lights_.Get());
    c->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
    c->VSSetShader(p.screen.Get(), nullptr, 0);
    c->PSSetShader(p.composite.Get(), nullptr, 0);
    c->PSSetShaderResources(1, 1, lights_.GetAddressOf());
    c->PSSetSamplers(0, 1, p.sampler.GetAddressOf());
    c->Draw(3, 0);
    c->ClearState();
    return image_.Get();
}
} // namespace kongdesktop::platform::windows
