#pragma once
#include <cstdint>
#include <memory>
#include <functional>
#include <string>
#include <vector>
#include <array>

struct ID2D1DeviceContext;
struct ID2D1Bitmap;
namespace kongdesktop::platform::windows {
struct WidgetRect {
    float x = 0, y = 0, width = 0, height = 0;
};
struct WidgetBitmap {
    unsigned width = 0, height = 0;
    std::vector<std::uint32_t> pixels;
};
struct WidgetGradientStop {
    float offset;
    std::uint32_t rgba;
};
struct WidgetLinearGradient {
    float startX = 0, startY = .5f, endX = 1, endY = .5f;
    bool linear = true;
    std::vector<WidgetGradientStop> stops;
};
struct WidgetVectorShape {
    std::vector<std::vector<float>> paths;
    std::vector<bool> closed;
    float width = 0;
    std::uint32_t rgba = 0;
    WidgetLinearGradient gradient;
    std::vector<std::vector<std::vector<float>>> clips;
};
struct WidgetVectorDrawing {
    float width = 0, height = 0;
    std::vector<WidgetVectorShape> shapes;
};
struct WidgetLineMetrics {
    float width = 0, height = 0; // Full natural size at this width, before trimming.
    float requiredHeight = 0;    // Height after an optional line limit.
    unsigned lines = 0;
    bool trimmed = false;
};
enum class WidgetTextAlign {
    Left,
    Center,
    Right
};
enum class WidgetTextWeight {
    Light = 300,
    Normal = 400,
    Medium = 500,
    Semibold = 600,
    Bold = 700
};
// Transparent foreground only. Glass is owned by WidgetMaterialRuntime.
// A live canvas retains its bitmap/brush and bounded text formats between draws;
// factories are weakly shared and released with the last canvas.
class WidgetCanvas final {
  public:
    unsigned WidgetDpi() const;
    WidgetCanvas();
    ~WidgetCanvas();
    WidgetCanvas(const WidgetCanvas&) = delete;
    WidgetCanvas& operator=(const WidgetCanvas&) = delete;
    bool Begin(float width, float height, unsigned dpi);
    bool Finish(WidgetBitmap&);
    bool BeginGpu(ID2D1DeviceContext*, unsigned width, unsigned height, unsigned dpi, ID2D1Bitmap* layer);
    long EndGpuDraw();
    bool Gpu() const;
    uint64_t LayerHits() const;
    uint64_t LayerBytes() const;
    void CachedLayer(unsigned slot, const std::shared_ptr<const void>& identity, const std::function<void()>& draw);
    void InViewport(WidgetRect dest, float width, float height, float opacity, const std::function<void()>& draw);
    bool DrawGpuLayer(WidgetRect);
    bool DrawParticles(WidgetRect r) {
        return DrawGpuLayer(r);
    }
    void Text(const std::wstring&, WidgetRect, float size, std::uint32_t rgb = 0xffffff, float alpha = 1,
              bool semibold = false, WidgetTextAlign align = WidgetTextAlign::Left);
    void Text(const std::wstring&, WidgetRect, float size, std::uint32_t rgb, float alpha, WidgetTextWeight,
              WidgetTextAlign align = WidgetTextAlign::Left);
    // Measures and draws the same no-wrap DirectWrite layout, clipped to the cell.
    WidgetLineMetrics SingleLine(const std::wstring&, WidgetRect, float size, std::uint32_t rgb, WidgetTextWeight,
                                 WidgetTextAlign, bool truncate);
    WidgetLineMetrics TextBlock(const std::wstring&, WidgetRect, float size, std::uint32_t rgb, WidgetTextWeight,
                                WidgetTextAlign, bool truncate, bool wrap, unsigned clamp);
    // An explicit print face for paper-style widgets; ordinary UI text keeps
    // the existing font policy and format/measurement caches.
    void SerifText(const std::wstring&, WidgetRect, float size, std::uint32_t rgb, float alpha = 1,
                   WidgetTextWeight = WidgetTextWeight::Normal, WidgetTextAlign align = WidgetTextAlign::Center);
    float MeasureText(const std::wstring&, float size, bool semibold = false);
    float MeasureText(const std::wstring&, float size, WidgetTextWeight);
    // Folds a text face around a horizontal hinge; restores the caller's transform.
    void FoldText(const std::wstring&, WidgetRect, float size, float hingeY, float verticalScale, std::uint32_t rgb,
                  float alpha, WidgetTextWeight, WidgetTextAlign align = WidgetTextAlign::Center);
    // Wrapped layouts are bounded and retained independently of the drawing surface.
    float MeasureWrappedText(const std::wstring&, float width, float size,
                             WidgetTextWeight weight = WidgetTextWeight::Normal,
                             WidgetTextAlign align = WidgetTextAlign::Left);
    void WrappedText(const std::wstring&, WidgetRect, float size, std::uint32_t rgb = 0xffffff, float alpha = 1,
                     WidgetTextWeight weight = WidgetTextWeight::Normal, WidgetTextAlign align = WidgetTextAlign::Left,
                     bool trim = false);
    void ScrollText(const std::wstring&, WidgetRect viewport, float size, float offset, std::uint32_t rgb = 0xffffff,
                    float alpha = 1);
    // Direct2D clip stack only; no extra surface, buffer or worker.
    bool PushClip(WidgetRect);
    void PopClip();
    // Global polygon clipping and per-command affine transform/opacity.
    bool BeginEffect(const std::array<float, 6>&, float opacity, const std::vector<std::array<float, 2>>& clip,
                     bool clipped);
    void EndEffect();
    // Shifts later drawing by (dx, dy) DIPs until the next Offset or Begin.
    void Offset(float dx, float dy);
    // Uniform local-coordinate scaling, combined with Offset. Reset to 1 after
    // the scoped group; no extra raster surface is created.
    void Scale(float value);
    void Rounded(WidgetRect, float radius, std::uint32_t rgb, float alpha = 1);
    bool LinearGradient(WidgetRect, float radius, const WidgetLinearGradient&);
    void DashedRounded(WidgetRect, float radius, std::uint32_t rgb, float alpha = 1, float thickness = 1);
    // The ellipse inscribed in the rect.
    void Ellipse(WidgetRect, std::uint32_t rgb, float alpha = 1);
    // Clockwise degrees from twelve o'clock; a 360-degree sweep draws a ring.
    void AnnularSector(float centerX, float centerY, float innerRadius, float outerRadius, float startDegrees,
                       float sweepDegrees, std::uint32_t rgb, float alpha = 1);
    void Line(float x, float y, float endX, float endY, std::uint32_t rgb, float alpha = 1, float thickness = 1);
    // A filled polygon of points {x0,y0,x1,y1,...}; round > 0 softens its
    // corners with a round-joined outline of that width (growing it by round/2).
    void Polygon(const std::vector<float>& points, std::uint32_t rgb, float alpha = 1, float round = 0);
    // PNG resources are prefiltered to their physical draw size. A canvas
    // retains at most 16 resources and two raster sizes per resource.
    bool ImageResource(unsigned id, WidgetRect);
    // Immutable premultiplied BGRA pixels prepared by the caller. No file I/O.
    bool ImageBitmap(std::shared_ptr<const WidgetBitmap>, WidgetRect, float opacity = 1, float radius = 0);
    bool Vector(std::shared_ptr<const WidgetVectorDrawing>, WidgetRect);
    std::size_t CachedDrawings() const;
    // Package PNG pixels. Fit is contain=0, cover=1, stretch=2. Centered in bounds.
    bool PackagedImage(std::shared_ptr<const WidgetBitmap>, WidgetRect, unsigned fit = 1, float opacity = 1,
                       float radius = 0);
    std::size_t CachedPackagedImages() const;
    std::size_t CachedPackagedVariants() const;
    // Bounded retained UI frames (rather than 256px icons), stretched into bounds.
    bool ImageFrame(std::shared_ptr<const WidgetBitmap>, WidgetRect, float opacity = 1, bool highQuality = false);
    std::size_t CachedImages() const;
    std::size_t CachedImageVariants() const;
    std::size_t CachedBitmaps() const;
    std::uint64_t SurfaceGeneration() const;

  private:
    void StartDraw();
    long EndDraw();
    struct State;
    std::unique_ptr<State> state_;
};
} // namespace kongdesktop::platform::windows
