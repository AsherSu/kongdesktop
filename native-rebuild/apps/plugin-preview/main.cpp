#include "apps/shell/plugins/widget_host.h"
#include "apps/shell/plugins/widget_storage.h"
#include "apps/shell/plugins/plugin_runtime_log.h"
#include "apps/shell/plugins/widget_patrol.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/widget_ui/native_widget_window.h"
#include "platform/windows/performance/performance_monitor.h"
#include "platform/windows/text_util.h"
#include "vendor/nlohmann/json.hpp"
#include <objbase.h>
#include <filesystem>
#include <fstream>
#include <iostream>

namespace {
using namespace kongdesktop::shell::plugins;
using namespace kongdesktop::platform::windows;
constexpr UINT Sample = WM_APP + 1;
struct Preview {
    HWND window = nullptr;
    WidgetHost host;
    WidgetPatrol patrol;
    bool roam = false;
    WidgetInputOptions input;
    std::unique_ptr<WidgetGpuPresenter> gpu;
    WidgetCanvas canvas;
    WidgetBitmap bitmap;
    bool transparent = false;
    uint32_t background = 0x0b1220;
    int captureWidth = 0, captureHeight = 0, captureDpi = 0;
    std::vector<LabelLayout> labels;
    void Report() const {
        auto lines = nlohmann::json::array();
        for (const auto& line : labels) {
            const auto& box = line.bounds;
            const auto& metrics = line.natural;
            const auto align = line.align == WidgetTextAlign::Left    ? "left"
                               : line.align == WidgetTextAlign::Right ? "right"
                                                                      : "center";
            lines.push_back({{"text", kongdesktop::text::Utf8(line.text)},
                             {"x", box.x},
                             {"y", box.y},
                             {"width", box.width},
                             {"height", box.height},
                             {"naturalWidth", metrics.width},
                             {"naturalHeight", metrics.height},
                             {"trimmed", metrics.trimmed},
                             {"clip", line.clip ? nlohmann::json::array(
                                                      {line.clip->x, line.clip->y, line.clip->width, line.clip->height})
                                                : nlohmann::json(nullptr)},
                             {"lines", metrics.lines},
                             {"requiredHeight", metrics.requiredHeight},
                             {"align", align},
                             {"weight", static_cast<int>(line.weight)},
                             {"fontSize", line.fontSize}});
        }
        std::cout << lines.dump() << '\n';
    }
    PerformanceMonitor monitor{[this] { PostMessageW(window, Sample, 0, 0); }};
    bool Draw() {
        RECT r{};
        GetClientRect(window, &r);
        if (r.right <= 0 || r.bottom <= 0)
            return false;
        const auto dpi = captureDpi ? static_cast<unsigned>(captureDpi) : GetDpiForWindow(window);
        const float width = captureDpi ? static_cast<float>(captureWidth) : static_cast<float>(r.right) * 96 / dpi;
        const float height = captureDpi ? static_cast<float>(captureHeight) : static_cast<float>(r.bottom) * 96 / dpi;
        if (!canvas.Begin(width, height, dpi))
            return false;
        if (!transparent)
            canvas.Rounded({0, 0, width, height}, 0, background);
        const bool ok = host.Draw(canvas, width, height, captureDpi ? &labels : nullptr);
        return canvas.Finish(bitmap) && ok;
    }
    BITMAPINFO Info() const {
        BITMAPINFO info{};
        auto& header = info.bmiHeader;
        header.biSize = sizeof(header);
        header.biWidth = static_cast<LONG>(bitmap.width);
        header.biHeight = -static_cast<LONG>(bitmap.height);
        header.biPlanes = 1;
        header.biBitCount = 32;
        return info;
    }
    bool Save(const wchar_t* path) {
        auto header = Info().bmiHeader;
        BITMAPFILEHEADER file{};
        file.bfType = 0x4d42;
        file.bfOffBits = sizeof(file) + sizeof(header);
        const auto bytes = static_cast<DWORD>(bitmap.pixels.size() * 4);
        file.bfSize = file.bfOffBits + bytes;
        std::ofstream out(std::filesystem::path(path), std::ios::binary);
        out.write(reinterpret_cast<const char*>(&file), sizeof(file));
        out.write(reinterpret_cast<const char*>(&header), sizeof(header));
        out.write(reinterpret_cast<const char*>(bitmap.pixels.data()), bytes);
        return out.good();
    }
    static LRESULT CALLBACK Procedure(HWND w, UINT message, WPARAM wp, LPARAM lp) {
        auto* p = reinterpret_cast<Preview*>(GetWindowLongPtrW(w, GWLP_USERDATA));
        if (message == WM_NCCREATE) {
            p = static_cast<Preview*>(reinterpret_cast<CREATESTRUCTW*>(lp)->lpCreateParams);
            p->window = w;
            SetWindowLongPtrW(w, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(p));
        }
        if (!p)
            return DefWindowProcW(w, message, wp, lp);
        if (p->roam && p->patrol.Event(p->host, w, message, wp, lp, false, !IsIconic(w)))
            return 0;
        if (const auto result = p->host.Input(w, message, wp, lp, p->input))
            return *result;
        switch (message) {
        case WM_MOVE:
        case WM_DISPLAYCHANGE:
            if (p->gpu)
                p->gpu->RefreshRate(WidgetRefreshRate(w));
            break;
        case WM_SIZE:
            p->monitor.SetActive(wp != SIZE_MINIMIZED);
            p->host.Visible(wp != SIZE_MINIMIZED);
            if (p->gpu)
                p->gpu->Visible(wp != SIZE_MINIMIZED);
            InvalidateRect(w, nullptr, FALSE);
            return 0;
        case WM_MOUSEMOVE: {
            TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE, w, 0};
            TrackMouseEvent(&track);
            break;
        }
        case Sample:
            if (auto value = p->monitor.Latest()) {
                auto metrics = Metrics::From(*value);
                if (p->host.Subscriptions() & (1u << 10))
                    metrics.storage = StorageReading();
                p->host.Update(std::move(metrics));
            } else
                p->host.Update({});
            return 0;
        case NativeWidgetWindow::UpdateMessage:
            if (p->host.TakeUpdate())
                InvalidateRect(w, nullptr, FALSE);
            if (p->host.Failed()) {
                p->gpu.reset();
                SetWindowTextW(w, L"脚本错误 · 请运行 cli.mjs check");
            }
            return 0;
        case WidgetGpuPresenter::Ready: {
            WidgetGpuResult result;
            if (p->gpu && p->gpu->Take(result)) {
                if (FAILED(result.error)) {
                    std::cerr << "DComp failed, switching to software: " << result.error << '\n';
                    p->gpu.reset();
                    InvalidateRect(w, nullptr, FALSE);
                } else if (result.accepted)
                    result.accepted();
            }
            return 0;
        }
        case WM_PAINT: {
            PAINTSTRUCT ps{};
            auto dc = BeginPaint(w, &ps);
            if (p->gpu && !p->host.Failed()) {
                RECT rect{};
                GetClientRect(w, &rect);
                const auto dpi = GetDpiForWindow(w);
                const float scale = 96.f / dpi;
                auto frame = p->host.GpuFrame(rect.right * scale, rect.bottom * scale, WidgetBackground::Fallback);
                if (frame.paint) {
                    p->gpu->Submit(std::move(frame), rect.right, rect.bottom, dpi);
                    EndPaint(w, &ps);
                    return 0;
                }
            }
            p->Draw();
            if (!p->bitmap.pixels.empty()) {
                auto info = p->Info();
                SetDIBitsToDevice(dc, 0, 0, p->bitmap.width, p->bitmap.height, 0, 0, 0, p->bitmap.height,
                                  p->bitmap.pixels.data(), &info, DIB_RGB_COLORS);
            }
            EndPaint(w, &ps);
            return 0;
        }
        case WM_DESTROY:
            p->gpu.reset();
            p->monitor.Stop();
            p->host.Stop();
            PostQuitMessage(0);
            return 0;
        default:
            break;
        }
        return DefWindowProcW(w, message, wp, lp);
    }
};
// Standalone desktop preview. It never registers a package in the user's catalog.
int PetPreview(const Package& package) {
    if ((!package.gameInput && package.webAssets.empty()) || !WidgetHost::CheckFirstFrame(package))
        return 6;
    const kongdesktop::widget::Limits limits{package.width,  package.height, package.width,
                                             package.height, package.width,  package.height};
    WidgetHost host;
    WidgetPatrol patrol;
    NativeWidgetWindow* view = nullptr;
    auto prefs = kongdesktop::widget::Defaults(limits);
    prefs.transparent = true;
    prefs.enabled = true;
    WidgetWindowPorts ports;
    ports.glass = ports.hoverPane = ports.showCloseButton = false;
    ports.draw = [&](WidgetCanvas& c, float w, float h) { host.Draw(c, w, h, nullptr, WidgetBackground::Transparent); };
    if (package.webAssets.empty())
        ports.gpuFrame = [&](float w, float h) { return host.GpuFrame(w, h, WidgetBackground::Transparent); };
    ports.contentVisibilityChanged = [&](bool visible) { host.Visible(visible); };
    ports.update = [&] {
        if (host.Failed()) {
            PostQuitMessage(6);
            return;
        }
        if (host.TakeUpdate())
            view->Paint();
    };
    ports.action = [&](WidgetAction action, const auto&) {
        if (action == WidgetAction::Close)
            PostQuitMessage(0);
        if (action == WidgetAction::Lock) {
            prefs = view->Bounds();
            prefs.locked = !prefs.locked;
            view->Configure(prefs);
        }
    };
    ports.event = [&](HWND hwnd, UINT message, WPARAM key, LPARAM flags) -> std::optional<LRESULT> {
        if (package.roam && patrol.Event(host, hwnd, message, key, flags, prefs.locked, view->ContentVisible()))
            return 0;
        if (message == WM_KEYDOWN && key == VK_ESCAPE) {
            PostQuitMessage(0);
            return 0;
        }
        return host.Input(hwnd, message, key, flags, {false, prefs.locked ? nullptr : NativeWidgetWindow::BeginMove});
    };
    NativeWidgetWindow window(GetModuleHandleW(nullptr), kongdesktop::text::Wide(package.name), limits,
                              std::move(ports));
    view = &window;
    if (!window.Configure(prefs) || !window.Start())
        return 4;
    if (!host.Start(window.Handle(), package)) {
        window.Stop();
        return 5;
    }
    host.Visible(window.ContentVisible());
    window.Paint();
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    patrol.Stop(host, window.Handle());
    host.Stop();
    window.Stop();
    return static_cast<int>(msg.wParam);
}
int Run(int argc, wchar_t** argv) {
    WidgetCatalog bundled;
    const Package* package = bundled.At(1);
    std::optional<Package> local;
    if (argc >= 2) {
        LocalSettingsFileStore files;
        std::string bytes;
        if (!files.ReadBounded(std::filesystem::path(argv[1]).u8string(), MaxPackageBytes, bytes))
            return 2;
        local = WidgetCatalog::Parse(bytes);
        if (!local)
            return 3;
        package = &*local;
    }
    if (argc == 3 && std::wstring_view(argv[2]) == L"--verify")
        return package && WidgetHost::CheckFirstFrame(*package) ? 0 : 6;
    if (argc == 3 && std::wstring_view(argv[2]) == L"--pet" && local)
        return PetPreview(*local);
    const bool verifyWeb = argc == 3 && std::wstring_view(argv[2]) == L"--verify-web";
    if (verifyWeb && (!local || local->webAssets.empty()))
        return 3;
    int output = verifyWeb ? 3 : 2;
    if (argc > 2 && std::wstring_view(argv[2]) == L"--deny") {
        if (!local || argc < 4)
            return 3;
        const std::wstring_view value(argv[3]);
        if (value.empty() || value.size() > 3 || value.find_first_not_of(L"0123456789") != std::wstring_view::npos)
            return 3;
        const auto mask = static_cast<unsigned>(_wtoi(argv[3]));
        if (!mask || mask > 511 || (mask & ~local->Requested()))
            return 3;
        local->denied = mask;
        output = 4;
    }
    Preview p;
    if (argc > output && std::wstring_view(argv[output]) == L"--layout") {
        if (!local || argc < output + 5)
            return 3;
        p.captureWidth = _wtoi(argv[output + 1]);
        p.captureHeight = _wtoi(argv[output + 2]);
        p.captureDpi = _wtoi(argv[output + 3]);
        if (p.captureWidth < 80 || p.captureWidth > 2048 || p.captureHeight < 80 || p.captureHeight > 2048 ||
            p.captureDpi < 96 || p.captureDpi > 384)
            return 3;
        output += 4;
    }
    using Json = nlohmann::json;
    Json samples = Json::array();
    std::optional<uint64_t> at;
    std::wstring_view event;
    std::string theme;
    while (argc > output) {
        const std::wstring_view flag(argv[output]);
        if (flag == L"--theme") {
            if (argc < output + 3 || !theme.empty())
                return 3;
            theme = kongdesktop::text::Utf8(argv[output + 1]);
            output += 2;
            continue;
        }
        if (flag == L"--event") {
            if (argc < output + 3 || !event.empty())
                return 3;
            event = argv[output + 1];
            if (event != L"double-press" && (event != L"mouse-enter"))
                return 3;
            output += 2;
            continue;
        }
        if (flag == L"--transparent" && p.captureDpi) {
            p.transparent = true;
            ++output;
            continue;
        }
        if (flag != L"--at" && flag != L"--samples" && flag != L"--background")
            break;
        if (!p.captureDpi || argc < output + 3)
            return 3;
        if (flag == L"--at") {
            const auto value = kongdesktop::text::Utf8(argv[output + 1]);
            if (value.empty() || value.size() > 8 || value.find_first_not_of("0123456789") != std::string::npos)
                return 3;
            at = std::stoull(value);
        } else if (flag == L"--background") {
            const auto value = kongdesktop::text::Utf8(argv[output + 1]);
            if (value.size() != 6 || value.find_first_not_of("0123456789abcdefABCDEF") != std::string::npos)
                return 3;
            p.background = static_cast<uint32_t>(std::stoul(value, nullptr, 16));
        } else {
            LocalSettingsFileStore files;
            std::string bytes;
            if (!files.ReadBounded(std::filesystem::path(argv[output + 1]).u8string(), 32768, bytes))
                return 3;
            samples = Json::parse(bytes, nullptr, false);
            if (!samples.is_array() || samples.empty() || samples.size() > 128)
                return 3;
            uint64_t previous = 0;
            for (const auto& sample : samples) {
                if (!sample.is_object() || sample.size() != 2 || !sample.contains("time") ||
                    !sample.at("time").is_number_unsigned() || sample.at("time") > 86400000 ||
                    sample.at("time") < previous || !sample.contains("data") || !sample.at("data").is_object())
                    return 3;
                previous = sample.at("time").get<uint64_t>();
                for (const auto& item : sample.at("data").items()) {
                    const auto& key = item.key();
                    const auto& v = item.value();
                    if (key == "docker") {
                        if (!v.is_null() && (!v.is_string() || v.get_ref<const std::string&>().size() > 49152))
                            return 3;
                        continue;
                    }
                    if (key == "storage") {
                        if (!v.is_null() && (!v.is_string() || v.get_ref<const std::string&>().size() > 16384))
                            return 3;
                        continue;
                    }
                    if (key == "mediaCover") {
                        if (!v.is_null())
                            return 3;
                        continue;
                    }
                    if (key == "media" || key == "mediaArtist" || key == "weatherCondition" || key == "weatherCity" ||
                        key == "weatherSource" || key == "calendar") {
                        if (!v.is_null() && (!v.is_string() || v.get_ref<const std::string&>().size() > 512))
                            return 3;
                    } else if (key == "mediaPlaying" || key == "weatherIsDay" || key == "weatherStale") {
                        if (!v.is_null() && !v.is_boolean())
                            return 3;
                    } else {
                        const bool percent =
                            key == "cpu" || key == "memory" || key == "gpu" || key == "weatherHumidity";
                        if (!percent && key != "network" && key != "memoryUsedBytes" && key != "memoryTotalBytes" &&
                            key != "networkUpload" && key != "weather" && key != "weatherUpdatedAt" &&
                            key != "calendarWeekday")
                            return 3;
                        if (v.is_null())
                            continue;
                        if (!v.is_number() || v < (key == "weather" ? -100. : 0.) ||
                            v > ((percent || key == "weather") ? 100. : 9007199254740991.))
                            return 3;
                        if (key == "calendarWeekday" && (!v.is_number_unsigned() || v < 1 || v > 7))
                            return 3;
                    }
                }
            }
        }
        output += 2;
    }
    std::vector<UINT> keys;
    std::optional<POINT> wheel;
    int delta = 0;
    if (argc > output && std::wstring_view(argv[output]) == L"--wheel") {
        if (!p.captureDpi || argc < output + 5)
            return 3;
        POINT point{_wtoi(argv[output + 1]), _wtoi(argv[output + 2])};
        delta = _wtoi(argv[output + 3]);
        if (!delta || delta < -4096 || delta > 4096 || point.x < 0 || point.y < 0 || point.x >= p.captureWidth ||
            point.y >= p.captureHeight)
            return 3;
        wheel = point;
        output += 4;
    }
    while (argc > output && std::wstring_view(argv[output]) == L"--key") {
        if (!p.captureDpi || argc < output + 3 || keys.size() >= 16)
            return 3;
        keys.push_back(static_cast<UINT>(_wtoi(argv[output + 1])));
        output += 2;
    }
    std::vector<POINT> presses;
    while (argc > output && std::wstring_view(argv[output]) == L"--press") {
        if (!local || argc < output + 4 || presses.size() >= 2)
            return 3;
        POINT point{_wtoi(argv[output + 1]), _wtoi(argv[output + 2])};
        if (point.x < 0 || point.x >= (p.captureDpi ? p.captureWidth : local->width) || point.y < 0 ||
            point.y >= (p.captureDpi ? p.captureHeight : local->height))
            return 3;
        presses.push_back(point);
        output += 3;
    }
    WNDCLASSW wc{};
    wc.style = CS_DBLCLKS;
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpfnWndProc = Preview::Procedure;
    wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    wc.lpszClassName = L"KongPluginPreview";
    RECT r{0, 0, 500, 240};
    if (package) {
        r.right = package->width;
        r.bottom = package->height;
    }
    AdjustWindowRect(&r, WS_OVERLAPPEDWINDOW, FALSE);
    if (!package || !RegisterClassW(&wc) ||
        !CreateWindowW(wc.lpszClassName, L"Kongdesktop · 插件预览", WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT,
                       r.right - r.left, r.bottom - r.top, nullptr, nullptr, wc.hInstance, &p))
        return 4;
    if (!p.host.Start(p.window, *package))
        return 5;
    if (!package->webAssets.empty())
        p.input.beginMove = NativeWidgetWindow::BeginMove;
    p.roam = package->roam && argc <= output;
    if (!theme.empty())
        p.host.Theme(theme);
    if (argc > output) {
        if (package->gameInput)
            p.host.Input(p.window, WM_SETFOCUS, 0, 0);
        Metrics sample;
#define KONG_FIELD(id, group, key, fixture) sample.group = fixture;
#include "apps/shell/plugins/widget_fields.inc"
#undef KONG_FIELD
#define KONG_PROPERTY(id, group, wire, fixture) sample.wire = fixture;
#include "apps/shell/plugins/widget_properties.inc"
#undef KONG_PROPERTY
        const auto metrics = [](const Json& data) {
            Metrics result;
#define KONG_FIELD(id, group, key, fixture)                                                                            \
    if (data.contains(#group) && !data.at(#group).is_null())                                                           \
        result.group = data.at(#group).get<decltype(result.group)::value_type>();
#include "apps/shell/plugins/widget_fields.inc"
#undef KONG_FIELD
#define KONG_PROPERTY(id, group, wire, fixture)                                                                        \
    if (data.contains(#wire) && !data.at(#wire).is_null())                                                             \
        result.wire = data.at(#wire).get<decltype(result.wire)::value_type>();
#include "apps/shell/plugins/widget_properties.inc"
#undef KONG_PROPERTY
            return result;
        };
        uint64_t time = 0;
        if (!samples.empty()) {
            sample = metrics(samples[0].at("data"));
            time = samples[0].at("time").get<uint64_t>();
        }
        p.host.ReplaySample(sample, time);
        p.Draw();
        const auto waitForDraw = [&](const char* stage) {
            const auto until = GetTickCount64() + 3000;
            do {
                if (GetTickCount64() >= until) {
                    std::cerr << "Preview timed out while waiting for " << stage << '\n';
                    return false;
                }
                if (!p.host.TakeUpdate()) {
                    Sleep(5);
                    continue;
                }
                if (p.host.Failed()) {
                    std::cerr << "Plugin script failed during " << stage << '\n';
                    return false;
                }
                if (!p.Draw()) {
                    std::cerr << "Canvas drawing failed during " << stage << '\n';
                    return false;
                }
                if (!p.host.InputPending())
                    return true;
            } while (true);
        };
        if (!waitForDraw("initial frame"))
            return 6;
        for (size_t i = 1; i < samples.size(); ++i) {
            sample = metrics(samples[i].at("data"));
            time = samples[i].at("time").get<uint64_t>();
            p.host.ReplaySample(sample, time);
            if (!waitForDraw("sample replay"))
                return 6;
        }
        if (!event.empty()) {
            if (event == L"mouse-enter") {
                p.host.Hover(true);
            } else {
                const auto dpi = p.captureDpi ? p.captureDpi : static_cast<int>(GetDpiForWindow(p.window));
                const auto width = p.captureDpi ? p.captureWidth : package->width;
                const auto height = p.captureDpi ? p.captureHeight : package->height;
                const auto pos = MAKELPARAM(MulDiv(width / 2, dpi, 96), MulDiv(height / 2, dpi, 96));
                if (!p.host.Pointer(p.window, WM_LBUTTONDBLCLK, pos, {}, dpi)) {
                    std::cerr << "No double-press target at the preview center";
                    return 6;
                }
            }
            if (!waitForDraw("capture event"))
                return 6;
        }
        if (wheel) {
            if (!p.host.Wheel(static_cast<float>(wheel->x), static_cast<float>(wheel->y), static_cast<float>(delta))) {
                std::cerr << "No onWheel target at this point";
                return 6;
            }
            if (!waitForDraw("wheel input"))
                return 6;
        }
        for (const auto key : keys) {
            if (!p.host.Navigate(key & 0xffu, (key & 0x100u) != 0)) {
                std::cerr << "No keyboard target for this action";
                return 6;
            }
            if (p.host.InputPending() && !waitForDraw("keyboard input"))
                return 6;
        }
        std::optional<WidgetGpuLayer> captureStart;
        for (const auto& point : presses) {
            if (at && package->resources)
                captureStart = p.host.GpuFrame(float(p.captureWidth), float(p.captureHeight)).scene;
            const auto dpi = p.captureDpi ? p.captureDpi : static_cast<int>(GetDpiForWindow(p.window));
            const auto pos = MAKELPARAM(MulDiv(point.x, dpi, 96), MulDiv(point.y, dpi, 96));
            if (!p.host.Pointer(p.window, WM_LBUTTONDOWN, pos, {}, dpi) ||
                !p.host.Pointer(p.window, WM_LBUTTONUP, pos, {}, dpi)) {
                std::cerr << "No onPress target at this point";
                return 6;
            }
            if (!waitForDraw("pointer input"))
                return 6;
        }
        if (at) {
            if (*at < time)
                return 3;
            p.host.ReplayTime(*at);
            if (!waitForDraw("virtual time"))
                return 6;
        }
        for (int i = output; i < argc; ++i) {
            if (i > output) {
                p.host.Click();
                if (!waitForDraw("additional capture"))
                    return 6;
            }
            if (p.captureDpi && WidgetGpuPresenter::Requested()) {
                auto frame =
                    p.host.GpuFrame(static_cast<float>(p.captureWidth), static_cast<float>(p.captureHeight),
                                    p.transparent ? WidgetBackground::Transparent : WidgetBackground::Fallback);
                frame.captureStart = captureStart;
                if (frame.paint && !p.transparent)
                    frame.paint = [draw = std::move(frame.paint), background = p.background, w = p.captureWidth,
                                   h = p.captureHeight](WidgetCanvas& c) {
                        c.Rounded({0, 0, static_cast<float>(w), static_cast<float>(h)}, 0, background);
                        draw(c);
                    };
                WidgetBitmap capture;
                const auto hr = WidgetGpuPresenter::Capture(frame, p.bitmap.width, p.bitmap.height, p.captureDpi,
                                                            at.value_or(time) * .001, capture);
                if (SUCCEEDED(hr))
                    p.bitmap = std::move(capture);
                else if (WidgetRenderPolicy::Mode() == RenderMode::DComp) {
                    std::cerr << "GPU capture failed: " << hr << '\n';
                    return 6;
                }
            }
            if (!p.Save(argv[i]))
                return 6;
            if (p.captureDpi)
                p.Report();
        }
        DestroyWindow(p.window);
        return 0;
    }
    if (package->Allowed() && !p.monitor.Start())
        return 7;
    if (package->webAssets.empty() && WidgetGpuPresenter::Requested())
        p.gpu = std::make_unique<WidgetGpuPresenter>(p.window, p.window);
    ShowWindow(p.window, SW_SHOW);
    if (verifyWeb) {
        // Pump the STA until the live visual is attached. A valid offline
        // fallback alone must never make this check pass.
        const auto deadline = GetTickCount64() + 15000;
        int result = 6;
        while (IsWindow(p.window) && GetTickCount64() < deadline && !p.host.Failed()) {
            MSG msg{};
            if (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
                if (msg.message == WM_QUIT)
                    break;
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            } else
                MsgWaitForMultipleObjects(0, nullptr, FALSE, 50, QS_ALLINPUT);
            for (const auto& row : PluginRuntimeLog::Current().Since(0)) {
                if (row.event == "web-scene-ready")
                    result = 0;
                if (row.event == "web-scene-failed")
                    result = 7;
            }
            if (result != 6)
                break;
        }
        if (result != 0) {
            for (const auto& row : PluginRuntimeLog::Current().Since(0))
                std::cerr << "Plugin lifecycle: " << row.event << '\n';
        }
        if (IsWindow(p.window))
            DestroyWindow(p.window);
        if (result == 0)
            std::cout << "web-scene-ready\n";
        return result;
    }
    MSG message{};
    while (GetMessageW(&message, nullptr, 0, 0) > 0) {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return 0;
}
} // namespace
int wmain(int argc, wchar_t** argv) {
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)))
        return 1;
    int code = Run(argc, argv);
    CoUninitialize();
    if (code)
        std::cerr << "Plugin preview failed (" << code << ")\n";
    return code;
}
