#include "platform/windows/widget_ui/widget_canvas.h"
#include "platform/windows/widget_ui/ui_font.h"
#include "platform/windows/widget_ui/widget_text_layout.h"
#include <windows.h>
#include <d2d1_1.h>
#include <dwrite.h>
#include <wincodec.h>
#include <algorithm>
#include <cmath>
#include <map>
#include <tuple>
namespace kongdesktop::platform::windows {
namespace {
template <class T> struct Com {
    T* value = nullptr;
    ~Com() {
        Reset();
    }
    Com() = default;
    Com(const Com&) = delete;
    Com& operator=(const Com&) = delete;
    T* operator->() const {
        return value;
    }
    void Reset() {
        if (value)
            value->Release();
        value = nullptr;
    }
    T** Put() {
        Reset();
        return &value;
    }
};
struct Factories {
    Com<ID2D1Factory> draw;
    Com<IDWriteFactory> write;
    Com<IWICImagingFactory> imaging;
    bool Initialize() {
        return SUCCEEDED(D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, draw.Put())) &&
               SUCCEEDED(DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED, __uuidof(IDWriteFactory),
                                             reinterpret_cast<IUnknown**>(write.Put()))) &&
               SUCCEEDED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                                          IID_PPV_ARGS(imaging.Put())));
    }
};
// These objects have apartment/thread affinity; no process-wide strong owner.
std::shared_ptr<Factories> AcquireFactories() {
    thread_local std::weak_ptr<Factories> shared;
    auto result = shared.lock();
    if (!result) {
        result = std::make_shared<Factories>();
        if (!result->Initialize())
            return {};
        shared = result;
    }
    return result;
}
D2D1_RECT_F Rect(WidgetRect r) {
    return D2D1::RectF(r.x, r.y, r.x + r.width, r.y + r.height);
}
} // namespace
struct WidgetCanvas::State {
    D2D1_MATRIX_3X2_F effectPrevious{};
    bool effect = false, effectLayer = false;
    std::shared_ptr<Factories> factories;
    ID2D1Bitmap* gpuLayer = nullptr; // Borrowed for one draw.
    struct Layer {
        std::shared_ptr<const void> id;
        Com<ID2D1Bitmap1> bitmap;
        bool used = false;
    };
    std::array<Layer, 2> layers;
    uint64_t layerHits = 0;
    Com<IWICBitmap> bitmap;
    Com<ID2D1RenderTarget> target;
    Com<ID2D1SolidColorBrush> brush;
    using GradientKey = std::pair<bool, std::vector<std::pair<float, std::uint32_t>>>;
    std::map<GradientKey, std::unique_ptr<Com<ID2D1LinearGradientBrush>>> gradients;
    Com<ID2D1StrokeStyle> dashedStroke;
    Com<IDWriteRenderingParams> serifRendering;
    using Key = std::tuple<float, WidgetTextWeight, WidgetTextAlign, bool, bool>;
    using MetricKey = std::tuple<std::wstring, float, WidgetTextWeight, WidgetTextAlign, bool>;
    std::map<Key, std::unique_ptr<Com<IDWriteTextFormat>>> formats;
    std::map<MetricKey, float> metrics;
    using LineKey =
        std::tuple<std::wstring, float, float, float, WidgetTextWeight, WidgetTextAlign, bool, bool, unsigned>;
    struct LineLayout {
        Com<IDWriteTextLayout> layout;
        WidgetLineMetrics metrics;
    };
    std::map<LineKey, std::unique_ptr<LineLayout>> lines;
    using WrappedKey = std::tuple<std::wstring, float, float, float, WidgetTextWeight, WidgetTextAlign>;
    struct WrappedLayout {
        Com<IDWriteTextLayout> layout;
        float height = 0;
    };
    std::map<WrappedKey, std::unique_ptr<WrappedLayout>> wrappedLayouts;
    struct ResourceVariant {
        unsigned width = 0, height = 0;
        std::shared_ptr<Com<ID2D1Bitmap>> bitmap;
    };
    struct ResourceImage {
        unsigned width = 0, height = 0;
        std::vector<ResourceVariant> variants;
    };
    std::map<unsigned, ResourceImage> images;
    struct Image {
        std::shared_ptr<const WidgetBitmap> pixels;
        std::unique_ptr<Com<ID2D1Bitmap>> bitmap;
        bool used = false;
    };
    std::vector<Image> preparedImages;
    std::vector<Image> frameImages;
    struct PackageImage {
        std::shared_ptr<const WidgetBitmap> pixels;
        std::vector<ResourceVariant> variants;
        bool used = false;
    };
    std::vector<PackageImage> packageImages;
    struct VectorPath {
        std::unique_ptr<Com<ID2D1PathGeometry>> geometry;
        std::vector<std::unique_ptr<Com<ID2D1PathGeometry>>> clips;
    };
    struct VectorCache {
        std::shared_ptr<const WidgetVectorDrawing> drawing;
        std::vector<VectorPath> paths;
        bool used = false;
    };
    std::vector<VectorCache> drawings;
    unsigned width = 0, height = 0, dpi = 0;
    bool drawing = false;
    float scale = 1, offsetX = 0, offsetY = 0;
    unsigned clips = 0;
    std::uint64_t generation = 0;
    ~State() {
        if (drawing) {
            while (clips) {
                target->PopAxisAlignedClip();
                --clips;
            }
            target->EndDraw();
        }
    }
    void Color(std::uint32_t rgb, float alpha) {
        brush->SetColor(D2D1::ColorF(rgb, std::clamp(alpha, 0.f, 1.f)));
    }
    ID2D1LinearGradientBrush* GradientBrush(WidgetRect r, const WidgetLinearGradient& g) {
        if (g.stops.size() < 2 || g.stops.size() > 8)
            return nullptr;
        for (const float n : {g.startX, g.startY, g.endX, g.endY})
            if (!std::isfinite(n) || n < 0 || n > 1)
                return nullptr;
        if (g.startX == g.endX && g.startY == g.endY)
            return nullptr;
        GradientKey key{g.linear, {}};
        float previous = -1;
        std::vector<D2D1_GRADIENT_STOP> stops;
        for (const auto& stop : g.stops) {
            if (!std::isfinite(stop.offset) || stop.offset < previous || stop.offset < 0 || stop.offset > 1)
                return nullptr;
            previous = stop.offset;
            key.second.emplace_back(stop.offset, stop.rgba);
            stops.push_back({stop.offset, D2D1::ColorF(stop.rgba >> 8, (stop.rgba & 255) / 255.f)});
        }
        auto found = gradients.find(key);
        if (found == gradients.end()) {
            if (gradients.size() >= 32)
                gradients.clear();
            Com<ID2D1GradientStopCollection> collection;
            auto gradientBrush = std::make_unique<Com<ID2D1LinearGradientBrush>>();
            if (FAILED(target->CreateGradientStopCollection(stops.data(), static_cast<UINT>(stops.size()),
                                                            g.linear ? D2D1_GAMMA_1_0 : D2D1_GAMMA_2_2,
                                                            D2D1_EXTEND_MODE_CLAMP, collection.Put())) ||
                FAILED(target->CreateLinearGradientBrush(
                    D2D1::LinearGradientBrushProperties(D2D1::Point2F(0, 0), D2D1::Point2F(1, 0)), collection.value,
                    gradientBrush->Put())))
                return nullptr;
            found = gradients.emplace(std::move(key), std::move(gradientBrush)).first;
        }
        auto* gradientBrush = found->second->value;
        gradientBrush->SetStartPoint(D2D1::Point2F(r.x + g.startX * r.width, r.y + g.startY * r.height));
        gradientBrush->SetEndPoint(D2D1::Point2F(r.x + g.endX * r.width, r.y + g.endY * r.height));
        return gradientBrush;
    }
    IDWriteTextFormat* Format(float size, WidgetTextWeight weight, WidgetTextAlign align, std::wstring_view text,
                              bool serif = false) {
        const bool chinese = ui_font::IsChinese(text);
        const Key key{size, weight, align, chinese, serif};
        auto found = formats.find(key);
        if (found == formats.end()) {
            if (formats.size() >= 48)
                formats.clear();
            auto format = std::make_unique<Com<IDWriteTextFormat>>();
            // Lining figures keep every day/count digit on the same baseline.
            const auto face = serif ? (chinese ? L"SimSun" : L"Times New Roman") : ui_font::Family(text);
            if (FAILED(factories->write->CreateTextFormat(face, nullptr, static_cast<DWRITE_FONT_WEIGHT>(weight),
                                                          DWRITE_FONT_STYLE_NORMAL, DWRITE_FONT_STRETCH_NORMAL, size,
                                                          L"zh-CN", format->Put())))
                return nullptr;
            (*format)->SetWordWrapping(DWRITE_WORD_WRAPPING_NO_WRAP);
            (*format)->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_CENTER);
            (*format)->SetTextAlignment(align == WidgetTextAlign::Center  ? DWRITE_TEXT_ALIGNMENT_CENTER
                                        : align == WidgetTextAlign::Right ? DWRITE_TEXT_ALIGNMENT_TRAILING
                                                                          : DWRITE_TEXT_ALIGNMENT_LEADING);
            found = formats.emplace(key, std::move(format)).first;
        }
        return found->second->value;
    }
    const LineLayout* Line(const std::wstring& text, float cellWidth, float cellHeight, float size,
                           WidgetTextWeight weight, WidgetTextAlign align, bool truncate, bool wrap, unsigned clamp) {
        const LineKey key{text, cellWidth, cellHeight, size, weight, align, truncate, wrap, clamp};
        if (const auto found = lines.find(key); found != lines.end())
            return found->second.get();
        auto* format = Format(size, weight, align, text);
        if (!format)
            return nullptr;
        auto value = std::make_unique<LineLayout>();
        if (!widget_text::Layout(factories->write.value, format, text, cellWidth, cellHeight, wrap, clamp, truncate,
                                 value->layout.Put(), value->metrics))
            return nullptr;
        if (lines.size() >= 128)
            lines.clear();
        return lines.emplace(key, std::move(value)).first->second.get();
    }
    const WrappedLayout* Wrapped(const std::wstring& text, float wrapWidth, float maxHeight, float size,
                                 WidgetTextWeight weight, WidgetTextAlign align) {
        const WrappedKey key{text, wrapWidth, maxHeight, size, weight, align};
        if (const auto found = wrappedLayouts.find(key); found != wrappedLayouts.end())
            return found->second.get();
        const auto format = Format(size, weight, align, text);
        if (!format)
            return nullptr;
        auto value = std::make_unique<WrappedLayout>();
        DWRITE_TEXT_METRICS textMetrics{};
        if (FAILED(factories->write->CreateTextLayout(text.data(), static_cast<UINT32>(text.size()), format, wrapWidth,
                                                      maxHeight > 0 ? maxHeight : 100000.f, value->layout.Put())) ||
            FAILED(value->layout->SetWordWrapping(DWRITE_WORD_WRAPPING_EMERGENCY_BREAK)) ||
            FAILED(value->layout->SetParagraphAlignment(DWRITE_PARAGRAPH_ALIGNMENT_NEAR)))
            return nullptr;
        if (maxHeight > 0) {
            Com<IDWriteInlineObject> ellipsis;
            const DWRITE_TRIMMING trimming{DWRITE_TRIMMING_GRANULARITY_CHARACTER, 0, 0};
            if (FAILED(factories->write->CreateEllipsisTrimmingSign(format, ellipsis.Put())) ||
                FAILED(value->layout->SetTrimming(&trimming, ellipsis.value)))
                return nullptr;
        }
        if (FAILED(value->layout->GetMetrics(&textMetrics)))
            return nullptr;
        value->height = textMetrics.height;
        if (wrappedLayouts.size() >= 256)
            wrappedLayouts.clear();
        return wrappedLayouts.emplace(key, std::move(value)).first->second.get();
    }
};
unsigned WidgetCanvas::WidgetDpi() const {
    return state_->dpi;
}
WidgetCanvas::WidgetCanvas() : state_(std::make_unique<State>()) {}
WidgetCanvas::~WidgetCanvas() = default;
bool WidgetCanvas::Begin(float width, float height, unsigned dpi) {
    auto& s = *state_;
    if (Gpu() || s.drawing || !dpi || dpi > 768 || !std::isfinite(width) || !std::isfinite(height) || width <= 0 ||
        height <= 0)
        return false;
    const double pixelWidth = std::round(static_cast<double>(width) * dpi / 96),
                 pixelHeight = std::round(static_cast<double>(height) * dpi / 96);
    if (pixelWidth < 1 || pixelHeight < 1 || pixelWidth > 8192 || pixelHeight > 8192 ||
        pixelWidth * pixelHeight > 16777216)
        return false;
    if (!s.factories) {
        s.factories = AcquireFactories();
        if (!s.factories)
            return false;
    }
    const auto w = static_cast<unsigned>(pixelWidth), h = static_cast<unsigned>(pixelHeight);
    if (!s.target.value || s.width != w || s.height != h || s.dpi != dpi) {
        s.drawings.clear();
        s.packageImages.clear();
        s.images.clear();
        s.preparedImages.clear();
        s.frameImages.clear();
        s.gradients.clear();
        s.brush.Reset();
        s.target.Reset();
        s.bitmap.Reset();
        auto properties =
            D2D1::RenderTargetProperties(D2D1_RENDER_TARGET_TYPE_SOFTWARE,
                                         D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED),
                                         static_cast<float>(dpi), static_cast<float>(dpi));
        if (FAILED(s.factories->imaging->CreateBitmap(w, h, GUID_WICPixelFormat32bppPBGRA, WICBitmapCacheOnLoad,
                                                      s.bitmap.Put())) ||
            FAILED(s.factories->draw->CreateWicBitmapRenderTarget(s.bitmap.value, properties, s.target.Put())) ||
            FAILED(s.target->CreateSolidColorBrush(D2D1::ColorF(1, 1, 1, 1), s.brush.Put()))) {
            s.brush.Reset();
            s.target.Reset();
            s.bitmap.Reset();
            return false;
        }
        s.width = w;
        s.height = h;
        s.dpi = dpi;
        ++s.generation;
    }
    StartDraw();
    return true;
}
bool WidgetCanvas::Gpu() const {
    return state_->target.value && !state_->bitmap.value;
}
bool WidgetCanvas::BeginGpu(ID2D1DeviceContext* dc, unsigned width, unsigned height, unsigned dpi,
                            ID2D1Bitmap* gpuLayer) {
    auto& s = *state_;
    if (!dc || s.drawing || !width || !height || !dpi || s.bitmap.value)
        return false;
    if (!s.target.value) {
        // Paths and stroke styles must belong to the factory that created this device.
        s.factories = std::make_shared<Factories>();
        if (!s.factories->Initialize())
            return false;
        dc->GetFactory(s.factories->draw.Put());
        if (FAILED(dc->CreateSolidColorBrush(D2D1::ColorF(1, 1, 1, 1), s.brush.Put())))
            return false;
        dc->AddRef();
        s.target.value = dc;
        ++s.generation;
    }
    if (s.target.value != dc)
        return false;
    s.width = width;
    s.height = height;
    s.dpi = dpi;
    s.gpuLayer = gpuLayer;
    dc->SetDpi(static_cast<float>(dpi), static_cast<float>(dpi));
    StartDraw();
    return true;
}
uint64_t WidgetCanvas::LayerHits() const {
    return state_->layerHits;
}
uint64_t WidgetCanvas::LayerBytes() const {
    uint64_t bytes = 0;
    for (const auto& layer : state_->layers)
        if (layer.bitmap.value)
            bytes += uint64_t(state_->width) * state_->height * 4;
    return bytes;
}
void WidgetCanvas::CachedLayer(unsigned slot, const std::shared_ptr<const void>& identity,
                               const std::function<void()>& draw) {
    auto& s = *state_;
    const uint64_t bytes = uint64_t(s.width) * s.height * 4;
    if (!Gpu() || !identity || slot >= s.layers.size() || s.clips || s.effect || bytes * (slot + 1) > (8u << 20))
        return draw();
    D2D1_MATRIX_3X2_F transform;
    s.target->GetTransform(&transform);
    if (!D2D1::Matrix3x2F::ReinterpretBaseType(&transform)->IsIdentity())
        return draw();
    auto& layer = s.layers[slot];
    layer.used = true;
    // Admit only after the same immutable command group survived two frames.
    if (identity != layer.id) {
        layer.id = identity;
        layer.bitmap.Reset();
        return draw();
    }
    auto* dc = static_cast<ID2D1DeviceContext*>(s.target.value);
    if (!layer.bitmap.value) {
        const auto props = D2D1::BitmapProperties1(
            D2D1_BITMAP_OPTIONS_TARGET, D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED),
            static_cast<float>(s.dpi), static_cast<float>(s.dpi));
        if (FAILED(dc->CreateBitmap(D2D1::SizeU(s.width, s.height), nullptr, 0, &props, layer.bitmap.Put())))
            return draw();
        Com<ID2D1Image> previous;
        dc->GetTarget(previous.Put());
        dc->SetTarget(layer.bitmap.value);
        dc->Clear(D2D1::ColorF(0, 0, 0, 0));
        draw();
        dc->SetTarget(previous.value);
    } else
        ++s.layerHits;
    s.target->DrawBitmap(layer.bitmap.value);
}
void WidgetCanvas::InViewport(WidgetRect dest, float width, float height, float opacity,
                              const std::function<void()>& draw) {
    auto& s = *state_;
    if (!s.drawing || width <= 0 || height <= 0 || opacity <= 0 || !PushClip(dest))
        return;
    D2D1_MATRIX_3X2_F previous;
    s.target->GetTransform(&previous);
    if (opacity < 1)
        s.target->PushLayer(D2D1::LayerParameters(D2D1::InfiniteRect(), nullptr, D2D1_ANTIALIAS_MODE_PER_PRIMITIVE,
                                                  D2D1::Matrix3x2F::Identity(), opacity),
                            nullptr);
    s.target->SetTransform(D2D1::Matrix3x2F::Scale(dest.width / width, dest.height / height) *
                           D2D1::Matrix3x2F::Translation(dest.x, dest.y) * previous);
    draw();
    s.target->SetTransform(previous);
    if (opacity < 1)
        s.target->PopLayer();
    PopClip();
}
bool WidgetCanvas::DrawGpuLayer(WidgetRect bounds) {
    auto& s = *state_;
    if (!s.drawing || !s.gpuLayer)
        return false;
    s.target->DrawBitmap(s.gpuLayer, Rect(bounds));
    return true;
}
void WidgetCanvas::StartDraw() {
    auto& s = *state_;
    s.scale = 1;
    s.offsetX = s.offsetY = 0;
    s.target->BeginDraw();
    s.target->SetTransform(D2D1::Matrix3x2F::Identity());
    s.target->Clear(D2D1::ColorF(0, 0, 0, 0));
    for (auto& layer : s.layers)
        layer.used = false;
    for (auto& drawing : s.drawings)
        drawing.used = false;
    for (auto& image : s.packageImages)
        image.used = false;
    for (auto& image : s.preparedImages)
        image.used = false;
    for (auto& image : s.frameImages)
        image.used = false;
    s.target->SetTextAntialiasMode(D2D1_TEXT_ANTIALIAS_MODE_GRAYSCALE);
    s.drawing = true;
}
long WidgetCanvas::EndGpuDraw() {
    return Gpu() ? EndDraw() : E_UNEXPECTED;
}
long WidgetCanvas::EndDraw() {
    auto& s = *state_;
    if (!s.drawing)
        return E_UNEXPECTED;
    s.gpuLayer = nullptr;
    for (auto& layer : s.layers)
        if (!layer.used) {
            layer.id.reset();
            layer.bitmap.Reset();
        }
    while (s.clips)
        PopClip();
    s.drawing = false;
    const auto hr = s.target->EndDraw();
    if (FAILED(hr)) {
        s.drawings.clear();
        s.packageImages.clear();
        s.images.clear();
        s.preparedImages.clear();
        s.frameImages.clear();
        s.gradients.clear();
        s.target.Reset();
        s.brush.Reset();
        return hr;
    }
    s.preparedImages.erase(
        std::remove_if(s.preparedImages.begin(), s.preparedImages.end(), [](const auto& image) { return !image.used; }),
        s.preparedImages.end());
    s.frameImages.erase(
        std::remove_if(s.frameImages.begin(), s.frameImages.end(), [](const auto& image) { return !image.used; }),
        s.frameImages.end());
    s.packageImages.erase(
        std::remove_if(s.packageImages.begin(), s.packageImages.end(), [](const auto& image) { return !image.used; }),
        s.packageImages.end());
    s.drawings.erase(std::remove_if(s.drawings.begin(), s.drawings.end(), [](const auto& d) { return !d.used; }),
                     s.drawings.end());
    return S_OK;
}
bool WidgetCanvas::Finish(WidgetBitmap& out) {
    auto& s = *state_;
    if (!s.bitmap.value || FAILED(EndDraw()))
        return false;
    out.width = s.width;
    out.height = s.height;
    // CopyPixels overwrites the entire frame. Keep the existing storage on same-size draws.
    out.pixels.resize(static_cast<std::size_t>(s.width) * s.height);
    if (SUCCEEDED(s.bitmap->CopyPixels(nullptr, s.width * 4, static_cast<UINT>(out.pixels.size() * 4),
                                       reinterpret_cast<BYTE*>(out.pixels.data()))))
        return true;
    std::fill(out.pixels.begin(), out.pixels.end(), 0);
    return false;
}
void WidgetCanvas::Text(const std::wstring& text, WidgetRect r, float size, std::uint32_t rgb, float alpha,
                        bool semibold, WidgetTextAlign align) {
    Text(text, r, size, rgb, alpha, semibold ? WidgetTextWeight::Semibold : WidgetTextWeight::Normal, align);
}
void WidgetCanvas::Text(const std::wstring& text, WidgetRect r, float size, std::uint32_t rgb, float alpha,
                        WidgetTextWeight weight, WidgetTextAlign align) {
    auto& s = *state_;
    if (!s.drawing || text.empty() || r.width <= 0 || r.height <= 0 || !std::isfinite(size) || size <= 0)
        return;
    const auto format = s.Format(size, weight, align, text);
    if (!format)
        return;
    const auto draw = [&](WidgetRect bounds) {
        s.target->DrawText(text.data(), static_cast<UINT32>(text.size()), format, Rect(bounds), s.brush.value,
                           D2D1_DRAW_TEXT_OPTIONS_CLIP);
    };
    // Keep glyph edges crisp at small sizes; the transparent surface already
    // provides enough contrast without a second offset glyph pass.
    s.Color(0, .12f * alpha);
    auto shadow = r;
    shadow.y += 1;
    draw(shadow);
    s.Color(rgb, alpha);
    draw(r);
}
WidgetLineMetrics WidgetCanvas::SingleLine(const std::wstring& text, WidgetRect r, float size, std::uint32_t rgb,
                                           WidgetTextWeight weight, WidgetTextAlign align, bool truncate) {
    return TextBlock(text, r, size, rgb, weight, align, truncate, false, 0);
}
WidgetLineMetrics WidgetCanvas::TextBlock(const std::wstring& text, WidgetRect r, float size, std::uint32_t rgb,
                                          WidgetTextWeight weight, WidgetTextAlign align, bool truncate, bool wrap,
                                          unsigned clamp) {
    auto& s = *state_;
    if (!s.drawing || text.empty() || !std::isfinite(size) || size <= 0 || !std::isfinite(r.x) || !std::isfinite(r.y) ||
        !std::isfinite(r.width) || !std::isfinite(r.height) || r.width < 0 || r.height < 0)
        return {};
    const auto* line = s.Line(text, r.width, r.height, size, weight, align, truncate, wrap, clamp);
    if (!line)
        return {};
    if (r.width > 0 && r.height > 0) {
        s.target->PushAxisAlignedClip(Rect(r), D2D1_ANTIALIAS_MODE_ALIASED);
        s.Color(0, .12f);
        s.target->DrawTextLayout(D2D1::Point2F(r.x, r.y + 1), line->layout.value, s.brush.value,
                                 D2D1_DRAW_TEXT_OPTIONS_CLIP);
        s.Color(rgb, 1);
        s.target->DrawTextLayout(D2D1::Point2F(r.x, r.y), line->layout.value, s.brush.value,
                                 D2D1_DRAW_TEXT_OPTIONS_CLIP);
        s.target->PopAxisAlignedClip();
    }
    return line->metrics;
}
void WidgetCanvas::SerifText(const std::wstring& text, WidgetRect r, float size, std::uint32_t rgb, float alpha,
                             WidgetTextWeight weight, WidgetTextAlign align) {
    auto& s = *state_;
    if (!s.drawing || text.empty() || r.width <= 0 || r.height <= 0 || !std::isfinite(size) || size <= 0)
        return;
    const auto format = s.Format(size, weight, align, text, true);
    if (!format)
        return;
    // Default small-size serif rendering can change glyph coverage when an
    // integer-pixel move is represented as fractional DIPs (e.g. 144 DPI).
    // Keep the print face on one natural symmetric rasterization path, and
    // restore the caller's parameters so ordinary UI fonts remain unchanged.
    if (!s.serifRendering.value) {
        Com<IDWriteRenderingParams> defaults;
        if (SUCCEEDED(s.factories->write->CreateRenderingParams(defaults.Put())))
            s.factories->write->CreateCustomRenderingParams(
                defaults->GetGamma(), defaults->GetEnhancedContrast(), 0, DWRITE_PIXEL_GEOMETRY_FLAT,
                DWRITE_RENDERING_MODE_NATURAL_SYMMETRIC, s.serifRendering.Put());
    }
    Com<IDWriteRenderingParams> previous;
    s.target->GetTextRenderingParams(previous.Put());
    if (s.serifRendering.value)
        s.target->SetTextRenderingParams(s.serifRendering.value);
    s.Color(rgb, alpha);
    s.target->DrawText(text.data(), static_cast<UINT32>(text.size()), format, Rect(r), s.brush.value,
                       D2D1_DRAW_TEXT_OPTIONS_CLIP);
    s.target->SetTextRenderingParams(previous.value);
}
void WidgetCanvas::FoldText(const std::wstring& text, WidgetRect bounds, float size, float hingeY, float verticalScale,
                            std::uint32_t rgb, float alpha, WidgetTextWeight weight, WidgetTextAlign align) {
    auto& s = *state_;
    if (!s.drawing || !std::isfinite(hingeY) || !std::isfinite(verticalScale) || verticalScale <= .01f)
        return;
    D2D1_MATRIX_3X2_F previous;
    s.target->GetTransform(&previous);
    s.target->SetTransform(D2D1::Matrix3x2F::Scale(1, std::min(1.f, verticalScale), D2D1::Point2F(0, hingeY)) *
                           previous);
    Text(text, bounds, size, rgb, alpha, weight, align);
    s.target->SetTransform(previous);
}
float WidgetCanvas::MeasureText(const std::wstring& text, float size, bool semibold) {
    return MeasureText(text, size, semibold ? WidgetTextWeight::Semibold : WidgetTextWeight::Normal);
}
float WidgetCanvas::MeasureText(const std::wstring& text, float size, WidgetTextWeight weight) {
    auto& s = *state_;
    if (!s.drawing || text.empty() || !std::isfinite(size) || size <= 0)
        return 0;
    const auto key = State::MetricKey{text, size, weight, WidgetTextAlign::Left, ui_font::IsChinese(text)};
    if (const auto found = s.metrics.find(key); found != s.metrics.end())
        return found->second;
    const auto format = s.Format(size, weight, WidgetTextAlign::Left, text);
    if (!format)
        return 0;
    Com<IDWriteTextLayout> layout;
    DWRITE_TEXT_METRICS metrics{};
    if (FAILED(s.factories->write->CreateTextLayout(text.data(), static_cast<UINT32>(text.size()), format, 100000,
                                                    10000, layout.Put())) ||
        FAILED(layout->GetMetrics(&metrics)))
        return 0;
    const auto value = metrics.widthIncludingTrailingWhitespace;
    if (s.metrics.size() >= 512)
        s.metrics.clear();
    s.metrics.emplace(key, value);
    return value;
}
float WidgetCanvas::MeasureWrappedText(const std::wstring& text, float width, float size, WidgetTextWeight weight,
                                       WidgetTextAlign align) {
    auto& s = *state_;
    if (!s.drawing || text.empty() || !std::isfinite(width) || width <= 0 || !std::isfinite(size) || size <= 0)
        return 0;
    const auto layout = s.Wrapped(text, width, 0, size, weight, align);
    return layout ? layout->height : 0;
}
void WidgetCanvas::WrappedText(const std::wstring& text, WidgetRect r, float size, std::uint32_t rgb, float alpha,
                               WidgetTextWeight weight, WidgetTextAlign align, bool trim) {
    auto& s = *state_;
    if (!s.drawing || text.empty() || !std::isfinite(r.x) || !std::isfinite(r.y) || !std::isfinite(r.width) ||
        r.width <= 0 || !std::isfinite(r.height) || r.height <= 0 || !std::isfinite(size) || size <= 0 ||
        !std::isfinite(alpha) || alpha <= 0)
        return;
    const auto layout = s.Wrapped(text, r.width, trim ? r.height : 0, size, weight, align);
    if (!layout)
        return;
    s.target->PushAxisAlignedClip(Rect(r), D2D1_ANTIALIAS_MODE_ALIASED);
    s.Color(0, .12f * alpha);
    s.target->DrawTextLayout(D2D1::Point2F(r.x, r.y + 1), layout->layout.value, s.brush.value,
                             D2D1_DRAW_TEXT_OPTIONS_CLIP);
    s.Color(rgb, alpha);
    s.target->DrawTextLayout(D2D1::Point2F(r.x, r.y), layout->layout.value, s.brush.value, D2D1_DRAW_TEXT_OPTIONS_CLIP);
    s.target->PopAxisAlignedClip();
}
void WidgetCanvas::ScrollText(const std::wstring& text, WidgetRect viewport, float size, float offset,
                              std::uint32_t rgb, float alpha) {
    auto& s = *state_;
    if (!s.drawing || viewport.width <= 0 || viewport.height <= 0 || !std::isfinite(offset))
        return;
    const float width = std::max(viewport.width, MeasureText(text, size));
    offset = std::clamp(offset, 0.f, std::max(0.f, width - viewport.width));
    s.target->PushAxisAlignedClip(Rect(viewport), D2D1_ANTIALIAS_MODE_ALIASED);
    Text(text, {viewport.x - offset, viewport.y, width, viewport.height}, size, rgb, alpha);
    s.target->PopAxisAlignedClip();
}
bool WidgetCanvas::PushClip(WidgetRect bounds) {
    auto& s = *state_;
    if (!s.drawing || !std::isfinite(bounds.x) || !std::isfinite(bounds.y) || !std::isfinite(bounds.width) ||
        !std::isfinite(bounds.height) || bounds.width < 0 || bounds.height < 0)
        return false;
    s.target->PushAxisAlignedClip(Rect(bounds), D2D1_ANTIALIAS_MODE_ALIASED);
    ++s.clips;
    return true;
}
bool WidgetCanvas::BeginEffect(const std::array<float, 6>& matrix, float opacity,
                               const std::vector<std::array<float, 2>>& clip, bool clipped) {
    auto& s = *state_;
    if (!s.drawing || s.effect || !std::isfinite(opacity) || opacity <= 0 || opacity > 1 ||
        (clipped && clip.size() < 3) ||
        std::any_of(matrix.begin(), matrix.end(), [](float v) { return !std::isfinite(v); }))
        return false;
    s.target->GetTransform(&s.effectPrevious);
    Com<ID2D1PathGeometry> geometry;
    if (clipped) {
        Com<ID2D1GeometrySink> sink;
        if (clip.size() > 288 || FAILED(s.factories->draw->CreatePathGeometry(geometry.Put())) ||
            FAILED(geometry->Open(sink.Put())))
            return false;
        sink->BeginFigure(D2D1::Point2F(clip[0][0], clip[0][1]), D2D1_FIGURE_BEGIN_FILLED);
        for (size_t i = 1; i < clip.size(); ++i)
            sink->AddLine(D2D1::Point2F(clip[i][0], clip[i][1]));
        sink->EndFigure(D2D1_FIGURE_END_CLOSED);
        if (FAILED(sink->Close()))
            return false;
    }
    s.effectLayer = clipped || opacity < 1;
    if (s.effectLayer)
        s.target->PushLayer(D2D1::LayerParameters(D2D1::InfiniteRect(), geometry.value,
                                                  D2D1_ANTIALIAS_MODE_PER_PRIMITIVE, D2D1::Matrix3x2F::Identity(),
                                                  opacity),
                            nullptr);
    s.target->SetTransform(D2D1::Matrix3x2F(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]) *
                           s.effectPrevious);
    s.effect = true;
    return true;
}
void WidgetCanvas::EndEffect() {
    auto& s = *state_;
    if (!s.drawing || !s.effect)
        return;
    s.target->SetTransform(s.effectPrevious);
    if (s.effectLayer)
        s.target->PopLayer();
    s.effect = false;
}
void WidgetCanvas::Offset(float dx, float dy) {
    auto& s = *state_;
    if (!s.drawing || !std::isfinite(dx) || !std::isfinite(dy))
        return;
    s.offsetX = dx;
    s.offsetY = dy;
    s.target->SetTransform(D2D1::Matrix3x2F(s.scale, 0, 0, s.scale, dx * s.scale, dy * s.scale));
}
void WidgetCanvas::Scale(float value) {
    auto& s = *state_;
    if (!s.drawing || !std::isfinite(value) || value <= 0)
        return;
    s.scale = value;
    s.target->SetTransform(D2D1::Matrix3x2F(value, 0, 0, value, s.offsetX * value, s.offsetY * value));
}
void WidgetCanvas::PopClip() {
    auto& s = *state_;
    if (!s.drawing || !s.clips)
        return;
    s.target->PopAxisAlignedClip();
    --s.clips;
}
void WidgetCanvas::Rounded(WidgetRect r, float radius, std::uint32_t rgb, float alpha) {
    auto& s = *state_;
    if (!s.drawing || r.width <= 0 || r.height <= 0)
        return;
    s.Color(rgb, alpha);
    s.target->FillRoundedRectangle(D2D1::RoundedRect(Rect(r), radius, radius), s.brush.value);
}
bool WidgetCanvas::LinearGradient(WidgetRect r, float radius, const WidgetLinearGradient& g) {
    auto& s = *state_;
    if (!s.drawing || !std::isfinite(r.x) || !std::isfinite(r.y) || !std::isfinite(r.width) ||
        !std::isfinite(r.height) || r.width <= 0 || r.height <= 0 || !std::isfinite(radius) || radius < 0 ||
        g.stops.size() < 2 || g.stops.size() > 8)
        return false;
    for (const float value : {g.startX, g.startY, g.endX, g.endY})
        if (!std::isfinite(value) || value < 0 || value > 1)
            return false;
    if (g.startX == g.endX && g.startY == g.endY)
        return false;
    auto* brush = s.GradientBrush(r, g);
    if (!brush)
        return false;
    radius = std::min(radius, std::min(r.width, r.height) / 2);
    s.target->FillRoundedRectangle(D2D1::RoundedRect(Rect(r), radius, radius), brush);
    return true;
}
void WidgetCanvas::DashedRounded(WidgetRect r, float radius, std::uint32_t rgb, float alpha, float thickness) {
    auto& s = *state_;
    if (!s.drawing || r.width <= 0 || r.height <= 0 || thickness <= 0)
        return;
    if (!s.dashedStroke.value) {
        const float dashes[]{4, 3};
        const auto style = D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND,
                                                       D2D1_LINE_JOIN_ROUND, 10, D2D1_DASH_STYLE_CUSTOM, 0);
        if (FAILED(s.factories->draw->CreateStrokeStyle(style, dashes, 2, s.dashedStroke.Put())))
            return;
    }
    s.Color(rgb, alpha);
    s.target->DrawRoundedRectangle(D2D1::RoundedRect(Rect(r), radius, radius), s.brush.value, thickness,
                                   s.dashedStroke.value);
}
void WidgetCanvas::Ellipse(WidgetRect r, std::uint32_t rgb, float alpha) {
    auto& s = *state_;
    if (!s.drawing || r.width <= 0 || r.height <= 0)
        return;
    s.Color(rgb, alpha);
    s.target->FillEllipse(
        D2D1::Ellipse(D2D1::Point2F(r.x + r.width / 2, r.y + r.height / 2), r.width / 2, r.height / 2), s.brush.value);
}
void WidgetCanvas::AnnularSector(float centerX, float centerY, float innerRadius, float outerRadius, float startDegrees,
                                 float sweepDegrees, std::uint32_t rgb, float alpha) {
    auto& s = *state_;
    if (!s.drawing || !std::isfinite(centerX) || !std::isfinite(centerY) || !std::isfinite(innerRadius) ||
        !std::isfinite(outerRadius) || !std::isfinite(startDegrees) || !std::isfinite(sweepDegrees) ||
        !std::isfinite(alpha) || innerRadius < 0 || outerRadius <= innerRadius || sweepDegrees <= 0 ||
        sweepDegrees > 360)
        return;
    Com<ID2D1PathGeometry> geometry;
    Com<ID2D1GeometrySink> sink;
    if (FAILED(s.factories->draw->CreatePathGeometry(geometry.Put())) || FAILED(geometry->Open(sink.Put())))
        return;
    startDegrees = std::remainder(startDegrees, 360.f);
    const auto point = [&](float radius, float degrees) {
        const float angle = degrees * 3.14159265358979323846f / 180;
        return D2D1::Point2F(centerX + std::sin(angle) * radius, centerY - std::cos(angle) * radius);
    };
    const int arcs = static_cast<int>(std::ceil(sweepDegrees / 180));
    const float step = sweepDegrees / arcs;
    sink->SetFillMode(D2D1_FILL_MODE_WINDING);
    sink->BeginFigure(point(outerRadius, startDegrees), D2D1_FIGURE_BEGIN_FILLED);
    for (int i = 1; i <= arcs; ++i)
        sink->AddArc(D2D1::ArcSegment(point(outerRadius, startDegrees + i * step),
                                      D2D1::SizeF(outerRadius, outerRadius), 0, D2D1_SWEEP_DIRECTION_CLOCKWISE,
                                      D2D1_ARC_SIZE_SMALL));
    if (innerRadius > 0) {
        sink->AddLine(point(innerRadius, startDegrees + sweepDegrees));
        for (int i = arcs - 1; i >= 0; --i)
            sink->AddArc(D2D1::ArcSegment(point(innerRadius, startDegrees + i * step),
                                          D2D1::SizeF(innerRadius, innerRadius), 0,
                                          D2D1_SWEEP_DIRECTION_COUNTER_CLOCKWISE, D2D1_ARC_SIZE_SMALL));
    } else
        sink->AddLine(D2D1::Point2F(centerX, centerY));
    sink->EndFigure(D2D1_FIGURE_END_CLOSED);
    if (FAILED(sink->Close()))
        return;
    s.Color(rgb, alpha);
    s.target->FillGeometry(geometry.value, s.brush.value);
}
void WidgetCanvas::Polygon(const std::vector<float>& points, std::uint32_t rgb, float alpha, float round) {
    auto& s = *state_;
    if (!s.drawing || points.size() < 6 || points.size() % 2 || !std::isfinite(alpha) || !std::isfinite(round) ||
        round < 0)
        return;
    for (const float value : points)
        if (!std::isfinite(value))
            return;
    Com<ID2D1PathGeometry> geometry;
    Com<ID2D1GeometrySink> sink;
    if (FAILED(s.factories->draw->CreatePathGeometry(geometry.Put())) || FAILED(geometry->Open(sink.Put())))
        return;
    sink->SetFillMode(D2D1_FILL_MODE_WINDING);
    sink->BeginFigure(D2D1::Point2F(points[0], points[1]), D2D1_FIGURE_BEGIN_FILLED);
    for (std::size_t i = 2; i < points.size(); i += 2)
        sink->AddLine(D2D1::Point2F(points[i], points[i + 1]));
    sink->EndFigure(D2D1_FIGURE_END_CLOSED);
    if (FAILED(sink->Close()))
        return;
    s.Color(rgb, alpha);
    if (round <= 0) {
        s.target->FillGeometry(geometry.value, s.brush.value);
        return;
    }
    // Fill and outline in one layer so the overlap is not drawn twice.
    Com<ID2D1StrokeStyle> stroke;
    if (FAILED(s.factories->draw->CreateStrokeStyle(
            D2D1::StrokeStyleProperties(D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND, D2D1_CAP_STYLE_ROUND,
                                        D2D1_LINE_JOIN_ROUND),
            nullptr, 0, stroke.Put()))) {
        s.target->FillGeometry(geometry.value, s.brush.value);
        return;
    }
    Com<ID2D1PathGeometry> outline;
    Com<ID2D1GeometrySink> widened;
    if (SUCCEEDED(s.factories->draw->CreatePathGeometry(outline.Put())) && SUCCEEDED(outline->Open(widened.Put())) &&
        SUCCEEDED(geometry->Widen(round, stroke.value, nullptr, D2D1_DEFAULT_FLATTENING_TOLERANCE, widened.value)) &&
        SUCCEEDED(widened->Close())) {
        Com<ID2D1PathGeometry> merged;
        Com<ID2D1GeometrySink> union_;
        if (SUCCEEDED(s.factories->draw->CreatePathGeometry(merged.Put())) && SUCCEEDED(merged->Open(union_.Put())) &&
            SUCCEEDED(geometry->CombineWithGeometry(outline.value, D2D1_COMBINE_MODE_UNION, nullptr, union_.value)) &&
            SUCCEEDED(union_->Close())) {
            s.target->FillGeometry(merged.value, s.brush.value);
            return;
        }
    }
    s.target->FillGeometry(geometry.value, s.brush.value);
}
void WidgetCanvas::Line(float x, float y, float endX, float endY, std::uint32_t rgb, float alpha, float thickness) {
    auto& s = *state_;
    if (!s.drawing)
        return;
    s.Color(rgb, alpha);
    s.target->DrawLine(D2D1::Point2F(x, y), D2D1::Point2F(endX, endY), s.brush.value, thickness);
}
std::uint64_t WidgetCanvas::SurfaceGeneration() const {
    return state_->generation;
}
std::size_t WidgetCanvas::CachedImages() const {
    return state_->images.size();
}
std::size_t WidgetCanvas::CachedImageVariants() const {
    std::size_t count = 0;
    for (const auto& entry : state_->images)
        count += entry.second.variants.size();
    return count;
}
std::size_t WidgetCanvas::CachedBitmaps() const {
    return state_->preparedImages.size();
}
bool WidgetCanvas::ImageBitmap(std::shared_ptr<const WidgetBitmap> pixels, WidgetRect bounds, float opacity,
                               float radius) {
    auto& s = *state_;
    if (!s.drawing || !pixels || !pixels->width || !pixels->height || pixels->width > 256 || pixels->height > 256 ||
        pixels->pixels.size() != static_cast<std::size_t>(pixels->width) * pixels->height ||
        !std::isfinite(bounds.width) || !std::isfinite(bounds.height) || bounds.width <= 0 || bounds.height <= 0 ||
        !std::isfinite(opacity))
        return false;
    auto found = std::find_if(s.preparedImages.begin(), s.preparedImages.end(),
                              [&](const auto& image) { return image.pixels == pixels; });
    if (found == s.preparedImages.end()) {
        if (s.preparedImages.size() >= 128) {
            const auto unused = std::find_if(s.preparedImages.begin(), s.preparedImages.end(),
                                             [](const auto& image) { return !image.used; });
            if (unused == s.preparedImages.end())
                return false;
            s.preparedImages.erase(unused);
        }
        auto image = std::make_unique<Com<ID2D1Bitmap>>();
        const auto props = D2D1::BitmapProperties(
            D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
        if (FAILED(s.target->CreateBitmap(D2D1::SizeU(pixels->width, pixels->height), pixels->pixels.data(),
                                          pixels->width * 4, props, image->Put())))
            return false;
        s.preparedImages.push_back({std::move(pixels), std::move(image), true});
        found = std::prev(s.preparedImages.end());
    }
    found->used = true;
    const auto size = found->bitmap->value->GetSize();
    const float scale = std::min(bounds.width / size.width, bounds.height / size.height);
    const float width = size.width * scale, height = size.height * scale;
    bounds.x += (bounds.width - width) / 2;
    bounds.y += (bounds.height - height) / 2;
    bounds.width = width;
    bounds.height = height;
    const auto alpha = std::clamp(opacity, 0.f, 1.f);
    const auto destination = Rect(bounds);
    if (radius > 0) {
        Com<ID2D1BitmapBrush> imageBrush;
        const auto brushProperties = D2D1::BrushProperties(
            alpha, D2D1::Matrix3x2F::Scale(scale, scale) * D2D1::Matrix3x2F::Translation(bounds.x, bounds.y));
        if (SUCCEEDED(s.target->CreateBitmapBrush(found->bitmap->value, D2D1::BitmapBrushProperties(), brushProperties,
                                                  imageBrush.Put()))) {
            radius = std::min(radius, std::min(width, height) / 2);
            s.target->FillRoundedRectangle(D2D1::RoundedRect(destination, radius, radius), imageBrush.value);
            return true;
        }
    }
    // Icons are cached a little larger than drawn; high-quality cubic keeps
    // them sharp when scaled down. Older render targets fall back to linear.
    Com<ID2D1DeviceContext> context;
    if (SUCCEEDED(s.target->QueryInterface(__uuidof(ID2D1DeviceContext), reinterpret_cast<void**>(context.Put()))) &&
        context.value)
        context->DrawBitmap(found->bitmap->value, &destination, alpha, D2D1_INTERPOLATION_MODE_HIGH_QUALITY_CUBIC,
                            nullptr, nullptr);
    else
        s.target->DrawBitmap(found->bitmap->value, destination, alpha, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR);
    return true;
}
std::size_t WidgetCanvas::CachedDrawings() const {
    return state_->drawings.size();
}
bool WidgetCanvas::Vector(std::shared_ptr<const WidgetVectorDrawing> drawing, WidgetRect bounds) {
    auto& s = *state_;
    if (!s.drawing || !drawing || !std::isfinite(drawing->width) || !std::isfinite(drawing->height) ||
        drawing->width < 1 || drawing->height < 1 || drawing->width > 2048 || drawing->height > 2048 ||
        drawing->shapes.size() > 128 || !std::isfinite(bounds.x) || !std::isfinite(bounds.y) ||
        !std::isfinite(bounds.width) || !std::isfinite(bounds.height) || bounds.width <= 0 || bounds.height <= 0)
        return false;
    auto found =
        std::find_if(s.drawings.begin(), s.drawings.end(), [&](const auto& d) { return d.drawing == drawing; });
    if (found == s.drawings.end()) {
        if (s.drawings.size() >= 16)
            return false;
        State::VectorCache cache;
        cache.drawing = drawing;
        size_t values = 0;
        const auto geometry = [&](const std::vector<std::vector<float>>& paths, const std::vector<bool>& closed) {
            auto result = std::make_unique<Com<ID2D1PathGeometry>>();
            Com<ID2D1GeometrySink> sink;
            if (paths.size() > 32 || FAILED(s.factories->draw->CreatePathGeometry(result->Put())) ||
                FAILED((*result)->Open(sink.Put())))
                return decltype(result){};
            sink->SetFillMode(D2D1_FILL_MODE_WINDING);
            for (size_t i = 0; i < paths.size(); ++i) {
                const auto& points = paths[i];
                values += points.size();
                if (points.size() < 2 || points.size() % 2 || values > 8192)
                    return decltype(result){};
                for (const auto n : points)
                    if (!std::isfinite(n) || std::abs(n) > 8192)
                        return decltype(result){};
                sink->BeginFigure(D2D1::Point2F(points[0], points[1]), D2D1_FIGURE_BEGIN_FILLED);
                for (size_t j = 2; j < points.size(); j += 2)
                    sink->AddLine(D2D1::Point2F(points[j], points[j + 1]));
                sink->EndFigure(closed.empty() || closed[i] ? D2D1_FIGURE_END_CLOSED : D2D1_FIGURE_END_OPEN);
            }
            if (FAILED(sink->Close()))
                return decltype(result){};
            return result;
        };
        for (const auto& shape : drawing->shapes) {
            if (shape.closed.size() != shape.paths.size() || shape.clips.size() > 8 || !std::isfinite(shape.width) ||
                shape.width < 0 || shape.width > 64)
                return false;
            State::VectorPath path;
            path.geometry = geometry(shape.paths, shape.closed);
            if (!path.geometry)
                return false;
            for (const auto& clip : shape.clips) {
                auto g = geometry(clip, {});
                if (!g)
                    return false;
                path.clips.push_back(std::move(g));
            }
            cache.paths.push_back(std::move(path));
        }
        s.drawings.push_back(std::move(cache));
        found = std::prev(s.drawings.end());
    }
    found->used = true;
    D2D1_MATRIX_3X2_F previous;
    s.target->GetTransform(&previous);
    s.target->SetTransform(D2D1::Matrix3x2F::Scale(bounds.width / drawing->width, bounds.height / drawing->height) *
                           D2D1::Matrix3x2F::Translation(bounds.x, bounds.y) * previous);
    s.target->PushAxisAlignedClip(D2D1::RectF(0, 0, drawing->width, drawing->height),
                                  D2D1_ANTIALIAS_MODE_PER_PRIMITIVE);
    for (size_t i = 0; i < drawing->shapes.size(); ++i) {
        const auto& shape = drawing->shapes[i];
        const auto& path = found->paths[i];
        for (const auto& clip : path.clips)
            s.target->PushLayer(D2D1::LayerParameters(D2D1::InfiniteRect(), clip->value), nullptr);
        ID2D1Brush* brush = s.brush.value;
        if (shape.gradient.stops.empty())
            s.Color(shape.rgba >> 8, (shape.rgba & 255) / 255.f);
        else {
            D2D1_RECT_F rect{};
            path.geometry->value->GetBounds(nullptr, &rect);
            brush =
                s.GradientBrush({rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top}, shape.gradient);
        }
        if (brush) {
            if (shape.width > 0)
                s.target->DrawGeometry(path.geometry->value, brush, shape.width);
            else
                s.target->FillGeometry(path.geometry->value, brush);
        }
        for (size_t j = 0; j < path.clips.size(); ++j)
            s.target->PopLayer();
    }
    s.target->PopAxisAlignedClip();
    s.target->SetTransform(previous);
    return true;
}
std::size_t WidgetCanvas::CachedPackagedImages() const {
    return state_->packageImages.size();
}
std::size_t WidgetCanvas::CachedPackagedVariants() const {
    std::size_t count = 0;
    for (const auto& image : state_->packageImages)
        count += image.variants.size();
    return count;
}
bool WidgetCanvas::PackagedImage(std::shared_ptr<const WidgetBitmap> pixels, WidgetRect bounds, unsigned fit,
                                 float opacity, float radius) {
    auto& s = *state_;
    if (!s.drawing || !pixels || !pixels->width || !pixels->height || pixels->width > 1024 || pixels->height > 1024 ||
        fit > 2 || pixels->pixels.size() != static_cast<std::size_t>(pixels->width) * pixels->height ||
        !std::isfinite(bounds.x) || !std::isfinite(bounds.y) || !std::isfinite(bounds.width) ||
        !std::isfinite(bounds.height) || bounds.width <= 0 || bounds.height <= 0 || bounds.width > 4096 ||
        bounds.height > 4096 || !std::isfinite(opacity) || !std::isfinite(radius) || radius < 0)
        return false;
    auto found = std::find_if(s.packageImages.begin(), s.packageImages.end(),
                              [&](const auto& image) { return image.pixels == pixels; });
    if (found == s.packageImages.end()) {
        if (s.packageImages.size() >= 16)
            return false;
        s.packageImages.push_back({pixels, {}, true});
        found = std::prev(s.packageImages.end());
    }
    found->used = true;
    const float sw = static_cast<float>(pixels->width), sh = static_cast<float>(pixels->height);
    float sx = bounds.width / sw, sy = bounds.height / sh;
    if (fit != 2)
        sx = sy = fit == 0 ? std::min(sx, sy) : std::max(sx, sy);
    const float width = sw * sx, height = sh * sy;
    const WidgetRect imageBounds{bounds.x + (bounds.width - width) / 2, bounds.y + (bounds.height - height) / 2, width,
                                 height};
    // Prefilter the complete image at its current physical draw scale.
    const auto rw = static_cast<UINT>(
        std::clamp(std::ceil(static_cast<double>(width) * s.dpi / 96), 1., static_cast<double>(pixels->width)));
    const auto rh = static_cast<UINT>(
        std::clamp(std::ceil(static_cast<double>(height) * s.dpi / 96), 1., static_cast<double>(pixels->height)));
    ID2D1Bitmap* bitmap = nullptr;
    for (const auto& variant : found->variants)
        if (variant.width == rw && variant.height == rh) {
            bitmap = variant.bitmap->value;
            break;
        }
    if (!bitmap) {
        // Only immutable package art is shared. A weak index never keeps a device,
        // an instance or a texture alive. Compare full pixels on a cold lookup.
        struct SharedArt {
            ID2D1Device* device;
            unsigned width, height;
            std::weak_ptr<const WidgetBitmap> source;
            std::weak_ptr<Com<ID2D1Bitmap>> texture;
        };
        static thread_local std::vector<SharedArt> art;
        std::shared_ptr<Com<ID2D1Bitmap>> prepared;
        Com<ID2D1Device> device;
        if (Gpu()) {
            static_cast<ID2D1DeviceContext*>(s.target.value)->GetDevice(device.Put());
            art.erase(std::remove_if(art.begin(), art.end(),
                                     [](const auto& item) { return item.source.expired() || item.texture.expired(); }),
                      art.end());
            for (const auto& item : art) {
                if (item.device != device.value || item.width != rw || item.height != rh)
                    continue;
                const auto original = item.source.lock();
                if (original && original->width == pixels->width && original->height == pixels->height &&
                    original->pixels == pixels->pixels) {
                    prepared = item.texture.lock();
                    if (prepared)
                        break;
                }
            }
        }
        if (!prepared) {
            Com<IWICBitmap> source;
            Com<IWICBitmapScaler> scaler;
            if (FAILED(s.factories->imaging->CreateBitmapFromMemory(
                    pixels->width, pixels->height, GUID_WICPixelFormat32bppPBGRA, pixels->width * 4,
                    static_cast<UINT>(pixels->pixels.size() * 4),
                    reinterpret_cast<BYTE*>(const_cast<uint32_t*>(pixels->pixels.data())), source.Put())))
                return false;
            IWICBitmapSource* filtered = source.value;
            if (rw < pixels->width || rh < pixels->height) {
                if (FAILED(s.factories->imaging->CreateBitmapScaler(scaler.Put())) ||
                    FAILED(scaler->Initialize(source.value, rw, rh, WICBitmapInterpolationModeFant)))
                    return false;
                filtered = scaler.value;
            }
            prepared = std::make_shared<Com<ID2D1Bitmap>>();
            const auto properties = D2D1::BitmapProperties(
                D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
            if (FAILED(s.target->CreateBitmapFromWicBitmap(filtered, &properties, prepared->Put())))
                return false;
            if (device.value && art.size() < 128)
                art.push_back({device.value, rw, rh, pixels, prepared});
        }
        if (found->variants.size() == 2)
            found->variants.erase(found->variants.begin());
        bitmap = prepared->value;
        found->variants.push_back({rw, rh, std::move(prepared)});
    }
    const auto size = bitmap->GetSize();
    Com<ID2D1BitmapBrush> brush;
    const auto properties = D2D1::BrushProperties(std::clamp(opacity, 0.f, 1.f),
                                                  D2D1::Matrix3x2F::Scale(width / size.width, height / size.height) *
                                                      D2D1::Matrix3x2F::Translation(imageBounds.x, imageBounds.y));
    if (FAILED(s.target->CreateBitmapBrush(bitmap, D2D1::BitmapBrushProperties(), properties, brush.Put())))
        return false;
    // Contain rounds the fitted image. Cover and stretch round the full cell.
    const auto destination = fit == 0 ? imageBounds : bounds;
    radius = std::min(radius, std::min(destination.width, destination.height) / 2);
    s.target->FillRoundedRectangle(D2D1::RoundedRect(Rect(destination), radius, radius), brush.value);
    return true;
}
bool WidgetCanvas::ImageFrame(std::shared_ptr<const WidgetBitmap> pixels, WidgetRect bounds, float opacity,
                              bool highQuality) {
    auto& s = *state_;
    if (!s.drawing || !pixels || !pixels->width || !pixels->height || pixels->width > 8192 || pixels->height > 8192 ||
        static_cast<std::uint64_t>(pixels->width) * pixels->height > 16777216 ||
        pixels->pixels.size() != static_cast<std::size_t>(pixels->width) * pixels->height || !std::isfinite(bounds.x) ||
        !std::isfinite(bounds.y) || !std::isfinite(bounds.width) || !std::isfinite(bounds.height) ||
        bounds.width <= 0 || bounds.height <= 0 || !std::isfinite(opacity))
        return false;
    auto found = std::find_if(s.frameImages.begin(), s.frameImages.end(),
                              [&](const auto& image) { return image.pixels == pixels; });
    if (found == s.frameImages.end()) {
        if (s.frameImages.size() >= 8) {
            const auto unused =
                std::find_if(s.frameImages.begin(), s.frameImages.end(), [](const auto& image) { return !image.used; });
            if (unused == s.frameImages.end())
                return false;
            s.frameImages.erase(unused);
        }
        auto image = std::make_unique<Com<ID2D1Bitmap>>();
        const auto props = D2D1::BitmapProperties(
            D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
        if (FAILED(s.target->CreateBitmap(D2D1::SizeU(pixels->width, pixels->height), pixels->pixels.data(),
                                          pixels->width * 4, props, image->Put())))
            return false;
        s.frameImages.push_back({std::move(pixels), std::move(image), true});
        found = std::prev(s.frameImages.end());
    }
    found->used = true;
    if (highQuality) {
        Com<ID2D1DeviceContext> context;
        if (SUCCEEDED(
                s.target->QueryInterface(__uuidof(ID2D1DeviceContext), reinterpret_cast<void**>(context.Put()))) &&
            context.value) {
            context->DrawBitmap(found->bitmap->value, Rect(bounds), std::clamp(opacity, 0.f, 1.f),
                                D2D1_INTERPOLATION_MODE_HIGH_QUALITY_CUBIC, nullptr, nullptr);
            return true;
        }
    }
    s.target->DrawBitmap(found->bitmap->value, Rect(bounds), std::clamp(opacity, 0.f, 1.f),
                         D2D1_BITMAP_INTERPOLATION_MODE_LINEAR);
    return true;
}
bool WidgetCanvas::ImageResource(unsigned id, WidgetRect bounds) {
    auto& s = *state_;
    if (!s.drawing || !id || id > 65535 || !std::isfinite(bounds.x) || !std::isfinite(bounds.y) ||
        !std::isfinite(bounds.width) || !std::isfinite(bounds.height) || bounds.width <= 0 || bounds.height <= 0 ||
        !std::isfinite(bounds.x + bounds.width) || !std::isfinite(bounds.y + bounds.height))
        return false;
    auto found = s.images.find(id);
    if (found == s.images.end() && s.images.size() >= 16)
        return false;
    UINT sourceWidth = found == s.images.end() ? 0 : found->second.width;
    UINT sourceHeight = found == s.images.end() ? 0 : found->second.height;
    UINT rasterWidth = 0, rasterHeight = 0;
    WidgetRect destination;
    const auto fit = [&] {
        const float sourceW = static_cast<float>(sourceWidth), sourceH = static_cast<float>(sourceHeight);
        const float scale = std::min(bounds.width / sourceW, bounds.height / sourceH);
        const float width = sourceW * scale, height = sourceH * scale;
        destination = {bounds.x + (bounds.width - width) / 2, bounds.y + (bounds.height - height) / 2, width, height};
        // Filtering works on physical pixels. Fractional DIP bounds need the
        // next whole pixel; D2D only performs the final subpixel placement.
        rasterWidth = static_cast<UINT>(
            std::clamp(std::ceil(static_cast<double>(width) * s.dpi / 96), 1.0, static_cast<double>(sourceWidth)));
        rasterHeight = static_cast<UINT>(
            std::clamp(std::ceil(static_cast<double>(height) * s.dpi / 96), 1.0, static_cast<double>(sourceHeight)));
    };
    ID2D1Bitmap* image = nullptr;
    if (found != s.images.end()) {
        fit();
        for (const auto& variant : found->second.variants)
            if (variant.width == rasterWidth && variant.height == rasterHeight) {
                image = variant.bitmap->value;
                break;
            }
    }
    if (!image) {
        const auto module = GetModuleHandleW(nullptr);
        const auto resource = FindResourceW(module, MAKEINTRESOURCEW(id), RT_RCDATA);
        const DWORD bytes = resource ? SizeofResource(module, resource) : 0;
        const auto data = resource ? LoadResource(module, resource) : nullptr;
        auto* buffer = data ? static_cast<BYTE*>(LockResource(data)) : nullptr;
        if (!buffer || !bytes || bytes > 1024 * 1024)
            return false;
        Com<IWICStream> stream;
        Com<IWICBitmapDecoder> decoder;
        Com<IWICBitmapFrameDecode> frame;
        Com<IWICFormatConverter> converter;
        Com<IWICBitmapScaler> scaler;
        if (FAILED(s.factories->imaging->CreateStream(stream.Put())) ||
            FAILED(stream->InitializeFromMemory(buffer, bytes)) ||
            FAILED(s.factories->imaging->CreateDecoderFromStream(stream.value, nullptr, WICDecodeMetadataCacheOnLoad,
                                                                 decoder.Put())) ||
            FAILED(decoder->GetFrame(0, frame.Put())) || FAILED(frame->GetSize(&sourceWidth, &sourceHeight)) ||
            !sourceWidth || !sourceHeight || sourceWidth > 1024 || sourceHeight > 1024 ||
            FAILED(s.factories->imaging->CreateFormatConverter(converter.Put())) ||
            FAILED(converter->Initialize(frame.value, GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, nullptr,
                                         0, WICBitmapPaletteTypeCustom)))
            return false;
        fit();
        IWICBitmapSource* pixels = converter.value;
        if (rasterWidth < sourceWidth || rasterHeight < sourceHeight) {
            // Fant integrates source-pixel coverage while shrinking. Convert
            // to premultiplied alpha first so transparent RGB cannot fringe.
            if (FAILED(s.factories->imaging->CreateBitmapScaler(scaler.Put())) ||
                FAILED(scaler->Initialize(pixels, rasterWidth, rasterHeight, WICBitmapInterpolationModeFant)))
                return false;
            pixels = scaler.value;
        }
        auto bitmap = std::make_unique<Com<ID2D1Bitmap>>();
        const auto properties = D2D1::BitmapProperties(
            D2D1::PixelFormat(DXGI_FORMAT_B8G8R8A8_UNORM, D2D1_ALPHA_MODE_PREMULTIPLIED), 96, 96);
        if (FAILED(s.target->CreateBitmapFromWicBitmap(pixels, &properties, bitmap->Put())))
            return false;
        if (found == s.images.end())
            found = s.images.emplace(id, State::ResourceImage{sourceWidth, sourceHeight, {}}).first;
        auto& variants = found->second.variants;
        if (variants.size() == 2)
            variants.erase(variants.begin());
        image = bitmap->value;
        variants.push_back({rasterWidth, rasterHeight, std::move(bitmap)});
    }
    s.target->DrawBitmap(image, Rect(destination), 1, D2D1_BITMAP_INTERPOLATION_MODE_LINEAR);
    return true;
}
} // namespace kongdesktop::platform::windows
