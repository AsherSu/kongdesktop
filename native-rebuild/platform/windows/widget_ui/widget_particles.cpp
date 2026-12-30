#include "platform/windows/widget_ui/widget_particles.h"
#include "widget_TreeVS.h"
#include "widget_TreePS.h"
#include "widget_BloomVS.h"
#include "widget_BloomPS.h"
#include <algorithm>
#include <cmath>

namespace kongdesktop::platform::windows {
namespace {
void Check(HRESULT result) {
    if (FAILED(result))
        throw result;
}
struct Instance {
    float x, y, z, size, r, g, b, kind, dx, dy, dz, phase;
};
// Generate a stable point cloud once. Changing the camera never reallocates it.
std::vector<Instance> Generate(const WidgetParticles& spec) {
    constexpr float tau = 6.2831853f;
    unsigned seed = spec.seed;
    auto random = [&]() {
        seed = 1664525u * seed + 1013904223u;
        return static_cast<float>(seed >> 8) / 16777216.f;
    };
    auto noise = [&]() { return random() + random() + random() - 1.5f; };
    std::vector<Instance> result;
    result.reserve(spec.count + spec.snow);
    for (unsigned i = 0; i < spec.count; ++i) {
        const float group = static_cast<float>(i) / spec.count;
        float t = std::sqrt(random()), a = random() * tau, r = (.1f + 2.96f * t) * (.52f + .53f * random());
        float y = 3.98f - 7.58f * t, size = 2.6f + 6 * std::pow(random(), 4.f), kind = 0, gain = .4f + random();
        const float c = random();
        float red = c < .03f ? .34f : 1,
              green = c < .22f   ? .84f
                      : c < .67f ? .51f
                                 : .77f,
              blue = c < .03f   ? 1
                     : c < .22f ? .8f
                     : c < .67f ? .115f
                                : .4f;
        if (group < .52f) {
            const float tier = std::ceil(t * 15) / 15, branch = std::floor(a * (9 + std::floor(19 * tier)) / tau);
            const float u = .12f + .88f * std::sqrt(random());
            a = branch * tau / (9 + std::floor(19 * tier)) + tier * 17 + noise() * (.6f * (1 - u) + .04f);
            r = (.1f + 2.94f * tier) * (u + .05f * noise());
            y = 4 - 7.42f * tier + (.23f + .86f * tier) * (std::pow(1 - u, 1.32f) - .2f * std::sin(u * tau / 2)) +
                .22f * noise();
        } else if (group < .57f) {
            size = 5 + 14 * std::pow(random(), 3.f);
            kind = i % 19 == 0 ? 1.f : 0.f;
        } else if (group < .775f) {
            t = .032f + .966f * t;
            a = t * tau * 4.28f + .98f;
            const float fuzz = random() < .51f ? .021f : .16f;
            r = (.13f + 3.18f * t) * (.983f + .026f * std::sin(3 * a)) + fuzz * noise();
            y = 3.97f - 7.61f * t + .084f * std::sin(a * 2 + .3f) + noise() * fuzz + (i % 3 == 0 ? .075f : 0.f);
            kind = 2;
            gain = fuzz < .03f ? 1.36f : .72f;
            red = 1;
            green = .62f;
            blue = .21f;
        } else if (group < .812f) {
            r = .096f * noise();
            y = -4.01f + t * .87f;
            gain = .31f;
        } else if (group < .933f) {
            r = i % 3 ? 4.8f * t : 2.83f + noise() * .075f;
            y = -4.02f + r * .056f * std::sin(a) + noise() * .058f;
            kind = 4;
        }
        float x = r * std::cos(a), z = r * std::sin(a);
        if (group >= .933f) {
            const float v = static_cast<float>(i % 10) * tau / 10, u = random(), p = i % 2 ? .272f : .624f,
                        q = .896f - p;
            const bool edge = random() < .37f;
            const float d = edge ? 1 + noise() * .018f : std::sqrt(random());
            x = (std::sin(v) * p * u + std::sin(v + tau / 10) * q * (1 - u)) * d;
            y = 4.456f + (std::cos(v) * p * u + std::cos(v + tau / 10) * q * (1 - u)) * d;
            z = 0;
            kind = 3;
            red = 1;
            green = edge ? .69f : .47f;
            blue = .1f;
            gain = edge ? .92f : .36f;
            size = edge ? 4.f : 3.f;
            if (i + 1 == spec.count) {
                x = 0;
                y = 4.456f;
                size = 96;
                kind = 5;
            }
        }
        a += noise() * 1.45f;
        const float escape = 1.5f + 4 * random();
        result.push_back({x, y, z, size, red * gain, green * gain, blue * gain, kind, escape * std::cos(a), noise() * 4,
                          escape * std::sin(a), random() * tau});
    }
    for (unsigned i = 0; i < spec.snow; ++i)
        result.push_back(
            {random(), random(), random(), 2 + 6 * random(), .44f, .59f, .86f, 6, 0, 0, 0, random() * tau});
    return result;
}
} // namespace
void WidgetParticleRenderer::Initialize(ID3D11Device* device) {
    Check(device->CreateVertexShader(TreeVS, sizeof(TreeVS), nullptr, &treeVS_));
    Check(device->CreateVertexShader(BloomVS, sizeof(BloomVS), nullptr, &bloomVS_));
    Check(device->CreatePixelShader(TreePS, sizeof(TreePS), nullptr, &treePS_));
    Check(device->CreatePixelShader(BloomPS, sizeof(BloomPS), nullptr, &bloomPS_));
    D3D11_BLEND_DESC blend{};
    blend.RenderTarget[0] = {TRUE,
                             D3D11_BLEND_ONE,
                             D3D11_BLEND_ONE,
                             D3D11_BLEND_OP_ADD,
                             D3D11_BLEND_ONE,
                             D3D11_BLEND_ONE,
                             D3D11_BLEND_OP_ADD,
                             D3D11_COLOR_WRITE_ENABLE_ALL};
    Check(device->CreateBlendState(&blend, &additive_));
    D3D11_SAMPLER_DESC sample{};
    sample.AddressU = sample.AddressV = sample.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    sample.Filter = D3D11_FILTER_MIN_MAG_MIP_LINEAR;
    sample.MaxLOD = D3D11_FLOAT32_MAX;
    sample.ComparisonFunc = D3D11_COMPARISON_NEVER;
    Check(device->CreateSamplerState(&sample, &sampler_));
    D3D11_BUFFER_DESC buffer{32, D3D11_USAGE_DEFAULT, D3D11_BIND_CONSTANT_BUFFER};
    Check(device->CreateBuffer(&buffer, nullptr, &constants_));
}
void WidgetParticleRenderer::Resize(ID3D11Device* device, ID2D1DeviceContext* dc, unsigned w, unsigned h) {
    D3D11_TEXTURE2D_DESC desc{w,
                              h,
                              0,
                              1,
                              DXGI_FORMAT_R16G16B16A16_FLOAT,
                              {1, 0},
                              D3D11_USAGE_DEFAULT,
                              D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE,
                              0,
                              D3D11_RESOURCE_MISC_GENERATE_MIPS};
    Ptr<ID3D11Texture2D> texture;
    Check(device->CreateTexture2D(&desc, nullptr, &texture));
    Check(device->CreateRenderTargetView(texture.Get(), nullptr, &emission_));
    Check(device->CreateShaderResourceView(texture.Get(), nullptr, &lights_));
    desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    desc.MipLevels = 1;
    desc.MiscFlags = 0;
    Check(device->CreateTexture2D(&desc, nullptr, &texture));
    Check(device->CreateRenderTargetView(texture.Get(), nullptr, &output_));
    Ptr<IDXGISurface> surface;
    Check(texture.As(&surface));
    const auto props = D2D1::BitmapProperties1(D2D1_BITMAP_OPTIONS_NONE,
                                               D2D1::PixelFormat(desc.Format, D2D1_ALPHA_MODE_PREMULTIPLIED));
    Check(dc->CreateBitmapFromDxgiSurface(surface.Get(), &props, &image_));
    width_ = w;
    height_ = h;
}
ID2D1Bitmap* WidgetParticleRenderer::Render(ID3D11Device* device, ID3D11DeviceContext* context, ID2D1DeviceContext* dc,
                                            const WidgetParticles& p, unsigned w, unsigned h, double time) {
    if (!treeVS_)
        Initialize(device);
    if (width_ != w || height_ != h)
        Resize(device, dc, w, h);
    if (!instances_ || p.seed != previous_.seed || p.count != previous_.count || p.snow != previous_.snow) {
        const auto data = Generate(p);
        D3D11_BUFFER_DESC desc{static_cast<UINT>(data.size() * sizeof(Instance)),
                               D3D11_USAGE_IMMUTABLE,
                               D3D11_BIND_SHADER_RESOURCE,
                               0,
                               D3D11_RESOURCE_MISC_BUFFER_STRUCTURED,
                               sizeof(Instance)};
        D3D11_SUBRESOURCE_DATA source{data.data()};
        Ptr<ID3D11Buffer> buffer;
        Check(device->CreateBuffer(&desc, &source, &buffer));
        Check(device->CreateShaderResourceView(buffer.Get(), nullptr, &instances_));
    }
    if (p.target != previous_.target) {
        start_ = previous_.target ? time : 0;
        burst_ = time - 10;
    } else if (p.burst != previous_.burst)
        burst_ = time;
    previous_ = p;
    const float fw = static_cast<float>(w), fh = static_cast<float>(h), age = static_cast<float>(time - start_);
    const float values[] = {fw,
                            fh,
                            age,
                            static_cast<float>(time - burst_),
                            p.yaw + age * p.speed,
                            p.tilt,
                            p.bloom,
                            std::min(1.f, fw / fh * 1.36f)};
    context->ClearState();
    context->UpdateSubresource(constants_.Get(), 0, nullptr, values, 0, 0);
    context->VSSetConstantBuffers(0, 1, constants_.GetAddressOf());
    context->PSSetConstantBuffers(0, 1, constants_.GetAddressOf());
    const D3D11_VIEWPORT viewport{0, 0, fw, fh, 0, 1};
    context->RSSetViewports(1, &viewport);
    const float zero[4]{};
    context->ClearRenderTargetView(emission_.Get(), zero);
    context->OMSetRenderTargets(1, emission_.GetAddressOf(), nullptr);
    context->OMSetBlendState(additive_.Get(), nullptr, UINT_MAX);
    context->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);
    context->VSSetShader(treeVS_.Get(), nullptr, 0);
    context->PSSetShader(treePS_.Get(), nullptr, 0);
    context->VSSetShaderResources(0, 1, instances_.GetAddressOf());
    context->DrawInstanced(4, p.count + p.snow, 0, 0);
    context->OMSetRenderTargets(1, output_.GetAddressOf(), nullptr);
    context->OMSetBlendState(nullptr, nullptr, UINT_MAX);
    context->GenerateMips(lights_.Get());
    context->VSSetShader(bloomVS_.Get(), nullptr, 0);
    context->PSSetShader(bloomPS_.Get(), nullptr, 0);
    context->PSSetShaderResources(1, 1, lights_.GetAddressOf());
    context->PSSetSamplers(0, 1, sampler_.GetAddressOf());
    context->Draw(3, 0);
    context->ClearState();
    return image_.Get();
}
} // namespace kongdesktop::platform::windows
