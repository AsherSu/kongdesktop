#include "platform/windows/dynamic_island/island_window.h"
#include "platform/windows/dock/dock_window.h"
#include "platform/windows/widget_ui/plugin_compositor.h"
#include "apps/shell/plugins/widget_patch_wire.h"
#include "platform/windows/widget_ui/native_widget_window.h"
#include <objbase.h>
#include <dxgi.h>
#include <iostream>
#include <atomic>
#include <cstdlib>
using namespace kongdesktop::platform::windows;
namespace {
void Expect(bool value, const char* text) {
    if (!value) {
        std::cerr << text << '\n';
        std::exit(1);
    }
}
template <class F> bool Pump(F condition, DWORD duration = 3000) {
    const auto end = GetTickCount64() + duration;
    do {
        MSG message{};
        while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        if (condition())
            return true;
        MsgWaitForMultipleObjectsEx(0, nullptr, 10, QS_ALLINPUT, MWMO_INPUTAVAILABLE);
    } while (GetTickCount64() < end);
    return false;
}
WidgetGpuFrame Scene() {
    WidgetGpuFrame frame;
    frame.rectangular = true;
    frame.particles = WidgetParticles{1, 2412, 41936, 1070, 0, .094f, 0, .062f, 1, false, {0, 0, 320, 240}};
    frame.paint = [](WidgetCanvas& c) {
        c.Rounded({0, 0, 320, 240}, 0, 0x051223);
        Expect(c.DrawParticles({0, 0, 320, 240}), "missing GPU particle layer");
        c.Rounded({2, 2, 16, 16}, 0, 0xff0000);
    };
    return frame;
}
} // namespace
void TestProgrammableLayer(HWND hwnd) {
    auto resources = ParseGpuResources(
        R"({"version":1,"buffers":{"v":"ZmYmvwAAAL8AAAA/AACAPwAAAAAzMzM/AAAAPwAAgD9mZiY/AAAAvwAAAD8AAIA/"},
      "scenes":{"main":{"post":{"bloom":[0,0,0,0],"exposure":0},"uniforms":{"red":{"min":0,"max":1,"default":0}},"draws":[{
        "kind":"triangles","buffer":"v","stride":16,"blend":"opaque","depth":true,
        "vertex":[["attr",0],["uniform","red"],["const",0],["const",1],["pointer"],["swizzle",4,"z"],["vec",1,5,2,3]],
        "position":0,"color":6,"fragment":[["color"]],"output":0}]}}})");
    Expect(resources->Compile(), "bounded material compiler");
    WidgetGpuFrame frame;
    auto& layer = frame.scene.emplace();
    layer.scene = resources->scenes.at("main");
    layer.target = 1;
    layer.fps = 0;
    layer.bounds = {0, 0, 320, 240};
    layer.seconds[0] = .18f;
    frame.paint = [](WidgetCanvas& canvas) { Expect(canvas.DrawGpuLayer({0, 0, 320, 240}), "GPU layer missing"); };
    WidgetBitmap bitmap;
    auto center = [&]() {
        Expect(SUCCEEDED(WidgetGpuPresenter::Capture(frame, 320, 240, 96, 0, bitmap)), "GPU triangle capture");
        Expect(bitmap.pixels[0] == 0, "transparent GPU background");
        return bitmap.pixels[120 * 320 + 160];
    };
    layer.values[0] = 1;
    Expect(center() == 0xffff0000, "uniform did not reach shader");
    layer.values[0] = 0;
    layer.mouse[2] = 1;
    Expect(center() == 0xff00ff00, "pointer did not reach shader");
    WidgetGpuPresenter presenter(hwnd, hwnd);
    WidgetGpuResult result;
    auto ready = [&]() {
        if (!presenter.Take(result))
            return false;
        Expect(SUCCEEDED(result.error), "GPU scene submit");
        return true;
    };
    presenter.Submit(frame, 320, 240, 96);
    Expect(Pump(ready) && !Pump(ready, 80), "static GPU scene must sleep");
    layer.values[0] = 1;
    presenter.Submit(frame, 320, 240, 96);
    Expect(Pump([&] { return ready() && result.presents >= 4; }), "transition did not wake static scene");
    layer.values[0] = 0;
    presenter.Submit(frame, 320, 240, 96);
    Expect(Pump([&] { return ready() && result.targetHz == 0; }) && !Pump(ready, 90),
           "interrupted transition did not settle");
}
void WireTests() {
    using kongdesktop::shell::plugins::PatchWire;
    PatchWire wire;
    auto packet = [](unsigned seq, unsigned base, const std::string& body, unsigned expanded) {
        std::string bytes = "KGP1";
        for (unsigned field : {seq, base, static_cast<unsigned>(body.size()), expanded})
            for (int i = 0; i < 4; ++i)
                bytes.push_back(static_cast<char>(field >> (8 * i)));
        return bytes + body;
    };
    auto reject = [&](std::string bytes) {
        try {
            wire.Decode(bytes);
        } catch (const std::runtime_error&) {
            return;
        }
        Expect(false, "bad wire packet accepted");
    };
    reject("KGP1");
    reject(packet(1, 0, "abc", 35001));
    Expect(wire.Decode(packet(1, 0, "abcd", 4)) == "abcd", "first patch");
    reject(packet(3, 0, "a", 1));
    reject(packet(2, 3, "a", 1));
    reject(packet(2, 1, {'\x80', 1, 0}, 4));
    reject(packet(2, 1, {'\x80', 0}, 4));
    reject(packet(2, 1, {char(1), 'a'}, 2));
    reject(packet(2, 0, "raw", 4));
    Expect(wire.Decode(packet(2, 1, {'\x80', 0, 0, 0, '!'}, 5)) == "abcd!", "wire state after rejected packet");
}
bool ScreenVisible(HWND target, bool software = false) {
    const auto dpi = GetDpiForWindow(target);
    POINT pt{MulDiv(8, dpi, 96), MulDiv(8, dpi, 96)};
    ClientToScreen(target, &pt);
    return Pump([&] {
        auto dc = GetDC(nullptr);
        auto copy = CreateCompatibleDC(dc);
        auto bmp = CreateCompatibleBitmap(dc, 1, 1);
        auto old = SelectObject(copy, bmp);
        BitBlt(copy, 0, 0, 1, 1, dc, pt.x, pt.y, SRCCOPY | CAPTUREBLT);
        auto pixel = GetPixel(copy, 0, 0);
        SelectObject(copy, old);
        DeleteObject(bmp);
        DeleteDC(copy);
        ReleaseDC(nullptr, dc);
        if (software)
            return std::abs(GetRValue(pixel) - 34) < 8 && std::abs(GetGValue(pixel) - 68) < 8 &&
                   std::abs(GetBValue(pixel) - 102) < 8;
        return GetRValue(pixel) > 240 && GetGValue(pixel) < 20 && GetBValue(pixel) < 20;
    });
}
void TestLayers(HWND hwnd) {
    WidgetGpuPresenter presenter(hwnd, hwnd);
    WidgetGpuResult result;
    unsigned draws = 0;
    auto id = std::make_shared<int>(1);
    auto submit = [&] {
        WidgetGpuFrame frame;
        frame.paint = [&](WidgetCanvas& c) {
            c.CachedLayer(0, id, [&] {
                ++draws;
                c.Rounded({0, 0, 80, 80}, 0, 0xff0000);
            });
        };
        presenter.Submit(frame, 320, 240, 96);
        Expect(Pump([&] { return presenter.Take(result); }) && SUCCEEDED(result.error), "static layer render");
    };
    submit();
    submit();
    submit();
    Expect(draws == 2 && result.cacheHits == 1 && result.cacheBytes == 320 * 240 * 4, "static layer reuse");
    if (GetEnvironmentVariableW(L"KONG_TEST_SCREEN", nullptr, 0)) {
        SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE);
        Expect(ScreenVisible(hwnd), "cache pixel mismatch");
    }
    id = std::make_shared<int>(2);
    submit();
    Expect(draws == 3 && !result.cacheBytes, "stale layer retained");
    Expect(!Pump([&] { return presenter.Take(result); }, 120), "static frame resubmitted");
}
void TestContainer(HWND hwnd) {
    PluginCompositor compositor;
    unsigned accepted = 0;
    auto frame = std::make_shared<WidgetGpuFrame>();
    frame->paint = [](WidgetCanvas& c) { c.Rounded({0, 0, 100, 100}, 0, 0xff0000); };
    frame->accepted = [&] { ++accepted; };
    PluginView view;
    view.width = view.height = 100;
    view.scene = frame;
    compositor.Begin(true);
    Expect(!compositor.Add(view, {0, 0, 80, 80}) && !compositor.Add(view, {90, 10, 100, 80}, .75f),
           "container first frame uses software fallback");
    compositor.Submit(hwnd, 320, 240, 96);
    Expect(Pump([&] {
               Expect(!compositor.Message(hwnd, WidgetGpuPresenter::Ready, 0), "container fallback");
               return accepted == 2;
           }),
           "slot acknowledgements");
    if (GetEnvironmentVariableW(L"KONG_TEST_SCREEN", nullptr, 0))
        Expect(ScreenVisible(hwnd), "container pixel");
    compositor.Begin(true);
    Expect(compositor.Add(view, {0, 0, 80, 80}), "presented container uses GPU foreground");
    compositor.Submit(hwnd, 320, 240, 96);
    Expect(Pump([&] {
               Expect(!compositor.Message(hwnd, WidgetGpuPresenter::Ready, 0), "container fallback");
               return accepted == 3;
           }),
           "presented slot acknowledgement");
    compositor.Begin(false);
    Expect(!compositor.Add(view, {0, 0, 80, 80}), "container transition fallback");
}
void TestParents(HINSTANCE instance) {
    unsigned icons = 0, compact = 0, cards = 0, notices = 0;
    auto view = [](const char* slot, unsigned& count, float width, float height) {
        PluginView item;
        item.slot = slot;
        item.id = "test";
        item.width = width;
        item.height = height;
        auto scene = std::make_shared<WidgetGpuFrame>();
        scene->paint = [=](WidgetCanvas& c) { c.Rounded({0, 0, width, height}, 8, 0x2ec591); };
        scene->accepted = [&count] { ++count; };
        item.scene = scene;
        return item;
    };
    auto icon = view("dock.item@1", icons, 96, 96);
    DockWindowPorts ports;
    ports.pluginView = [&](const std::string&) { return &icon; };
    DockWindow dock(instance, std::move(ports));
    DockAppearance style;
    style.transparent = true;
    Expect(dock.Show({{kongdesktop::dock::Kind::Plugin, "test", "GPU"}}, style) && Pump([&] { return icons > 0; }),
           "dock GPU slot");
    dock.Stop();
    IslandWindow island(instance, {});
    kongdesktop::widget::Preferences prefs;
    prefs.enabled = true;
    IslandDisplay display;
    display.autoHide = false;
    display.topmost = true;
    display.hideFullscreen = false;
    island.SetPlugins({view("island.compact@1", compact, 98, 32), view("island.expanded@1", cards, 216, 144),
                       view("island.notification@1", notices, 256, 80)});
    Expect(island.Start(prefs, display), "island startup");
    island.Settle();
    Expect(Pump([&] { return compact > 0; }), "island compact GPU slot");
    island.Expand(true);
    island.Settle();
    Expect(Pump([&] { return cards > 0; }), "island card GPU slot");
    island.Expand(false);
    island.Settle();
    Expect(island.ShowNotification({"plugin-reply:test", L"test", L"test"}), "island notice start");
    island.Settle();
    Expect(Pump([&] { return notices > 0; }), "island notification GPU slot");
    island.Stop();
}
void TestSharedDevice(HINSTANCE instance) {
    std::vector<HWND> windows;
    std::vector<std::unique_ptr<WidgetGpuPresenter>> slots;
    unsigned accepted = 0;
    for (int i = 0; i < 16; ++i) {
        const HWND window = CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW, L"STATIC", L"GPU batch",
                                            WS_POPUP, 20 + i * 10, 20, 64, 48, nullptr, nullptr, instance, nullptr);
        Expect(window != nullptr, "batch HWND");
        ShowWindow(window, SW_SHOWNOACTIVATE);
        windows.push_back(window);
        slots.push_back(std::make_unique<WidgetGpuPresenter>(window, window));
        WidgetGpuFrame frame;
        if (i % 2 == 0) {
            frame = Scene();
            frame.particles->count = 256;
            frame.particles->snow = 50;
        } else
            frame.paint = [](WidgetCanvas& c) { c.Rounded({0, 0, 64, 48}, 4, 0x112233); };
        frame.accepted = [&] { ++accepted; };
        slots.back()->Submit(std::move(frame), 64, 48, 96);
    }
    uint64_t adapter = 0;
    Expect(Pump(
               [&] {
                   for (auto& slot : slots) {
                       WidgetGpuResult result;
                       if (slot->Take(result)) {
                           Expect(SUCCEEDED(result.error) && (!adapter || adapter == result.adapter),
                                  "device mismatch");
                           adapter = result.adapter;
                           if (result.accepted)
                               result.accepted();
                       }
                   }
                   return accepted == 16;
               },
               5000),
           "shared device starvation");
    slots.clear();
    for (auto window : windows)
        DestroyWindow(window);
}
void TestInput(HINSTANCE instance) {
    wchar_t path[MAX_PATH]{};
    GetModuleFileNameW(nullptr, path, MAX_PATH);
    std::wstring args = L"\"" + std::wstring(path) + L"\" --underlay " + std::to_wstring(GetCurrentProcessId());
    PROCESS_INFORMATION process{};
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    Expect(CreateProcessW(path, args.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &startup,
                          &process) != FALSE,
           "test underlay process");
    const auto name = L"Kong input test " + std::to_wstring(GetCurrentProcessId());
    HWND under = nullptr;
    Expect(Pump([&] {
               under = FindWindowW(L"Static", name.c_str());
               return under && IsWindowVisible(under);
           }),
           "test underlay");
    for (int mode = 0; mode < 3; ++mode) {
        WidgetWindowPorts ports{};
        ports.showCloseButton = false;
        ports.glass = false;
        ports.bottom = mode == 2;
        ports.cornerRadius = [](float, float) { return 30.f; };
        if (mode == 1)
            ports.hitShape = [](float, float) { return std::vector<WidgetRect>{{0, 0, 40, 120}}; };
        ports.gpuFrame = [mode](float, float) {
            WidgetGpuFrame f;
            if (mode == 2)
                f.staticAlpha = std::make_shared<int>(0);
            f.paint = [](WidgetCanvas& c) { c.Rounded({10, 10, 30, 50}, 0, 0xff0000); };
            return f;
        };
        const kongdesktop::widget::Limits limits{160, 120, 80, 80, 320, 240};
        NativeWidgetWindow widget(instance, L"input probe", limits, std::move(ports));
        auto prefs = kongdesktop::widget::Defaults(limits);
        prefs.transparent = true;
        prefs.placed = true;
        prefs.x = 120;
        prefs.y = 120;
        Expect(widget.Configure(prefs) && widget.Start() && Pump([&] { return widget.RenderPath() == "gpu-dcomp"; }),
               "input mask startup");
        const auto target = widget.Handle();
        RECT bounds{};
        GetWindowRect(target, &bounds);
        SetWindowPos(under, target, bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top,
                     SWP_NOACTIVATE);
        SetWindowPos(target, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        SetWindowPos(under, target, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        const auto dpi = GetDpiForWindow(target);
        auto hit = [&](int x, int y) {
            return WindowFromPoint({bounds.left + MulDiv(x, dpi, 96), bounds.top + MulDiv(y, dpi, 96)});
        };
        Expect(Pump([&] {
                   return hit(20, 20) == target && hit(80, 60) == (mode ? under : target) &&
                          hit(1, 1) == (mode == 1 ? target : under);
               }),
               "cross-process alpha hit");
        widget.Stop();
    }
    PostMessageW(under, WM_CLOSE, 0, 0);
    WaitForSingleObject(process.hProcess, 2000);
    CloseHandle(process.hProcess);
    CloseHandle(process.hThread);
}
int main(int argc, char** argv) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (argc == 3 && std::string_view(argv[1]) == "--underlay") {
        auto name = L"Kong input test " + std::to_wstring(std::stoul(argv[2]));
        HWND under = CreateWindowExW(WS_EX_TOOLWINDOW, L"STATIC", name.c_str(), WS_POPUP, 120, 120, 320, 240, nullptr,
                                     nullptr, GetModuleHandleW(nullptr), nullptr);
        ShowWindow(under, SW_SHOWNOACTIVATE);
        Pump([&] { return !IsWindow(under); }, 15000);
        return 0;
    }
    WireTests();
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)))
        return 1;
    SetEnvironmentVariableW(L"KONG_WIDGET_PRESENTER", L"dcomp");
    auto frame = Scene();
    WidgetBitmap first, again, rotated;
    const auto hr = WidgetGpuPresenter::Capture(frame, 320, 240, 96, 3.5, first);
    if (hr == DXGI_ERROR_UNSUPPORTED || hr == DXGI_ERROR_NOT_CURRENTLY_AVAILABLE)
        return 77;
    Expect(SUCCEEDED(hr) && first.pixels[320 * 8 + 8] == 0xffff0000, "GPU foreground order or color");
    Expect(SUCCEEDED(WidgetGpuPresenter::Capture(frame, 320, 240, 96, 3.5, again)) && again.pixels == first.pixels,
           "fixed-time replay");
    frame.particles->yaw = 1;
    Expect(SUCCEEDED(WidgetGpuPresenter::Capture(frame, 320, 240, 96, 3.5, rotated)), "rotated screenshot");
    unsigned changed = 0;
    for (size_t i = 0; i < first.pixels.size(); ++i)
        changed += first.pixels[i] != rotated.pixels[i];
    Expect(changed > 1500, "tree must be visible and rotate");
    const auto instance = GetModuleHandleW(nullptr);
    if (GetEnvironmentVariableW(L"KONG_TEST_SCREEN", nullptr, 0))
        TestInput(instance);
    TestParents(instance);
    TestSharedDevice(instance);
    if (GetEnvironmentVariableW(L"KONG_TEST_STRESS", nullptr, 0))
        for (int i = 0; i < 6; ++i)
            TestSharedDevice(instance);
    const HWND hwnd = CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP | WS_EX_TOOLWINDOW, L"STATIC", L"GPU test", WS_POPUP,
                                      10, 10, 320, 240, nullptr, nullptr, instance, nullptr);
    Expect(hwnd != nullptr, "create test surface");
    ShowWindow(hwnd, SW_SHOWNOACTIVATE);
    {
        WidgetGpuPresenter presenter(hwnd, hwnd);
        WidgetGpuResult result;
        auto ready = [&] {
            if (!presenter.Take(result))
                return false;
            Expect(SUCCEEDED(result.error), "GPU submission");
            return true;
        };
        presenter.Submit(frame, 320, 240, 96);
        Expect(Pump([&] { return ready() && result.presents >= 4; }), "particle clock stalled");
        presenter.Visible(false);
        Pump([] { return false; }, 80);
        presenter.Take(result);
        Expect(!Pump(ready, 120), "hidden surface kept rendering");
        frame.particles->paused = true;
        presenter.Submit(frame, 400, 300, 120);
        presenter.Visible(true);
        Expect(Pump(ready), "resume and resize");
        Expect(!Pump(ready, 120), "paused surface kept rendering");
        presenter.Submit(frame, 8192, 8192, 96);
        Expect(Pump([&] { return presenter.Take(result); }) && result.error == E_OUTOFMEMORY,
               "oversized GPU surface must be refused");
    }
    TestProgrammableLayer(hwnd);
    TestLayers(hwnd);
    TestContainer(hwnd);
    DestroyWindow(hwnd);
    {
        unsigned accepted = 0, software = 0;
        WidgetWindowPorts ports{};
        ports.showCloseButton = false;
        ports.glass = false;
        ports.draw = [&](WidgetCanvas& c, float w, float h) {
            ++software;
            c.Rounded({0, 0, w, h}, 0, 0x224466);
        };
        ports.gpuFrame = [&](float, float) {
            auto f = Scene();
            f.accepted = [&] { ++accepted; };
            return f;
        };
        const kongdesktop::widget::Limits limits{320, 240, 80, 80, 1024, 1024};
        NativeWidgetWindow widget(instance, L"GPU desktop test", limits, std::move(ports));
        auto prefs = kongdesktop::widget::Defaults(limits);
        prefs.transparent = true;
        Expect(widget.Configure(prefs) && widget.Start() && Pump([&] { return accepted > 0; }),
               "desktop GPU window and UI acknowledgement");
        if (GetEnvironmentVariableW(L"KONG_TEST_SCREEN", nullptr, 0)) {
            SetWindowPos(widget.Handle(), HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            Expect(ScreenVisible(widget.Handle()), "window pixel");
        }
        const auto before = software;
        prefs.transparent = false;
        prefs.solid = true;
        const auto prior = accepted;
        Expect(widget.Configure(prefs) && Pump([&] { return accepted > prior; }) && software == before,
               "solid GPU presentation");
        SetEnvironmentVariableW(L"KONG_WIDGET_PRESENTER", L"software");
        Expect(widget.Paint() && software > before, "software fallback must draw");
        if (GetEnvironmentVariableW(L"KONG_TEST_SCREEN", nullptr, 0))
            Expect(ScreenVisible(widget.Handle(), true), "stale GPU after software fallback");
        widget.Stop();
    }
    CoUninitialize();
    return 0;
}
