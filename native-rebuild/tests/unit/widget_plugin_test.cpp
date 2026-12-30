#include "apps/shell/plugins/instance_description.h"
#include "apps/shell/plugins/widget_state.h"
#include "apps/shell/plugins/plugin_settings.h"
#include "apps/shell/plugins/embedded_widget_host.h"
#include "apps/shell/plugins/widget_host.h"
#include "apps/shell/plugins/widget_storage.h"
#include "apps/shell/plugins/widget_web_scene.h"
#include "apps/shell/plugins/plugin_runtime_log.h"
#include "apps/shell/plugins/desktop_widgets.h"
#include "core/ui/page_bridge.h"
#include "platform/windows/user_data_files.h"
#include "platform/windows/widget_ui/native_widget_window.h"
#include <fstream>
#include "apps/shell/performance_session.h"
#include "vendor/nlohmann/json.hpp"
#include "apps/shell/plugins/plugin_installer.h"
#include <filesystem>
#include <iostream>
#include <cstdlib>
#include <algorithm>
#include <objbase.h>

namespace {
using namespace kongdesktop;
using namespace shell::plugins;
using namespace platform::windows;
void Check(bool ok, const char* why) {
    if (!ok) {
        std::cerr << "FAIL " << why << " Win32=" << GetLastError() << "\n";
        std::exit(1);
    }
}
bool Wait(WidgetHost& host) {
    const auto end = GetTickCount64() + 4000;
    while (GetTickCount64() < end) {
        if (host.TakeUpdate())
            return true;
        Sleep(10);
    }
    return false;
}
// Use a real composition controller, but intercept HTCAPTION before Windows
// enters the modal move loop. No system mouse input is generated.
void WebSceneInput() {
    static unsigned moves = 0;
    static LPARAM anchor = 0;
    WNDCLASSW wc{};
    wc.hInstance = GetModuleHandleW(nullptr);
    wc.lpszClassName = L"KongWebSceneInputTest";
    wc.lpfnWndProc = [](HWND w, UINT msg, WPARAM key, LPARAM pos) -> LRESULT {
        if (msg == WM_NCLBUTTONDOWN && key == HTCAPTION) {
            ++moves;
            anchor = pos;
            return 0;
        }
        return DefWindowProcW(w, msg, key, pos);
    };
    Check(RegisterClassW(&wc) != 0, "register input fixture");
    const HWND window =
        CreateWindowW(wc.lpszClassName, L"", WS_POPUP, 40, 50, 560, 448, nullptr, nullptr, wc.hInstance, nullptr);
    Check(window != nullptr, "create input fixture");
    const std::map<std::string, std::string> assets{
        {"web/input.html", "<script>chrome.webview.postMessage('kong.webScene.ready')</script>"}};
    WidgetWebScene web;
    std::optional<bool> ready;
    web.Update(window, assets, WebLayer{"web/input.html", L"{}", true, true, 88, 24}, {0, 0, 560, 448}, true,
               [&](bool ok) { ready = ok; });
    for (const auto end = GetTickCount64() + 12000; !ready && GetTickCount64() < end;) {
        MSG msg{};
        if (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        } else
            MsgWaitForMultipleObjects(0, nullptr, FALSE, 20, QS_ALLINPUT);
    }
    Check(ready.value_or(false), "WebView2 controller ready");
    const auto move = NativeWidgetWindow::BeginMove;
    const auto body = MAKELPARAM(200, 300), title = MAKELPARAM(45, 38);
    for (int i = 0; i < 12; ++i) {
        Check(web.Input(i % 2 ? WM_LBUTTONDBLCLK : WM_LBUTTONDOWN, MK_LBUTTON, body, move) && GetCapture() == window,
              "repeated model press captures mouse");
        Check(web.Input(WM_LBUTTONUP, 0, body, move) && GetCapture() != window, "release ends capture");
    }
    web.Input(WM_LBUTTONDOWN, MK_LBUTTON, body, move);
    web.Input(WM_MOUSEMOVE, MK_LBUTTON | MK_SHIFT, title, move);
    web.Input(WM_LBUTTONUP, MK_SHIFT, title, move);
    Check(!moves, "rotation stays captured across title and modifier changes");
    web.Input(WM_LBUTTONDOWN, MK_LBUTTON, title, move);
    POINT pt{45, 38};
    ClientToScreen(window, &pt);
    Check(moves == 1 && anchor == MAKELPARAM(pt.x, pt.y), "title initiates a native move at the cursor");
    web.Input(WM_LBUTTONDOWN, MK_LBUTTON | MK_SHIFT, body, move);
    Check(moves == 2 && GetCapture() != window, "Shift starts native move from the model");
    web.Input(WM_LBUTTONDOWN, MK_LBUTTON | MK_SHIFT, title, nullptr);
    Check(moves == 2 && GetCapture() == window, "locked widgets keep events in the scene");
    web.Input(WM_CANCELMODE, 0, 0, nullptr);
    Check(GetCapture() != window, "cancel releases capture");
    web.Reset();
    ready.reset();
    web.Update(window, assets, WebLayer{"web/input.html", L"{}", false, false, 0, 0, true}, {0, 0, 560, 448}, true,
               [&](bool ok) { ready = ok; });
    for (const auto end = GetTickCount64() + 5000; !ready && GetTickCount64() < end;) {
        MSG msg{};
        if (PeekMessageW(&msg, nullptr, 0, 0, PM_REMOVE)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        } else
            MsgWaitForMultipleObjects(0, nullptr, FALSE, 20, QS_ALLINPUT);
    }
    Check(ready.value_or(false), "transparent WebView2 controller ready");
    web.Reset();
    DestroyWindow(window);
}
} // namespace
int main(int argc, char** argv) {
    {
        WidgetRuntimeStats stats;
        stats.requests = 7;
        stats.ipcBytes = 128;
        const auto fallback = DescribeRender("software-device", stats);
        Check(fallback.at("fallbackReason") == "device" && fallback.at("jsRequests") == 7 &&
                  fallback.at("ipcBytes") == 128 && fallback.at("displayedFrames").is_null(),
              "shared render fields");
        Check(DescribeRender("dcomp", stats).at("fallbackReason") == "", "no fallback on GPU");
        InstanceRecord record;
        record.id = "fixture";
        record.number = 3;
        Check(DescribeInstance(record, nullptr, false).at("failed") == true, "enabled but missing instance");
        record.enabled = false;
        const auto paused = DescribeInstance(record, nullptr, true);
        Check(paused.at("failed") == false && paused.at("instance") == 3 && !paused.contains("values"),
              "disabled instance has no live settings");
    }
    Check(SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)), "COM");
    if (argc == 2 && std::string(argv[1]) == "--web-scene-input") {
        WebSceneInput();
        CoUninitialize();
        return 0;
    }
    {
        weather::Snapshot source;
        source.temperature = 0;
        source.humidity = 0;
        source.condition = "Clear";
        source.cityName = "Shanghai";
        source.updatedAt = 123456;
        source.isDay = false;
        Metrics sample;
        sample.ApplyWeather(source, true);
        Check(sample.weather == 0 && sample.weatherHumidity == 0 && sample.weatherCity == "Shanghai" &&
                  sample.weatherSource == "MET Norway" && sample.weatherUpdatedAt == 123456 &&
                  sample.weatherIsDay == false && sample.weatherStale == true,
              "weather metadata and zero values cross the bridge");
        source.cityName.clear();
        source.location.name = "Fallback city";
        sample.ApplyWeather(source);
        Check(sample.weatherCity == "Fallback city" && sample.weatherStale == false,
              "weather city fallback and cache recovery");
    }
    {
        const auto reading = StorageReading();
        Check(reading.has_value(), "read fixed local disk capacities");
        const auto volumes = nlohmann::json::parse(*reading);
        Check(volumes.is_array() && !volumes.empty() && volumes.size() <= 26, "disk sample is a bounded array");
        for (const auto& volume : volumes) {
            Check(volume.at("name").is_string() && volume.at("totalBytes").is_number_unsigned() &&
                      volume.at("freeBytes").is_number_unsigned() && volume.at("availableBytes").is_number_unsigned() &&
                      volume.at("totalBytes") > 0 && volume.at("freeBytes") <= volume.at("totalBytes") &&
                      volume.at("availableBytes") <= volume.at("totalBytes"),
                  "disk sample contains valid byte capacities");
        }
    }
    const auto window = CreateWindowW(L"STATIC", L"plugin test", WS_POPUP, 0, 0, 400, 190, nullptr, nullptr,
                                      GetModuleHandleW(nullptr), nullptr);
    Check(window != nullptr, "message target");
    {
        WidgetCatalog catalog;
        const auto* demo = catalog.At(1);
        Check(demo && demo->id == "kong.widget-fixture" && !catalog.At(0) && !catalog.At(17), "catalog");
        Check(!demo->Performance() && demo->Embedded(), "bundled fixture is a non-performance embedded package");
        auto doc = nlohmann::json::parse(demo->bytes);
        Check(doc.at("manifest").at("apiVersion") == 2 && doc.contains("integrity"), "bundled TSX package");
        std::string unsupported;
        Check(!WidgetCatalog::Parse(R"({"manifest":{"apiVersion":1}})", &unsupported) && unsupported == "apiVersion 1",
              "reject old API");
        // Handwritten scene fixtures are independent of the bundled package's integrity digest.
        doc.erase("integrity");
        auto& meta = doc["manifest"];
        meta.erase("requires");
        meta.erase("slot");
        meta["kind"] = "widget";
        meta["id"] = "org.demo.test";
        doc["manifest"]["permissions"] = {"system.cpu.read", "system.cpu.read"};
        Check(!WidgetCatalog::Parse(doc.dump()), "duplicates");
        doc["manifest"]["permissions"] = {"system.files.read"};
        Check(!WidgetCatalog::Parse(doc.dump()), "unavailable capability");
        doc["manifest"]["permissions"] = {"system.cpu.read"};
        doc["manifest"]["id"] = "../other";
        Check(!WidgetCatalog::Parse(doc.dump()), "unsafe id");
        auto storageDoc = doc;
        storageDoc["manifest"]["id"] = "org.demo.storage";
        storageDoc["manifest"]["permissions"] = {"system.storage.read"};
        const auto storagePackage = WidgetCatalog::Parse(storageDoc.dump());
        Check(storagePackage && storagePackage->storage && storagePackage->Requested() == (1u << 10),
              "disk-read permission maps to the storage data field");
        WidgetHost host;
        WidgetCanvas canvas;
        WidgetBitmap bitmap;
        auto paint = [&] {
            Check(canvas.Begin(400, 190, 96), "canvas");
            const bool result = host.Draw(canvas, 400, 190);
            Check(canvas.Finish(bitmap), "finish");
            return result;
        };
        PluginRuntimeLog bounded;
        for (size_t i = 0; i < PluginRuntimeLog::Capacity + 5; ++i)
            bounded.Record(*demo, 1, "started");
        const auto recent = bounded.Since(0);
        Check(recent.size() == PluginRuntimeLog::Capacity && recent.front().id == 6 &&
                  bounded.Since(recent.back().id - 1).size() == 1 && bounded.Since(recent.back().id).empty(),
              "bounded incremental log");
        Check(host.Start(window, *demo, {}, {}, 2), "restricted worker launch");
        host.Update({25., 73., 40.});
        paint();
        Check(Wait(host) && !host.Failed() && paint(), "first frame");
        const auto initial = bitmap.pixels;
        host.Click();
        Check(Wait(host) && paint() && initial != bitmap.pixels, "JS double click changes the layout");
        host.Visible(false);
        host.Update({90., 22., 75.});
        Sleep(120);
        Check(!host.TakeUpdate(), "suspended");
        host.Visible(true);
        Check(Wait(host) && paint(), "resumed");
        host.Stop();
        Check(!host.Active() && !paint(), "native fallback");
        const auto events = PluginRuntimeLog::Current().Since(0);
        Check(events.size() == 5 && events[0].event == "started" && events[1].event == "ready" &&
                  events[2].event == "paused" && events[3].event == "resumed" && events[4].event == "stopped" &&
                  events[0].pluginId == demo->id && events[0].instance == 2 && events[0].time > 0,
              "runtime log lifecycle without per-frame noise");
        WidgetHost warmHost;
        Check(warmHost.Start(window, *demo, {}, {}, 3), "warm worker launch");
        warmHost.Visible(false);
        WidgetCanvas warmCanvas;
        WidgetBitmap warmBitmap;
        Check(warmCanvas.Begin(400, 190, 96) && !warmHost.Draw(warmCanvas, 400, 190) && warmCanvas.Finish(warmBitmap),
              "hidden card records its first-frame size");
        const auto warmingAt = GetTickCount64();
        warmHost.Warm();
        const bool warmed = Wait(warmHost);
        Check(warmed && warmCanvas.Begin(400, 190, 96) && warmHost.Draw(warmCanvas, 400, 190) &&
                  warmCanvas.Finish(warmBitmap),
              "hidden expanded card renders its first frame before reveal");
        Check(GetTickCount64() - warmingAt < 3000, "hidden first frame is ready before the old cold-mount delay");
        warmHost.Stop();
        auto circleDoc = doc;
        circleDoc["manifest"]["id"] = "org.demo.circle-ready";
        circleDoc["manifest"]["kind"] = "extension";
        circleDoc["manifest"]["slot"] = "island.circle@1";
        circleDoc["manifest"]["requires"] = {"extension.islandCircle", "scene.patch"};
        circleDoc["manifest"]["permissions"] = {"system.network.read"};
        circleDoc["script"] = R"(const widget={render({circleExpanded}){
            return {dependencies:0,circle:{value:"UP",hint:"test",state:"active"},
                ...(circleExpanded?{scene:{type:"text",text:"detail"}}:{})};
        }})";
        auto circlePackage = WidgetCatalog::Parse(circleDoc.dump());
        Check(circlePackage.has_value(), "circle empty-collapsed-scene fixture");
        WidgetHost circleHost;
        Check(circleHost.Start(window, *circlePackage, {}, {}, 4), "circle worker launch");
        circleHost.CircleExpanded(false);
        circleHost.GpuFrame(320, 180, WidgetBackground::Ready);
        const bool collapsedReady = Wait(circleHost) && circleHost.CircleReady(false);
        if (!collapsedReady) {
            for (const auto& entry : PluginRuntimeLog::Current().Since(0))
                if (entry.pluginId == circlePackage->id)
                    std::cerr << "circle " << entry.event << " " << entry.text << "\n";
            for (const auto& entry : PluginRuntimeLog::Current().Since(0, circlePackage->id))
                std::cerr << "circle-console " << entry.text << "\n";
        }
        Check(collapsedReady, "collapsed circle summary ready");
        Sleep(80);
        Check(!circleHost.Failed(), "active circle survives scheduled frame ticks");
        circleHost.CircleExpanded(true);
        for (int tick = 0; tick < 100 && !circleHost.CircleReady(true); ++tick) {
            circleHost.TakeUpdate();
            Sleep(10);
        }
        Check(circleHost.CircleReady(true), "expanded circle frame becomes ready");
        circleHost.Stop();
        doc["manifest"]["id"] = "org.demo.test";
        doc["script"] =
            R"(const widget={render({data}){if(Object.keys(data).join()!=='cpu')throw Error();return {dependencies:1,scene:{type:'text',text:'OK'}}}})";
        auto fixture = WidgetCatalog::Parse(doc.dump());
        Check(fixture.has_value(), "fixture");
        const auto dir =
            std::filesystem::temp_directory_path() /
            ("KongWidgetTest-" + std::to_string(GetCurrentProcessId()) + "-" + std::to_string(GetTickCount64()));
        const auto path = dir.u8string();
        PluginInstaller installer(path);
        const bool desktopFixtures = argc == 3 && std::string(argv[1]) == "--desktop-fixtures";
        if (desktopFixtures || (argc == 3 && std::string(argv[1]) == "--container-fixtures")) {
            using Json = nlohmann::json;
            const auto root = std::filesystem::u8path(argv[2]);
            for (const auto* name : {"dock-cpu", "dock-media", "dock-network", "island-weather", "island-network",
                                     "island-reply", "dock-lagoon", "island-night", "apple-weather"}) {
                std::ifstream input(root / (std::string(name) + ".kong"), std::ios::binary);
                auto bytes = std::string(std::istreambuf_iterator<char>(input), {});
                auto pack = WidgetCatalog::Parse(bytes);
                Check(pack.has_value(), name);
                Check(installer.Commit(Operation::Install, *pack), "container native installation");
                auto modified = Json::parse(bytes);
                if (!pack->theme.empty())
                    modified["theme"]["accent"] = "#115577";
                else if (!pack->schema.empty())
                    modified["settings"]["groups"][0]["title"] = "modified";
                else
                    modified["manifest"]["name"] = "modified";
                Check(!WidgetCatalog::Parse(modified.dump()), "container integrity");
            }
            WidgetCatalog installed(path);
            const auto* weather = installed.At(installed.Index("dev.demo.apple-weather"));
            Check(weather && !weather->schema.empty(), "weather settings parsed");
            {
                const auto legacy = dir / "legacy";
                const auto folder = legacy / "Plugins";
                std::filesystem::create_directories(folder);
                const auto old = weather->id + ".1.json";
                std::ofstream(folder / old)
                    << R"({"version":1,"enabled":true,"locked":false,"material":"none","placed":true,"x":112,"y":150,"width":360,"height":360})";
                std::ofstream(folder / (old + ".settings"))
                    << Json{{"current", weather->version}, {"versions", {{weather->version, {{"unit", "f"}}}}}}.dump();
                std::ofstream(folder / (old + ".state")) << "persisted";
                std::ofstream(folder / "embedded-v1.json")
                    << R"({"version":1,"ids":["dev.demo.dock-network","dev.demo.dock-network"]})";
                PluginInstanceRegistry before(legacy.u8string(), false), after(legacy.u8string(), false),
                    emb(legacy.u8string(), true);
                Check(before.Load(installed) && before.Items().size() == 1 && before.Items().front().enabled,
                      "import desktop preferences");
                const auto record = before.Items().front();
                PluginSettings migrated;
                migrated.Load(*weather, before.Base(record));
                Check(Json::parse(migrated.Values()).at("unit") == "f" && std::filesystem::exists(folder / old) &&
                          std::filesystem::exists(std::filesystem::u8path(before.Base(record) + ".state")),
                      "keep legacy and import state and parameters");
                Check(after.Load(installed) && after.Items().size() == 1 && after.Items().front().id == record.id,
                      "idempotent migration");
                Check(emb.Load(installed) && emb.Items().size() == 1 &&
                          emb.Items().front().plugin == "dev.demo.dock-network",
                      "import embedded order once");
                Check(before.Commit({}), "persist deletion");
                PluginInstanceRegistry empty(legacy.u8string(), false);
                Check(empty.Load(installed) && empty.Items().empty(), "no resurrection from old profile");
                std::vector<std::filesystem::path> owned;
                Check(user_data::Inventory(legacy, owned) &&
                          std::find(owned.begin(), owned.end(),
                                    std::filesystem::path("Plugins") / "instances" / (record.id + ".json.settings")) !=
                              owned.end(),
                      "profile move includes UUID data");
                std::ofstream(folder / "desktop-v2.json") << "{";
                PluginInstanceRegistry corrupt(legacy.u8string(), false);
                Check(!corrupt.Load(installed) && std::filesystem::file_size(folder / "desktop-v2.json") == 1,
                      "do not overwrite damaged index");
            }
            DesktopWidgets desktop(GetModuleHandleW(nullptr), path, [] {});
            Check(desktop.Add(*weather) && desktop.Add(*weather), "two independent windows");
            auto read = [&] { return Json::parse(desktop.Configure(*weather, R"({"action":"get"})")); };
            auto settingsList = read();
            Check(settingsList.at("instances").size() == 2, "two instances listed");
            for (const auto& entry : settingsList.at("instances")) {
                std::ifstream file(dir / "Plugins" / "instances" /
                                   (entry.at("instanceId").get<std::string>() + ".json"));
                auto placement = Json::parse(file);
                Check(placement.at("placed") == true && placement.at("x").is_number_integer() &&
                          placement.at("y").is_number_integer(),
                      "persist initial plugin window position before the first drag");
            }
            Json update = {{"action", "set"},
                           {"instanceId", settingsList.at("instances").at(0).at("instanceId")},
                           {"instance", 1},
                           {"packageVersion", weather->version},
                           {"revision", settingsList.at("instances").at(0).at("revision")},
                           {"key", "unit"},
                           {"value", "f"}};
            auto apply = [&] { return Json::parse(desktop.Configure(*weather, update.dump())); };
            const auto field = update;
            update["action"] = "layout";
            update["key"] = "position";
            update["value"] = "center";
            Check(apply().at("instances").at(0).at("layout").at("position") == "center", "move the first instance");
            update["key"] = "locked";
            update["value"] = true;
            Check(apply().at("ok") == true, "lock the first instance");
            update["key"] = "opacity";
            update["value"] = 71;
            Check(apply().at("ok") == true, "set first instance opacity");
            update["value"] = 29;
            Check(apply().at("ok") == false, "reject invalid opacity");
            update = field;
            update["action"] = "preview";
            Check(apply().at("ok") == true && read().at("instances").at(0).at("values").at("unit") == "auto",
                  "preview never saves");
            update["action"] = "cancel";
            Check(apply().at("ok") == true, "cancel settings preview");
            update["action"] = "set";
            Check(apply().at("ok") == true && apply().at("ok") == false, "save and reject stale revision");
            desktop.Shutdown();
            desktop.Restore(installed);
            const auto restored = read().at("instances");
            Check(restored.at(0).at("values").at("unit") == "f" && restored.at(1).at("values").at("unit") == "auto",
                  "independent persisted settings");
            Check(restored.at(0).at("layout").at("opacity") == 71 && restored.at(0).at("layout").at("locked") == true &&
                      restored.at(1).at("layout").at("opacity") == 100,
                  "instance-specific layout survives restart");
            update["revision"] = restored.at(0).at("revision");
            update["value"] = "invalid";
            Check(apply().at("ok") == false, "reject unknown choice");
            const auto originalId = update.at("instanceId").get<std::string>();
            Check(originalId.size() == 36 && restored.at(0).at("instanceId") == originalId, "stable desktop UUID");
            update["action"] = "rename";
            update["name"] = "North";
            Check(apply().at("instances").at(0).at("name") == "North", "rename desktop");
            update["action"] = "copy";
            Check(apply().at("ok") == true && desktop.Count() == 3, "duplicate desktop");
            auto duplicate = read().at("instances").at(2);
            Check(duplicate.at("instanceId") != originalId && duplicate.at("values").at("unit") == "f",
                  "copy saved values only");
            update["action"] = "disable";
            Check(apply().at("ok") == true && desktop.Count() == 2, "disable desktop");
            desktop.Shutdown();
            desktop.Restore(installed);
            Check(desktop.Count() == 2 && read().at("instances").at(0).at("enabled") == false, "retain stopped record");
            update["revision"] = read().at("instances").at(0).at("revision");
            update["action"] = "set";
            update["key"] = "unit";
            update["value"] = "c";
            Check(apply().at("ok") == true && desktop.Count() == 2, "edit paused instance without launching it");
            Check(apply().at("ok") == false, "reject stale paused revision");
            update["action"] = "layout";
            update["key"] = "opacity";
            update["value"] = 84;
            Check(apply().at("ok") == true && desktop.Count() == 2, "edit paused instance layout");
            update["action"] = "enable";
            Check(apply().at("ok") == true && desktop.Count() == 3, "enable desktop");
            const auto resumed = read().at("instances").at(0);
            Check(resumed.at("values").at("unit") == "c" && resumed.at("layout").at("opacity") == 84,
                  "resume with saved preferences");
            update["action"] = "layout";
            update["key"] = "reset";
            update["value"] = true;
            Check(apply().at("instances").at(0).at("layout").at("opacity") == 100, "reset instance layout");
            update.erase("key");
            update.erase("value");
            update["revision"] = read().at("instances").at(0).at("revision");
            update["action"] = "reset";
            Check(apply().at("instances").at(0).at("values").at("unit") == "auto", "reset instance");
            update["action"] = "remove";
            update["confirmed"] = true;
            Check(apply().at("ok") == true && desktop.Add(*weather), "reuse free desktop number");
            const auto fresh = read().at("instances").back();
            Check(fresh.at("instance") == 1 && fresh.at("instanceId") != originalId &&
                      fresh.at("values").at("unit") == "auto",
                  "no stale desktop settings");
            update["revision"] = fresh.at("revision");
            update["action"] = "set";
            update["value"] = "c";
            Check(apply().at("ok") == false, "stale UUID cannot modify replacement");
            desktop.Shutdown();
            {
                WidgetHost renderer;
                Check(renderer.Start(nullptr, *weather, {}, [] {}), "headless settings host");
                WidgetCanvas surface;
                WidgetBitmap result;
                std::vector<LabelLayout> labels;
                auto draw = [&] {
                    Check(surface.Begin(360, 360, 96), "settings surface");
                    renderer.Draw(surface, 360, 360, &labels, WidgetBackground::Ready);
                    Check(surface.Finish(result), "settings raster");
                };
                Metrics sample;
                sample.weather = 20;
                renderer.Update(sample);
                draw();
                Check(Wait(renderer), "weather frame");
                draw();
                auto has = [&](const std::wstring& label) {
                    return std::any_of(labels.begin(), labels.end(), [&](const auto& l) { return l.text == label; });
                };
                Check(has(L"°C"), "default Celsius");
                renderer.Settings(R"({"unit":"f","title":"new title","showHumidity":false})");
                Check(Wait(renderer), "settings update triggers redraw");
                draw();
                Check(has(L"°F") && has(L"new title") && !has(L"湿度"), "settings change actual scene");
            }
            if (desktopFixtures) {
                std::filesystem::remove_all(dir);
                std::cout << "desktop fixtures passed\n";
                return 0;
            }
            EmbeddedWidgets runtime(path, [] {});
            for (std::size_t index = 1; auto* p = installed.At(index); ++index)
                if (p->Embedded())
                    Check(Json::parse(runtime.Configure(installed, *p, Json{{"action", "toggle"}})).at("ok") == true,
                          "enable extension");
            runtime.Shutdown();
            runtime.Restore(installed);
            Check(runtime.Views(true).size() == 4 && runtime.Views(false).size() == 4, "restore embedded selection");
            auto pump = [&](bool expand) {
                bool ready = false;
                for (int tick = 0; tick < 300 && !ready; ++tick) {
                    runtime.Drain(true, true, expand);
                    ready = true;
                    for (bool dock : {true, false})
                        for (const auto& v : runtime.Views(dock)) {
                            if (v.slot.find("theme") != std::string::npos) {
                                Check(!v.bitmap && v.theme.opacity > 0, "static theme");
                                continue;
                            }
                            if ((v.slot == "island.expanded@1" && !expand) || (v.slot == "island.compact@1" && expand))
                                continue;
                            if (!v.bitmap || std::count_if(v.bitmap->pixels.begin(), v.bitmap->pixels.end(),
                                                           [](auto color) { return color != 0; }) < 120)
                                ready = false;
                        }
                    if (!ready)
                        Sleep(15);
                }
                Check(ready, "embedded renders within timeout");
            };
            pump(false);
            pump(true);
            // Exercise the production EmbeddedWidgets path for a circle. The
            // first collapsed drain must register the detail viewport before
            // the worker is asked for its first expanded frame.
            const auto embeddedViews = runtime.Views(false);
            if (const auto circleIt = std::find_if(embeddedViews.begin(), embeddedViews.end(),
                                                   [](const auto& view) { return view.slot == "island.circle@1"; });
                circleIt != embeddedViews.end()) {
                auto circleView = *circleIt;
                Check(circleView.circle.has_value(), "embedded circle summary available");
                const auto owner = static_cast<std::uintptr_t>(0xfeed);
                if (circleView.detail)
                    circleView.detail(owner, true);
                bool detailReady = false;
                for (int tick = 0; tick < 240 && !detailReady; ++tick) {
                    runtime.Drain(true, true, true);
                    detailReady = !circleView.ready || circleView.ready();
                    if (!detailReady)
                        Sleep(10);
                }
                Check(detailReady, "embedded circle detail becomes ready after viewport registration");
                if (circleView.detail)
                    circleView.detail(owner, false);
            }
            Check(runtime.DataFields() & 1, "CPU direct binding subscribes");
            Check(runtime.WeatherRequested(), "expanded weather consumer");
            runtime.Drain(true, true, true, 0);
            Check(!runtime.WeatherRequested(), "legacy overflow card suspends subscription");
            pump(true);
            const std::string networkId = "dev.demo.dock-network";
            auto networkOptions = [&](const Json& request) {
                return Json::parse(runtime.Configure(installed, *installed.At(installed.Index(networkId)), request));
            };
            const auto networkState = networkOptions(Json{{"action", "get"}});
            Json change = {{"action", "set"},
                           {"instanceId", networkState.at("instances").at(0).at("instanceId")},
                           {"instance", 2},
                           {"packageVersion", networkState.at("packageVersion")},
                           {"revision", networkState.at("instances").at(0).at("revision")},
                           {"key", "unit"},
                           {"value", "KB/s"}};
            Check(!networkOptions(change).at("ok").get<bool>(), "reject nonexistent embedded instance");
            change["instance"] = 1;
            Check(networkOptions(change).at("ok") == true, "change embedded setting");
            for (bool allow : {false, true}) {
                Check(installer.SetAccess(*installed.At(installed.Index(networkId)), 4, allow),
                      "change network access");
                installed = WidgetCatalog(path);
                runtime.Reload(installed, networkId);
                pump(true);
                Check(bool(runtime.DataFields() & 8) == allow,
                      "reconcile active data subscriptions after permission change");
                const auto state = networkOptions(Json{{"action", "get"}});
                Check(state.at("instances").at(0).at("values").at("unit") == "KB/s",
                      "retain preference across permission changes");
            }
            change["action"] = "copy";
            Check(networkOptions(change).at("ok") == true, "duplicate Dock item");
            const auto two = networkOptions(Json{{"action", "get"}}).at("instances");
            Check(two.size() == 2 && two.at(1).at("values").at("unit") == "KB/s" &&
                      two[0]["instanceId"] != two[1]["instanceId"],
                  "independent Dock identities");
            change["action"] = "later";
            Check(networkOptions(change).at("instances").at(1).at("instanceId") == change.at("instanceId"),
                  "move by UUID");
            runtime.Shutdown();
            runtime.Restore(installed);
            Check(runtime.Views(true).size() == 5 &&
                      networkOptions(Json{{"action", "get"}}).at("instances").at(1).at("instanceId") ==
                          change.at("instanceId"),
                  "Dock ordering survives restart");
            const auto* island = installed.At(installed.Index("dev.demo.island-weather"));
            const auto blocked = Json::parse(
                runtime.Configure(installed, *island, Json{{"action", "add"}, {"packageVersion", island->version}}, 0));
            Check(blocked.at("error") == "slot-full" && blocked.at("instances").size() == 1,
                  "reject full native island layout");
            runtime.Drain(false, false, false);
            Check(!runtime.WeatherRequested() && !runtime.DataFields(), "hidden containers release subscriptions");
            runtime.Shutdown();
            std::filesystem::remove_all(dir);
            std::cout << "container fixtures passed\n";
            return 0;
        }
        Check(!installer.Commit(Operation::Install, *demo), "reserved id");
        Check(installer.Commit(Operation::Install, *fixture) && WidgetCatalog(path).Index(fixture->id) == 1,
              "local install and discovery");
        {
            const auto file = (dir / "Plugins" / "state.1.json.state").u8string();
            const auto old = nlohmann::json::parse(R"({"version":1,"data":{"visits":3}})");
            const auto next = nlohmann::json::parse(R"({"version":2,"data":{"visits":4}})");
            Check(WidgetStateStore(file, "1.0.0", 1).Save(old), "write instance state");
            WidgetStateStore update(file, "2.0.0", 1);
            Check(update.Load() == old && update.Save(next), "restore and migrate state");
            Check(WidgetStateStore(file, "1.0.0", 1).Load() == old, "rollback own snapshot");
            Check(WidgetStateStore(file, "2.0.0", 0).Load().is_null(), "revoke isolates state");
            Check(WidgetStateStore(file + ".other", "2.0.0", 1).Load().is_null(), "instance isolation");
            auto bad = next;
            bad["data"]["visits"] = std::string(10000, 'a');
            Check(!update.Save(bad) && WidgetStateStore(file, "2.0.0", 1).Load() == next,
                  "failed save preserves old file");
            WidgetStateStore::Clear(file);
            Check(!std::filesystem::exists(std::filesystem::u8path(file)), "clear on revoke");
        }
        Check(!installer.Commit(Operation::Install, *fixture), "same version rejected");
        doc["manifest"]["version"] = "1.2.0";
        auto upgraded = WidgetCatalog::Parse(doc.dump());
        Check(upgraded && installer.Commit(Operation::Install, *upgraded) &&
                  WidgetCatalog(path).At(1)->version == "1.2.0",
              "upgrade");
        Check(installer.Commit(Operation::Rollback, *fixture) && WidgetCatalog(path).At(1)->version == "1.0.0",
              "rollback");
        Check(installer.Commit(Operation::Uninstall, *fixture) && !WidgetCatalog(path).At(1), "uninstall");
        std::filesystem::remove(dir / "Plugins");
        std::filesystem::remove(dir);
        Check(fixture && host.Start(window, *fixture), "filtered subscriptions");
        host.Update({1., 2., 3.});
        paint();
        Check(Wait(host) && paint(), "only declared fields cross the pipe");
        host.Stop();
        using ui::PageCommand;
        Check(ui::ParsePageCommand(L"v1|widget|add|1") == PageCommand::WidgetAddFirst &&
                  ui::ParsePageCommand(L"v1|widget|revoke|1") == PageCommand::WidgetRevokeFirst &&
                  ui::ParsePageCommand(L"v1|widget|grant|176") == PageCommand::WidgetGrantLast &&
                  ui::ParsePageCommand(L"v1|widget|grant|177") == PageCommand::Invalid &&
                  ui::ParsePageCommand(L"v1|widget|uninstall|16") == PageCommand::WidgetUninstallLast &&
                  ui::ParsePageCommand(L"v1|widget|add|17") == PageCommand::Invalid,
              "desktop commands");
        auto v2 = doc;
        v2["source"] = "fixture";
        v2["license"] = "test";
        v2["size"] = {320, 152};
        v2["script"] =
            R"(const widget={render({data,event}){if('gpu' in data)throw Error();return {dependencies:7,scene:{type:'text',text:event}}}})";
        auto standalone = WidgetCatalog::Parse(v2.dump());
        {
            auto probe = v2;
            probe["manifest"]["id"] = "org.demo.console";
            probe["script"] = R"(console.info("loading");
                const widget={render({event}){
                    console.log("event",event,{ok:true});
                    console.warn("line\n\t<em>test</em>");
                    console.debug("x".repeat(700));
                    for(let i=0;i<20;i++)console.error("error",i);
                    return {dependencies:0,scene:{type:'text',text:'ok'}};
                }})";
            const auto logging = WidgetCatalog::Parse(probe.dump());
            Check(logging && WidgetHost::CheckFirstFrame(*logging), "logging works during preflight");
            Check(host.Start(window, *logging, {}, {}, 3), "script log worker");
            paint();
            Check(Wait(host) && !host.Failed() && paint(), "script logs preserve render protocol");
            host.Stop();
            const auto batch = PluginRuntimeLog::Current().Since(0, logging->id);
            Check(batch.size() == 8 && batch[0].text == "loading" && batch[1].text == R"(event mount {"ok":true})" &&
                      batch[2].level == "warn" && batch[2].text == "line  <em>test</em>" && batch[3].level == "debug" &&
                      batch[3].text.size() == 256 && batch[4].level == "error" && batch[4].instance == 3,
                  "bounded console output with instance identity");
            Check(PluginRuntimeLog::Current().Since(0, demo->id).empty() &&
                      PluginRuntimeLog::Current().Since(batch.back().id, logging->id).empty(),
                  "console streams and cursors isolated");
            probe["script"] = R"(const widget={render(){console.error("before throw");throw Error("private")}})";
            const auto failing = WidgetCatalog::Parse(probe.dump());
            Check(failing && host.Start(window, *failing), "failing script worker");
            paint();
            Check(Wait(host) && host.Failed(), "script failure reported");
            host.Stop();
            const auto errors = PluginRuntimeLog::Current().Since(batch.back().id, logging->id);
            Check(errors.size() == 1 && errors.front().text == "before throw",
                  "explicit output survives failure without implicit exception details");
        }
        {
            auto conditional = v2;
            conditional["manifest"]["permissions"] = {"system.cpu.read", "system.memory.read"};
            conditional["script"] =
                R"(let field=1;const widget={render({settings}){if(settings)field=settings.memory?2:1;return {dependencies:field,scene:{type:'text',text:'probe'}}}})";
            auto probe = WidgetCatalog::Parse(conditional.dump());
            Check(probe && host.Start(window, *probe), "conditional subscription host");
            paint();
            Check(Wait(host) && paint() && host.Subscriptions() == 1, "only real reads subscribed");
            host.Settings(R"({"memory":true})");
            Check(Wait(host) && paint() && host.Subscriptions() == 2, "settings switch subscriptions");
            host.Stop();
            Check(!host.Subscriptions(), "destroyed instance drops dependencies");
        }
        Check(standalone && !standalone->extension && standalone->width == 320, "standalone metadata");
        {
            auto clockDoc = v2;
            clockDoc["script"] =
                R"(const widget={render({time}){return {dependencies:0,frameRate:30,scene:{type:"text",text:String(time)}}}})";
            auto clockPackage = WidgetCatalog::Parse(clockDoc.dump());
            Check(clockPackage && host.Start(window, *clockPackage), "canvas clock scheduler starts");
            paint();
            Check(Wait(host) && paint(), "canvas clock first frame");
            Sleep(120);
            Check(host.Stats().requests >= 3 && !host.Failed(), "visible canvas clock advances");
            host.Visible(false);
            Sleep(80);
            const auto paused = host.Stats().requests;
            Sleep(120);
            Check(host.Stats().requests == paused, "hidden canvas clock stops");
            host.Visible(true);
            Check(Wait(host) && paint(), "canvas clock resumes");
            Sleep(100);
            Check(host.Stats().requests > paused && !host.Failed(), "resumed canvas advances");
            host.Stop();
        }
        {
            auto materialDoc = v2;
            materialDoc["material"] = {{"type", "glass"}, {"fallback", "#123456ff"}};
            materialDoc["script"] =
                R"(const widget={render:()=>({dependencies:0,scene:{type:'text',text:'material'}})})";
            auto material = WidgetCatalog::Parse(materialDoc.dump());
            Check(material && material->materialFallback == 0x123456ffu && material->glass,
                  "material package metadata");
            Check(host.Start(window, *material), "material fallback host starts");
            host.ReplaySample({}, 0);
            paint();
            Check(Wait(host) && paint() && bitmap.pixels[100 * 400 + 10] == 0xff123456,
                  "glass fallback draws when material is unavailable");
            Check(canvas.Begin(400, 190, 96) && host.Draw(canvas, 400, 190, nullptr, WidgetBackground::Ready) &&
                      canvas.Finish(bitmap) && bitmap.pixels[100 * 400 + 10] == 0,
                  "material fallback is skipped when the window reports ready");
            host.Stop();
            materialDoc["material"]["type"] = "none";
            material = WidgetCatalog::Parse(materialDoc.dump());
            Check(material && host.Start(window, *material), "none material fixture");
            host.ReplaySample({}, 0);
            paint();
            Check(Wait(host) && paint() && bitmap.pixels[100 * 400 + 10] == 0xff123456,
                  "preview keeps package fallback");
            Check(canvas.Begin(400, 190, 96) && host.Draw(canvas, 400, 190, nullptr, WidgetBackground::Transparent) &&
                      canvas.Finish(bitmap) && bitmap.pixels[100 * 400 + 10] == 0,
                  "transparent desktop suppresses package fallback");
            host.Stop();
            materialDoc["material"]["fallback"] = "red";
            Check(!WidgetCatalog::Parse(materialDoc.dump()), "invalid fallback color rejected");
            materialDoc.erase("material");
            materialDoc["assets"] = {{"assets/../outside.png", "AA=="}};
            Check(!WidgetCatalog::Parse(materialDoc.dump()), "image traversal rejected before install");
        }
        v2["manifest"]["requires"] = {"layout.flex", "unknown.feature"};
        Check(!WidgetCatalog::Parse(v2.dump(), &unsupported) && unsupported == "unknown.feature", "unknown feature");
        v2["manifest"]["requires"] = {"layout.flex", "layout.flex"};
        Check(!WidgetCatalog::Parse(v2.dump()), "duplicate feature");
        v2["manifest"]["requires"] = {"layout.flex"};
        Check(WidgetCatalog::Parse(v2.dump()).has_value(), "supported feature");
        v2["size"] = {0, 152};
        Check(!WidgetCatalog::Parse(v2.dump()), "invalid standalone dimensions");
        if (argc == 2) {
            std::ifstream input(argv[1], std::ios::binary);
            standalone = WidgetCatalog::Parse(std::string(std::istreambuf_iterator<char>(input), {}));
            Check(standalone && !standalone->extension, "compiled demo package");
        }
        Check(host.Start(window, *standalone), "start V2");
        host.Update({38., 67., 24.});
        paint();
        Check(Wait(host) && paint(), "first paint");
        const auto first = bitmap.pixels;
        if (argc == 2) {
            const auto dpi = static_cast<int>(GetDpiForWindow(window));
            auto pointer = [&](UINT message, int x, int y) {
                return host.Pointer(window, message, MAKELPARAM(MulDiv(x, dpi, 96), MulDiv(y, dpi, 96)), {true})
                    .has_value();
            };
            Check(!pointer(WM_LBUTTONDOWN, 200, 25) && !pointer(WM_LBUTTONDOWN, 384, 12),
                  "native drag and close regions");
            Check(pointer(WM_LBUTTONDOWN, 74, 118) && pointer(WM_LBUTTONUP, 200, 118), "release on other meter");
            Sleep(60);
            Check(!host.TakeUpdate() && GetCapture() != window, "cancelled press has no effect");
            Check(pointer(WM_LBUTTONDOWN, 74, 118) && pointer(WM_LBUTTONUP, 74, 118), "press on CPU");
            Check(Wait(host) && paint() && first != bitmap.pixels, "changed CPU meter");
            for (size_t y = 60; y < 175; ++y)
                for (size_t x = 155; x < 383; ++x)
                    Check(first[y * 400 + x] == bitmap.pixels[y * 400 + x], "sibling meter is unchanged");
            Check(pointer(WM_LBUTTONDOWN, 74, 118) && pointer(WM_LBUTTONUP, 74, 118), "second press");
            Check(Wait(host) && paint() && first == bitmap.pixels, "restored CPU meter");
            Check(host.Navigate(VK_RETURN) && Wait(host) && paint(), "activate clicked CPU by keyboard");
            Check(!host.Navigate('X') && !host.Navigate(VK_DOWN), "ignore unrelated keys");
            Check(host.Navigate(VK_SPACE, false, true) && !host.InputPending(), "no auto-repeat activation");
            Check(host.Navigate(VK_SPACE) && Wait(host) && paint(), "restore CPU by keyboard");
            host.Input(window, WM_KILLFOCUS, 0, 0, {true});
            Check(!host.Navigate(VK_RETURN) && Wait(host) && paint() && first == bitmap.pixels,
                  "blur clears focus ring");
        }
        host.Hover(true);
        Check(Wait(host) && paint() && first != bitmap.pixels, "hover state");
        host.Hover(false);
        Check(Wait(host) && paint(), "mouse leave");
        host.Click();
        Check(Wait(host) && paint() && first != bitmap.pixels, "double press");
        host.Stop();
        auto invalidScene = v2;
        invalidScene["size"] = {320, 152};
        {
            auto gestureDoc = invalidScene;
            gestureDoc["script"] = R"(let clicks=0,over=0,wheels=0,cancels=0;
              const widget={render({event,target}){
                if(event==="press")clicks++;
                if(event==="enter")over=target;
                if(event==="wheel")wheels++;
                if(event==="pointercancel")cancels++;
                return {dependencies:0,patch:{root:1,remove:[],put:[
                  [1,{type:"column"},[2,3],15],
                  [2,{type:"text",text:[clicks,over,wheels,cancels].join("/"),height:40},[],0],
                  [3,{type:"text",text:"button",height:40},[],129]
                ]}}
              }})";
            auto fixturePackage = WidgetCatalog::Parse(gestureDoc.dump());
            Check(fixturePackage && host.Start(window, *fixturePackage), "full surface gesture fixture");
            paint();
            Check(Wait(host) && paint(), "gesture first frame");
            static int moves = 0;
            const WidgetInputOptions movable{false, [](HWND hwnd, POINT) {
                                                 Check(GetCapture() != hwnd,
                                                       "capture released before entering native move loop");
                                                 ++moves;
                                             }};
            auto pointer = [&](UINT message, int x, int y, WidgetInputOptions options, unsigned dpi = 96) {
                return host.Pointer(window, message, MAKELPARAM(x, y), options, dpi).has_value();
            };
            auto verify = [&](const wchar_t* expected) {
                std::vector<LabelLayout> labels;
                Check(Wait(host) && canvas.Begin(400, 190, 96) && host.Draw(canvas, 400, 190, &labels) &&
                          canvas.Finish(bitmap) && !labels.empty() && labels.front().text == expected,
                      "gesture event counters");
            };
            Check(!pointer(WM_LBUTTONDOWN, 384, 12, {true}) && !host.Wheel(384, 12, 40, {true}),
                  "visible close owns corner");
            pointer(WM_MOUSEMOVE, 384, 12, movable);
            verify(L"0/1/0/0");
            Check(host.Wheel(384, 12, 40, movable), "hidden close admits wheel");
            verify(L"0/1/1/0");
            Check(pointer(WM_LBUTTONDOWN, 384, 12, movable) && pointer(WM_LBUTTONUP, 384, 12, movable),
                  "click former close area");
            verify(L"1/1/1/0");
            for (unsigned dpi : {96u, 144u, 192u}) {
                const int start = MulDiv(100, dpi, 96);
                const int dx = std::max(1, GetSystemMetricsForDpi(SM_CXDRAG, dpi));
                const int before = moves;
                Check(pointer(WM_LBUTTONDOWN, start, start, movable, dpi), "press full surface");
                pointer(WM_MOUSEMOVE, start + dx - 1, start, movable, dpi);
                Check(moves == before && GetCapture() == window, "below drag threshold");
                Check(pointer(WM_MOUSEMOVE, start + dx, start, movable, dpi) && moves == before + 1,
                      "DPI drag threshold");
                Check(!pointer(WM_LBUTTONUP, start + dx, start, movable, dpi), "move consumes click");
            }
            Check(pointer(WM_LBUTTONDOWN, 80, 79, movable), "press nested button");
            pointer(WM_MOUSEMOVE, 80, 80, movable);
            pointer(WM_MOUSEMOVE, 80, 140, movable);
            Check(moves == 4 && GetCapture() != window, "drag continues across child boundary");
            verify(L"1/1/1/1");
            Check(pointer(WM_LBUTTONDOWN, 100, 100, movable) && pointer(WM_LBUTTONUP, 160, 100, movable),
                  "coalesced move");
            for (UINT cancel : {WM_CANCELMODE, WM_CAPTURECHANGED, WM_KILLFOCUS}) {
                Check(pointer(WM_LBUTTONDOWN, 100, 100, movable), "press before cancellation");
                host.Input(window, cancel, 0, 0, movable);
                Check(GetCapture() != window && !pointer(WM_LBUTTONUP, 100, 100, movable), "cancel clears gesture");
            }
            Check(pointer(WM_LBUTTONDOWN, 100, 100, {}), "locked press");
            pointer(WM_MOUSEMOVE, 160, 100, {});
            Check(pointer(WM_LBUTTONUP, 160, 100, {}) && moves == 4, "locked content remains clickable without moving");
            verify(L"2/1/1/1");
            host.Stop();
        }
        auto wheelDoc = invalidScene;
        wheelDoc["script"] = R"(let y=0,over=0;
          const widget={render({event,delta,target}){
            if(event==="wheel"){
              if(delta!==40||target!==1)throw Error("wheel");
              y=delta;
            }
            if(event==="enter")over=target;
            return {dependencies:0,patch:{root:1,remove:[],put:[
              [1,{type:"column",scrollY:y},[2,3],8],
              [2,{type:"text",text:"one",height:40},[],4],
              [3,{type:"text",text:"two"+over,height:190},[],4]
            ]}}
          }})";
        auto wheelPackage = WidgetCatalog::Parse(wheelDoc.dump());
        Check(wheelPackage && host.Start(window, *wheelPackage), "wheel fixture");
        paint();
        Check(Wait(host) && paint(), "wheel first frame");
        const auto scale = static_cast<int>(GetDpiForWindow(window));
        POINT point{MulDiv(70, scale, 96), MulDiv(20, scale, 96)};
        host.Input(window, WM_MOUSEMOVE, 0, MAKELPARAM(point.x, point.y), {true});
        Check(Wait(host) && paint(), "hover first row");
        Check(ClientToScreen(window, &point) != FALSE, "wheel screen coordinates");
        const auto position = MAKELPARAM(point.x, point.y);
        Check(!host.Input(window, WM_MOUSEWHEEL, MAKEWPARAM(MK_CONTROL, -WHEEL_DELTA), position, {true}),
              "ignore Ctrl+wheel");
        Check(host.Input(window, WM_MOUSEWHEEL, MAKEWPARAM(0, -WHEEL_DELTA), position, {true}).has_value(),
              "route wheel");
        Check(Wait(host) && paint() && !host.Failed(), "native wheel moves one row");
        Check(Wait(host) && !host.Failed(), "stationary cursor enters next row");
        std::vector<LabelLayout> labels;
        Check(canvas.Begin(400, 190, 96) && host.Draw(canvas, 400, 190, &labels) && canvas.Finish(bitmap) &&
                  labels.size() == 1 && labels[0].text == L"two3" && labels[0].bounds.y == 0,
              "clipped label and hover target");
        host.Stop();
        invalidScene["script"] =
            R"(const widget={render(){return {dependencies:1,patch:{root:1,put:[[1,{type:"row"},[1],1]],remove:[]}}}})";
        auto cyclic = WidgetCatalog::Parse(invalidScene.dump());
        Check(cyclic && !WidgetHost::CheckFirstFrame(*cyclic), "trusted renderer rejects a cycle at install");
        invalidScene["script"] = R"(const widget={render({event}){return event==="mount"
            ? {dependencies:1,scene:{type:"text",text:"saved"}}
            : {dependencies:1,patch:{root:1,put:[[1,{type:"row"},[1],1]],remove:[]}}}})";
        auto malformed = WidgetCatalog::Parse(invalidScene.dump());
        Check(malformed && host.Start(window, *malformed), "late malformed scene fixture");
        paint();
        Check(Wait(host) && paint(), "late malformed first frame");
        const auto saved = bitmap.pixels;
        host.Click();
        Check(Wait(host) && host.Failed() && paint() && bitmap.pixels == saved,
              "invalid update retains last valid frame");
        const auto error = PluginRuntimeLog::Current().Since(0).back();
        Check(error.pluginId == malformed->id && error.level == "error" && error.event == "invalid-frame",
              "invalid frame diagnostic");
        host.Stop();
        Check(installer.Commit(Operation::Install, *standalone), "install");
        auto broken = nlohmann::json::parse(standalone->bytes);
        // Subsequent fixtures exercise legacy script failures, independently
        // of the integrity checks covered by the SDK workflow regression.
        broken.erase("integrity");
        if (broken["manifest"].contains("requires")) {
            auto& required = broken["manifest"]["requires"];
            required.erase(std::remove(required.begin(), required.end(), "package.integrity"), required.end());
        }
        broken["manifest"]["version"] = "2.0.0";
        broken["script"] = "const widget={render(){throw Error('Broken update')}}";
        const auto candidate = WidgetCatalog::Parse(broken.dump());
        Check(candidate && !installer.Commit(Operation::Install, *candidate) &&
                  WidgetCatalog(path).At(1)->version == standalone->version,
              "broken update leaves old package installed");
        {
            auto reactive = broken;
            reactive["script"] = R"(const widget={render({theme,storage,event}){
                const n=(storage?.data?.n??0)+1;
                return {dependencies:0,storage:{version:1,data:{n}},scene:{type:'text',text:(theme?.foreground??'default')+n}}
            }})";
            const auto probe = WidgetCatalog::Parse(reactive.dump());
            const auto file = (dir / "Plugins" / "reactive.1.json.state").u8string();
            Check(probe && host.Start(window, *probe, file), "stateful test widget starts");
            host.ReplaySample({}, 0);
            paint();
            Check(Wait(host) && paint(), "stateful widget first frame");
            const auto before = bitmap.pixels;
            host.Theme(R"({"foreground":"#abcdef"})");
            Check(Wait(host) && paint() && before != bitmap.pixels,
                  "theme change invalidates an unsubscribed static instance");
            host.Stop();
            Check(host.Start(window, *probe, file), "restore persisted instance");
            host.ReplaySample({}, 0);
            paint();
            Check(Wait(host) && paint(), "restored instance renders");
            host.Stop();
            Check(WidgetStateStore(file, probe->version, probe->Allowed()).Load()["data"]["n"] == 2,
                  "saved state crosses actual worker restart");
            WidgetStateStore::Clear(file);
        }
        bool notified = false;
        DesktopWidgets windows(GetModuleHandleW(nullptr), path, [] {}, [&] { notified = true; });
        windows.Restore(WidgetCatalog(path));
        Check(!windows.Count(), "install does not implicitly start widgets");
        Check(windows.Add(*standalone) && windows.Add(*standalone) && windows.Count() == 2, "two separate windows");
        PluginInstanceRegistry registry(path, false);
        Check(registry.Load(WidgetCatalog(path)) && registry.Items().size() == 2, "read desktop instance preferences");
        for (const auto& record : registry.Items()) {
            std::ifstream input(std::filesystem::u8path(registry.Base(record)), std::ios::binary);
            Check(input && nlohmann::json::parse(input).at("material") == "none",
                  "new desktop plugin defaults to no material");
        }
        auto pump = [] {
            const auto until = GetTickCount64() + 1300;
            while (GetTickCount64() < until) {
                MSG m{};
                while (PeekMessageW(&m, nullptr, 0, 0, PM_REMOVE)) {
                    TranslateMessage(&m);
                    DispatchMessageW(&m);
                }
                Sleep(10);
            }
        };
        pump();
        windows.Shutdown();
        windows.Restore(WidgetCatalog(path));
        Check(windows.Count() == 2, "restore both instances");
        pump();
        Check(installer.SetAccess(*standalone, 1, false), "revoke cpu");
        Check(user_data::OwnedFile(L"org.demo.access.json", L"Plugins") &&
                  user_data::OwnedFile(L"org.demo.4.json.bak", L"Plugins") &&
                  !user_data::OwnedFile(L"org.demo.5.json", L"Plugins") &&
                  !user_data::OwnedFile(L"unrelated.json", L"Plugins"),
              "profile migration retains access and instance settings");
        WidgetCatalog live(path);
        auto current = live.At(live.Index(standalone->id));
        Check(current && current->denied == 1 && !(current->Allowed() & 1) && current->bytes == standalone->bytes,
              "persist revocation outside package");
        Check(windows.ApplyAccess(*current) && windows.Count() == 2, "reset script contexts after revoke");
        Check(host.Start(window, *current), "start denied worker");
        host.Update({10., 25., 45.});
        paint();
        Check(Wait(host) && paint(), "denied worker paint");
        host.Update({80., 25., 45.});
        Sleep(140);
        Check(!host.TakeUpdate() && !host.Failed(), "blocked samples do not reach render");
        host.Stop();
        {
            std::ofstream invalid(dir / "Plugins" / (standalone->id + ".access.json"));
            invalid << "{";
        }
        Check(WidgetCatalog(path).At(1)->Allowed() == 0, "corrupt permission settings fail closed");
        Check(installer.SetAccess(*current, 1, true), "restore only one field");
        Check(WidgetCatalog(path).At(1)->Allowed() == 1, "repair never silently grants other fields");
        for (unsigned field = 2; field <= 3; ++field)
            if (current->Requested() & (1u << (field - 1)))
                Check(installer.SetAccess(*current, field, true), "restore other requested field");
        Check(!installer.SetAccess(*current, 0, true) && !installer.SetAccess(*current, 31, true),
              "invalid permission ids");
        Check(installer.SetAccess(*current, 1, true), "regrant cpu");
        live = WidgetCatalog(path);
        current = live.At(live.Index(standalone->id));
        Check(current && current->Allowed() == current->Requested() && windows.ApplyAccess(*current),
              "restore permission");
        pump();
        broken["script"] =
            R"(const widget={render({data}){if(typeof data.cpu==="number")throw Error("late failure");return {dependencies:1,scene:{type:"text",text:"startup"}}}})";
        const auto late = WidgetCatalog::Parse(broken.dump());
        Check(late && installer.Commit(Operation::Install, *late), "empty first frame accepted");
        live = WidgetCatalog(path);
        windows.Reload(live, standalone->id, true);
        for (int i = 0; i < 4 && !notified; ++i)
            pump();
        Check(notified, "real data caused a delayed failure");
        const auto recovery = windows.DrainFailures(live);
        Check(recovery.size() == 1 && recovery[0].restored && live.At(1)->bytes == standalone->bytes,
              "automatically restore exact previous release");
        Check(windows.Count() == 2 && windows.DrainFailures(live).empty(), "restore both, no rollback loop");
        broken["manifest"]["permissions"] = nlohmann::json::array();
        broken["script"] = R"(const widget={render(){return {dependencies:0,scene:{type:"text",text:"OK"}}}})";
        const auto limited = WidgetCatalog::Parse(broken.dump());
        Check(limited && installer.Commit(Operation::Install, *limited) && !installer.Recover(*limited, *standalone),
              "automatic rollback may not expand permissions");
        Check(installer.Commit(Operation::Rollback, *standalone), "explicit rollback after permission review");
        Check(installer.Commit(Operation::Uninstall, *standalone), "uninstall");
        windows.Reload(WidgetCatalog(path), standalone->id);
        Check(!windows.Count(), "uninstall closes instances");
        std::filesystem::remove_all(dir);
        doc["script"] = "const widget={render(){while(true){}}}";
        fixture = WidgetCatalog::Parse(doc.dump());
        Check(fixture && host.Start(window, *fixture), "timeout test");
        paint();
        Check(Wait(host) && host.Failed() && !paint(), "interrupted JS falls back");
    }
    DestroyWindow(window);
    CoUninitialize();
    std::cout << "plugin catalog, isolation, render, animation, input and fallback passed\n";
}
