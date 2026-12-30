#pragma once
#include "apps/shell/plugins/widget_catalog.h"
#include "platform/windows/widget_ui/widget_gpu_presenter.h"
#include "platform/windows/widget_ui/plugin_view.h"
#include <windows.h>
#include "core/performance/performance_metrics.h"
#include "core/weather/weather.h"
#include <memory>
#include <optional>
#include <functional>
namespace kongdesktop::shell::plugins {
// A transparent desktop window must not receive a package fallback panel.
enum class WidgetBackground {
    Fallback,
    Ready,
    Transparent
};
struct WidgetInputOptions {
    bool showCloseButton = false;
    // Only unlocked standalone desktop windows supply a native move handler.
    void (*beginMove)(HWND, POINT) = nullptr;
};
struct WidgetRuntimeStats {
    uint64_t commits = 0, layouts = 0, repaints = 0, samples = 0;
    uint64_t requests = 0, ipcBytes = 0, cpu100ns = 0, workingSetBytes = 0, binaryPackets = 0, decodedBytes = 0;
};
struct Metrics {
    std::optional<double> cpu, memory, gpu, network;
    std::optional<double> memoryUsedBytes, memoryTotalBytes, networkUpload;
    std::optional<std::string> media, mediaArtist, mediaCover;
    std::optional<std::string> app, appName;
    std::optional<double> appWindowCount;
    std::optional<bool> appForeground;
    std::optional<bool> mediaPlaying;
    std::optional<std::string> weatherCondition, calendar, docker, storage;
    std::optional<double> weather, weatherHumidity, calendarWeekday;
    std::optional<std::string> weatherCity, weatherSource;
    std::optional<double> weatherUpdatedAt;
    std::optional<bool> weatherIsDay, weatherStale;
    void ApplyWeather(const weather::Snapshot& value, bool stale = false) {
        weather = value.temperature;
        weatherHumidity = value.humidity;
        weatherCondition = value.condition;
        weatherCity = value.cityName.empty() ? value.location.name : value.cityName;
        weatherSource = value.source == weather::Source::MetNorway ? "MET Norway" : "QWeather";
        weatherUpdatedAt = static_cast<double>(value.updatedAt);
        weatherIsDay = value.isDay;
        weatherStale = stale;
    }
    static Metrics From(const performance::Snapshot& value) {
        Metrics result{value.cpu, value.memory, value.gpu, value.download};
        if (value.totalMemory) {
            result.memoryUsedBytes = static_cast<double>(value.usedMemory);
            result.memoryTotalBytes = static_cast<double>(value.totalMemory);
        }
        result.networkUpload = value.upload;
        SYSTEMTIME now{};
        GetLocalTime(&now);
        char date[16]{};
        if (GetDateFormatA(LOCALE_INVARIANT, 0, &now, "yyyy-MM-dd", date, sizeof(date)))
            result.calendar = date;
        result.calendarWeekday = now.wDayOfWeek ? now.wDayOfWeek : 7;
        return result;
    }
};
struct LabelLayout {
    std::wstring text;
    platform::windows::WidgetRect bounds;
    platform::windows::WidgetLineMetrics natural;
    platform::windows::WidgetTextAlign align;
    platform::windows::WidgetTextWeight weight;
    float fontSize;
    std::optional<platform::windows::WidgetRect> clip;
};
// UI thread API. Each child has one bounded request slot and a replaceable display list.
class WidgetHost final {
  public:
    WidgetHost();
    ~WidgetHost();
    static bool CheckFirstFrame(const Package&);
    bool Start(HWND window, const Package& package, const std::string& statePath = {}, std::function<void()> wake = {},
               unsigned instance = 0);
    void Press(float x, float y);
    void Stop();
    void Swap(WidgetHost& other) noexcept {
        state_.swap(other.state_);
    }
    void PatrolArea(const RECT&, LONG, LONG, UINT);
    void Patrol(int direction);
    void Visible(bool visible);
    // Render one hidden first frame so embedded cards are ready before reveal.
    void Warm();
    void CircleExpanded(bool);
    bool CircleReady(bool) const;
    std::optional<platform::windows::CircleSummary> Circle() const;
    void Update(Metrics data);
    // Deterministic preview clock. Suppresses wall-clock animation scheduling.
    void ReplaySample(Metrics data, uint64_t time);
    void ReplayTime(uint64_t time, bool nativeOnly = false);
    void Settings(const std::string& json);
    void Theme(const std::string& json);
    void Click();
    void Hover(bool inside);
    std::optional<LRESULT> Input(HWND, UINT, WPARAM, LPARAM, WidgetInputOptions options = {});
    bool Navigate(UINT key, bool reverse = false, bool repeat = false);
    bool Wheel(float x, float y, float deltaY, WidgetInputOptions options = {});
    std::optional<LRESULT> Pointer(HWND, UINT message, LPARAM position, WidgetInputOptions options = {},
                                   unsigned dpi = 0);
    bool Draw(platform::windows::WidgetCanvas& canvas, float width, float height,
              std::vector<LabelLayout>* labels = nullptr, WidgetBackground background = WidgetBackground::Fallback);
    platform::windows::WidgetGpuFrame GpuFrame(float width, float height,
                                               WidgetBackground background = WidgetBackground::Transparent);
    void RenderPath(const char* path) const;
    bool TakeUpdate();
    bool InputPending() const;
    bool Failed() const;
    bool Active() const;
    // UI scheduler only. The clock bit is never added to the package permission mask.
    static constexpr unsigned SampleClock = 1u << 30;
    unsigned Subscriptions() const;
    WidgetRuntimeStats Stats() const;

  private:
    struct State;
    std::unique_ptr<State> state_;
};
} // namespace kongdesktop::shell::plugins
