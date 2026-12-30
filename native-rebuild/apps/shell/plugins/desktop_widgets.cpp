#include "instance_description.h"
#include "apps/shell/plugins/desktop_widgets.h"
#include "plugin_runtime_log.h"
#include "apps/shell/plugins/plugin_installer.h"
#include "apps/shell/plugins/widget_host.h"
#include "apps/shell/plugins/widget_storage.h"
#include "apps/shell/plugins/widget_state.h"
#include "plugin_settings.h"
#include "widget_patrol.h"
#include "apps/shell/widget_session_common.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/performance/performance_monitor.h"
#include "platform/windows/text_util.h"
#include <algorithm>
#include <atomic>
#include <filesystem>
#include <regex>

namespace kongdesktop::shell::plugins {
using namespace platform::windows;
namespace {
using Json = nlohmann::json;
constexpr size_t MaxActive = 16;
} // namespace

struct DesktopWidgets::Instance {
    DesktopWidgets& owner;
    Package package;
    std::string path;
    unsigned slot;
    std::string uuid;
    widget::Limits limits;
    LocalSettingsFileStore files;
    widget::PreferencesStore store;
    widget::Preferences prefs;
    std::function<void()> settings;
    std::function<void()> reportFailure;
    WidgetHost host;
    PluginSettings parameters;
    NativeWidgetWindow window;
    // Standalone embedders without DesktopApplication still need a sampler.
    std::atomic<bool> sampled{false};
    std::unique_ptr<PerformanceMonitor> localMonitor;
    bool applying = false;
    unsigned notifiedFields = 0;
    std::string overlay;
    void RefreshResources() {
        if (!window.Handle())
            return;
        const auto dir = std::filesystem::u8path(path).parent_path().parent_path();
        std::string bytes;
        const auto file = dir / std::filesystem::u8path(package.id + "." + std::to_string(slot) + ".json.dev");
        const auto flags = GetFileAttributesW(file.c_str());
        if (flags == INVALID_FILE_ATTRIBUTES) {
            if (!overlay.empty() && GetLastError() == ERROR_FILE_NOT_FOUND) {
                WidgetHost restored;
                if (restored.Start(window.Handle(), package, path + ".state", {}, slot)) {
                    if (parameters.Enabled())
                        restored.Settings(parameters.Values());
                    restored.Visible(window.ContentVisible());
                    host.Swap(restored);
                    overlay.clear();
                }
            }
        } else if (!(flags & FILE_ATTRIBUTE_REPARSE_POINT) &&
                   files.ReadBounded(file.u8string(), MaxPackageBytes, bytes) && bytes != overlay) {
            auto dev = WidgetCatalog::Parse(bytes);
            if (dev && !dev->extension && dev->id == package.id && !(dev->Requested() & ~package.Requested())) {
                dev->denied = package.denied | 128u;
                WidgetHost preview;
                if (WidgetHost::CheckFirstFrame(*dev) && preview.Start(window.Handle(), *dev, {}, {}, slot)) {
                    preview.Visible(window.ContentVisible());
                    host.Swap(preview);
                    overlay = std::move(bytes);
                }
            }
        }
        const auto theme = dir / "theme.json";
        std::string tokens = "{}";
        if (!(GetFileAttributesW(theme.c_str()) & FILE_ATTRIBUTE_REPARSE_POINT)) {
            if (!files.ReadBounded(theme.u8string(), 1024, tokens))
                return;
            const auto doc = nlohmann::json::parse(tokens, nullptr, false);
            if (!doc.is_object())
                return;
            for (const auto& item : doc.items()) {
                const auto& k = item.key();
                const auto& v = item.value();
                if (k == "material") {
                    if (v != "glass" && v != "none")
                        return;
                } else if (k == "radius") {
                    if (!v.is_number_unsigned() || v > 64)
                        return;
                } else if (k == "fontScale") {
                    if (!v.is_number() || v < .75 || v > 2)
                        return;
                } else if ((k != "background" && k != "foreground" && k != "accent") || !v.is_string() ||
                           !std::regex_match(v.get<std::string>(), std::regex("#[a-fA-F0-9]{6}")))
                    return;
            }
        }
        host.Theme(tokens);
        window.Paint();
    }

    Instance(DesktopWidgets& parent, HINSTANCE app, const Package& p, std::string file, const InstanceRecord& record,
             std::function<void()> open)
        : owner(parent), package(p), path(std::move(file)), slot(record.number), uuid(record.id),
          limits{p.width, p.height, 80, 80, 2048, 2048}, store(files, limits), settings(std::move(open)),
          window(app, text::Wide(p.name), limits, Ports()) {
        // Start(true) also re-enables existing instances. Only default a new profile.
        const auto loaded = store.Load(path);
        prefs = loaded.value;
        if (loaded.state == widget::LoadState::Fresh)
            prefs.transparent = true;
    }
    ~Instance() {
        Stop();
    }
    void Stop() {
        patrol.Stop(host, window.Handle());
        localMonitor.reset();
        host.Stop();
        window.Stop();
    }
    bool Start(bool fresh) {
        if (fresh) {
            prefs.enabled = true;
            if (!prefs.placed && slot > 1) {
                prefs.placed = true;
                prefs.x = prefs.y = static_cast<int>(slot) * 48;
            }
        }
        if (!prefs.enabled || !window.Configure(prefs) || !window.Start())
            return false;
        parameters.Load(package, path);
        if (!StartScript())
            return false;
        // The first automatic placement is chosen by the HWND. Persist that
        // baseline so a template can restore it even before the first drag.
        const bool automatic = !prefs.placed;
        if (automatic)
            prefs = widget::Clamped(window.PreferredBounds(), limits);
        return (!fresh && !automatic) || store.Save(path, prefs);
    }
    bool StartScript() {
        if (!host.Start(window.Handle(), package, path + ".state", {}, slot))
            return false;
        if (parameters.Enabled())
            host.Settings(parameters.Values());
        overlay.clear();
        RefreshResources();
        host.Visible(window.ContentVisible());
        if (!owner.sharedSamples && package.Allowed()) {
            localMonitor = std::make_unique<PerformanceMonitor>([this, hwnd = window.Handle()] {
                if (!sampled.exchange(true))
                    PostMessageW(hwnd, NativeWidgetWindow::UpdateMessage, 0, 0);
            });
            localMonitor->SetActive(window.ContentVisible());
            if (!localMonitor->Start()) {
                host.Stop();
                return false;
            }
        }
        if (owner.visibilityChanged)
            owner.visibilityChanged();
        window.Paint();
        return true;
    }
    // Resolve presets from the actual work area so dragging also updates the detail page.
    std::vector<std::pair<std::string, POINT>> Positions() const {
        RECT bounds{};
        MONITORINFO info{sizeof(info)};
        if (window.Handle()) {
            if (!GetWindowRect(window.Handle(), &bounds) ||
                !GetMonitorInfoW(MonitorFromWindow(window.Handle(), MONITOR_DEFAULTTONEAREST), &info))
                return {};
        } else {
            const auto screen = MonitorFromPoint(POINT{prefs.x, prefs.y}, MONITOR_DEFAULTTONEAREST);
            if (!GetMonitorInfoW(screen, &info))
                return {};
            const auto dpi = GetDpiForSystem();
            bounds = {0, 0, MulDiv(prefs.width, dpi, 96), MulDiv(prefs.height, dpi, 96)};
        }
        const auto& w = info.rcWork;
        const LONG x = std::max(w.left, w.right - (bounds.right - bounds.left));
        const LONG y = std::max(w.top, w.bottom - (bounds.bottom - bounds.top));
        return {{"topLeft", {w.left, w.top}},
                {"topRight", {x, w.top}},
                {"bottomLeft", {w.left, y}},
                {"bottomRight", {x, y}},
                {"center", {(w.left + x) / 2, (w.top + y) / 2}}};
    }
    Json Layout() const {
        std::string position = "custom";
        const auto bounds = window.Handle() ? window.Bounds() : prefs;
        for (const auto& [name, point] : Positions())
            if (bounds.x == point.x && bounds.y == point.y) {
                position = name;
                break;
            }
        return {{"position", position}, {"opacity", prefs.opacity}, {"locked", prefs.locked}};
    }
    bool SetLayout(const Json& q) {
        auto next = prefs;
        const auto& key = q.at("key");
        const auto& value = q.at("value");
        if (key == "reset" && value == true) {
            next.locked = false;
            next.opacity = 100;
            const auto positions = Positions();
            if (positions.empty())
                return false;
            next.placed = true;
            next.x = positions.front().second.x;
            next.y = positions.front().second.y;
        } else if (key == "position") {
            const auto positions = Positions();
            auto it = std::find_if(positions.begin(), positions.end(), [&](const auto& p) { return p.first == value; });
            if (it == positions.end())
                return false;
            next.placed = true;
            next.x = it->second.x;
            next.y = it->second.y;
        } else if (key == "opacity" && value.is_number_integer() && value >= 30 && value <= 100) {
            next.opacity = value.get<int>();
        } else if (key == "locked" && value.is_boolean())
            next.locked = value.get<bool>();
        else
            return false;
        applying = true;
        const bool saved = window.Configure(next) && store.Save(path, next);
        if (saved)
            prefs = next;
        else
            window.Configure(prefs);
        applying = false;
        return saved;
    }
    void Action(WidgetAction action, const widget::Preferences& bounds) {
        if (applying)
            return;
        if (action == WidgetAction::Settings) {
            settings();
            return;
        }
        auto next = widget_session::ActionPreferences(action, prefs, bounds, limits, false);
        if (!next)
            return;
        if (action == WidgetAction::Reset)
            next->transparent = true;
        applying = true;
        const bool configured = window.Configure(*next);
        if (configured && !next->placed)
            *next = widget::Clamped(window.PreferredBounds(), limits);
        if (configured && store.Save(path, *next) && (next->enabled || owner.SetEnabled(uuid, false))) {
            prefs = *next;
            if (!prefs.enabled) {
                Stop();
                if (owner.visibilityChanged)
                    owner.visibilityChanged();
            }
        } else
            window.Configure(prefs);
        applying = false;
    }
    WidgetPatrol patrol;
    WidgetWindowPorts Ports() {
        WidgetWindowPorts ports{[this](WidgetCanvas& canvas, float w, float h) {
                                    const auto appearance = window.PreferredBounds();
                                    const bool ready = window.MaterialState() == WidgetMaterialState::Ready ||
                                                       appearance.solid || appearance.acrylic;
                                    const auto background = appearance.transparent ? WidgetBackground::Transparent
                                                            : ready                ? WidgetBackground::Ready
                                                                                   : WidgetBackground::Fallback;
                                    if (!host.Draw(canvas, w, h, nullptr, background) && host.Failed())
                                        canvas.Text(L"组件运行失败", {0, 0, w, h}, 14, 0xffffff, 1, true,
                                                    WidgetTextAlign::Center);
                                },
                                [this](WidgetAction a, const auto& bounds) { Action(a, bounds); },
                                [this] {
                                    if (localMonitor && sampled.exchange(false)) {
                                        auto sample = localMonitor->Latest();
                                        auto metrics = Metrics::From(sample ? *sample : performance::Snapshot{});
                                        if (package.Allowed() & (1u << 10))
                                            metrics.storage = StorageReading();
                                        if ((package.Allowed() & 32) && owner.readWeather)
                                            owner.readWeather(metrics);
                                        host.Update(std::move(metrics));
                                    }
                                    if (host.TakeUpdate()) {
                                        const auto fields = host.Subscriptions();
                                        if (owner.sharedSamples && owner.visibilityChanged && fields != notifiedFields)
                                            owner.visibilityChanged();
                                        notifiedFields = fields;
                                        if (host.Failed() && reportFailure)
                                            reportFailure();
                                        if (window.ContentVisible())
                                            window.Paint();
                                    }
                                },
                                [] {}};
        ports.glass = package.glass;
        ports.hoverPane = package.glass;
        ports.contentVisibilityChanged = [this](bool visible) {
            if (localMonitor)
                localMonitor->SetActive(visible);
            host.Visible(visible);
            if (owner.visibilityChanged)
                owner.visibilityChanged();
        };
        ports.showCloseButton = false;
        if (package.webAssets.empty())
            ports.gpuFrame = [this](float w, float h) {
                const auto prefs = window.PreferredBounds();
                const bool ready = window.MaterialState() == WidgetMaterialState::Ready || prefs.solid || prefs.acrylic;
                return host.GpuFrame(w, h,
                                     prefs.transparent ? WidgetBackground::Transparent
                                     : ready           ? WidgetBackground::Ready
                                                       : WidgetBackground::Fallback);
            };
        ports.renderPath = [this](const char* path) { host.RenderPath(path); };
        ports.event = [this, showClose = ports.showCloseButton](HWND hwnd, UINT message, WPARAM keys, LPARAM position) {
            if (package.roam &&
                patrol.Event(host, hwnd, message, keys, position, prefs.locked, window.ContentVisible()))
                return std::optional<LRESULT>{0};
            return host.Input(hwnd, message, keys, position,
                              {showClose, prefs.locked ? nullptr : NativeWidgetWindow::BeginMove});
        };
        return ports;
    }
};

DesktopWidgets::DesktopWidgets(HINSTANCE app, std::string profile, std::function<void()> settings,
                               std::function<void()> wake)
    : registry_(profile, false), instance_(app), profile_(std::move(profile)), settings_(std::move(settings)),
      wake_(std::move(wake)) {}
DesktopWidgets::~DesktopWidgets() {
    Shutdown();
}
void DesktopWidgets::WatchProfile() {
    if (watcher_.joinable() || profile_.empty() || !visibilityChanged)
        return;
    const auto dir = std::filesystem::u8path(profile_) / "Plugins";
    if (GetFileAttributesW(dir.c_str()) & FILE_ATTRIBUTE_REPARSE_POINT)
        return;
    const auto change =
        FindFirstChangeNotificationW(dir.c_str(), FALSE, FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE);
    if (change == INVALID_HANDLE_VALUE)
        return;
    stopWatch_ = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    if (!stopWatch_) {
        FindCloseChangeNotification(change);
        return;
    }
    watcher_ = std::thread([this, change] {
        const HANDLE events[] = {stopWatch_, change};
        while (WaitForMultipleObjects(2, events, FALSE, INFINITE) == WAIT_OBJECT_0 + 1) {
            if (!FindNextChangeNotification(change))
                break;
            if (!profileChanged_.exchange(true))
                visibilityChanged();
        }
        FindCloseChangeNotification(change);
    });
}
void DesktopWidgets::RefreshProfile() {
    if (!profileChanged_.exchange(false))
        return;
    for (const auto& item : instances_)
        item->RefreshResources();
}
std::unique_ptr<DesktopWidgets::Instance> DesktopWidgets::Make(const Package& p, const InstanceRecord& record) {
    auto item = std::make_unique<Instance>(*this, instance_, p, registry_.Base(record), record, settings_);
    item->reportFailure = [this, id = p.id] { Failed(id); };
    return item;
}
bool DesktopWidgets::SetEnabled(const std::string& id, bool enabled) {
    auto rows = registry_.Items();
    for (auto& row : rows)
        if (row.id == id) {
            row.enabled = enabled;
            return registry_.Commit(rows);
        }
    return false;
}
std::string DesktopWidgets::Configure(const Package& package, const std::string& request) {
    const auto q = Json::parse(request);
    const auto action = q.at("action").get<std::string>();
    if (!registry_.Ready() && !registry_.Load(WidgetCatalog(profile_)))
        throw std::runtime_error("instance registry unavailable");
    Json reply = OptionsReply(package, action == "get");
    auto rows = registry_.Items();
    auto live = [&](const auto& r) {
        return std::find_if(instances_.begin(), instances_.end(), [&](const auto& i) { return i->uuid == r.id; });
    };
    if (action == "add" && q.at("packageVersion") == package.version) {
        reply["ok"] = Create(package);
        if (reply["ok"] == true)
            reply["selected"] = registry_.Items().back().number;
        else if (!PluginInstanceRegistry::FreeNumber(rows, package) || Count() >= MaxActive)
            reply["error"] = "slot-full";
    } else if (action != "get")
        for (auto it = rows.begin(); it != rows.end(); ++it) {
            if (!PluginInstanceRegistry::Matches(*it, package, q))
                continue;
            auto running = live(*it);
            if (action == "rename") {
                it->name = q.at("name").get<std::string>();
                reply["ok"] = PluginInstanceRegistry::ValidName(it->name) && registry_.Commit(rows);
            } else if (action == "copy") {
                reply["ok"] = Create(package, &*it);
                if (reply["ok"] == true)
                    reply["selected"] = registry_.Items().back().number;
                else if (!PluginInstanceRegistry::FreeNumber(rows, package) || Count() >= MaxActive)
                    reply["error"] = "slot-full";
            } else if (action == "remove" && q.value("confirmed", false)) {
                auto removed = *it;
                rows.erase(it);
                if (registry_.Commit(rows)) {
                    if (running != instances_.end())
                        instances_.erase(running);
                    registry_.ClearData(removed);
                    reply["ok"] = true;
                }
            } else if (action == "disable" && it->enabled) {
                if (SetEnabled(it->id, false)) {
                    if (running != instances_.end())
                        instances_.erase(running);
                    reply["ok"] = true;
                }
            } else if ((action == "enable" && !it->enabled) || (action == "retry" && it->enabled)) {
                if (running != instances_.end())
                    instances_.erase(running);
                if (Count() < MaxActive) {
                    auto item = Make(package, *it);
                    if (item->Start(true) && SetEnabled(it->id, true)) {
                        instances_.push_back(std::move(item));
                        reply["ok"] = true;
                    }
                }
            } else if (!it->enabled && (action == "layout" || action == "set" || action == "reset")) {
                if (action == "layout")
                    reply["ok"] = Make(package, *it)->SetLayout(q);
                else {
                    PluginSettings saved;
                    saved.LoadPaused(package, registry_.Base(*it));
                    reply["ok"] = saved.Change(q);
                }
            } else if (running != instances_.end() && it->enabled) {
                auto& item = **running;
                if (action == "layout")
                    reply["ok"] = item.SetLayout(q);
                else {
                    reply["ok"] = item.parameters.Change(q);
                    item.host.Settings(item.parameters.Values());
                }
            }
            if (visibilityChanged)
                visibilityChanged();
            break;
        }
    for (const auto& r : registry_.Items()) {
        if (r.plugin != package.id || !r.slot.empty())
            continue;
        const auto i = live(r);
        const bool active = i != instances_.end() && (*i)->window.Handle();
        const bool paused = !r.enabled && !q.value("inventory", false);
        PluginSettings saved;
        if (paused)
            saved.LoadPaused(package, registry_.Base(r));
        auto row = DescribeInstance(r,
                                    active   ? &(*i)->parameters
                                    : paused ? &saved
                                             : nullptr,
                                    active && (*i)->host.Failed());
        if (paused)
            row["layout"] = Make(package, r)->Layout();
        row["visible"] = active && (*i)->window.ContentVisible();
        row["subscriptions"] = active && (*i)->window.ContentVisible() ? (*i)->host.Subscriptions() : 0u;
        if (active) {
            if (!q.value("inventory", false))
                row["layout"] = (*i)->Layout();
            const auto& window = (*i)->window;
            const auto& gpu = window.RenderStats();
            const auto js = (*i)->host.Stats();
            const auto& path = window.RenderPath();
            const auto hit = window.HitMode();
            row["render"] = DescribeRender(path, js);
            row["render"].update({{"hitMode", hit == WidgetHitMode::FixedShape     ? "fixed"
                                              : hit == WidgetHitMode::StaticAlpha  ? "static-alpha"
                                              : hit == WidgetHitMode::DynamicAlpha ? "dynamic-alpha"
                                                                                   : "panel"},
                                  {"adapter", std::to_string(gpu.adapter)},
                                  {"targetHz", gpu.targetHz},
                                  {"cacheHits", gpu.cacheHits},
                                  {"cacheBytes", gpu.cacheBytes},
                                  {"reservedBytes", gpu.reservedBytes},
                                  {"readbackBytes", gpu.readbackBytes},
                                  {"drawSubmitMs", gpu.drawMs},
                                  {"gpuMs", gpu.gpuMs ? Json(*gpu.gpuMs) : Json(nullptr)},
                                  {"submissions", gpu.presents},
                                  {"error", gpu.error}});
        }
        reply["instances"].push_back(std::move(row));
    }
    return reply.dump();
}
unsigned DesktopWidgets::DataFields() const {
    unsigned result = 0;
    for (const auto& i : instances_)
        if (i->host.Active() && i->window.Handle() && i->window.ContentVisible())
            result |= i->host.Subscriptions();
    return result;
}
void DesktopWidgets::Update(const Metrics& metrics) {
    for (const auto& i : instances_)
        if (i->host.Subscriptions() && i->window.Handle() && i->window.ContentVisible())
            i->host.Update(metrics);
}
bool DesktopWidgets::WeatherRequested() const {
    return std::any_of(instances_.begin(), instances_.end(), [](const auto& i) {
        return (i->host.Subscriptions() & 32) && i->window.Handle() && i->window.ContentVisible();
    });
}
size_t DesktopWidgets::Count() const {
    return static_cast<size_t>(std::count_if(instances_.begin(), instances_.end(),
                                             [](const auto& i) { return i->window.Handle() != nullptr; }));
}
bool DesktopWidgets::Add(const Package& p) {
    try {
        return Create(p);
    } catch (...) {
        return false;
    }
}
bool DesktopWidgets::Create(const Package& p, const InstanceRecord* copy) {
    if (p.extension || profile_.empty() || Count() >= MaxActive)
        return false;
    if (!registry_.Ready() && !registry_.Load(WidgetCatalog(profile_)))
        return false;
    auto rows = registry_.Items();
    const auto slot = PluginInstanceRegistry::FreeNumber(rows, p);
    if (!slot)
        return false;
    const auto record = PluginInstanceRegistry::New(p, slot);
    if (copy && !registry_.CopySettings(p, *copy, record))
        return false;
    auto item = Make(p, record);
    rows.push_back(record);
    if (!item->Start(true) || !registry_.Commit(rows)) {
        item.reset();
        registry_.ClearData(record);
        return false;
    }
    instances_.push_back(std::move(item));
    WatchProfile();
    return true;
}
void DesktopWidgets::Failed(const std::string& id) {
    const auto trial = trials_.find(id);
    if (trial == trials_.end() || trial->second.failed)
        return;
    if (GetTickCount64() > trial->second.until) {
        trials_.erase(trial);
        return;
    }
    trial->second.failed = true;
    if (wake_)
        wake_();
}
std::vector<DesktopWidgets::Recovery> DesktopWidgets::DrainFailures(WidgetCatalog& catalog) {
    RefreshProfile();
    std::vector<Recovery> results;
    for (auto it = trials_.begin(); it != trials_.end();) {
        if (!it->second.failed) {
            if (GetTickCount64() > it->second.until)
                it = trials_.erase(it);
            else
                ++it;
            continue;
        }
        auto id = it->first;
        auto previous = std::move(it->second.previous);
        it = trials_.erase(it);
        const auto* bad = catalog.At(catalog.Index(id));
        const bool restored = bad && PluginInstaller(profile_).Recover(*bad, previous);
        PluginRuntimeLog::Current().Record(restored || !bad ? previous : *bad, 0,
                                           restored ? "recovered" : "recovery-failed", restored ? "warn" : "error");
        if (restored) {
            catalog = WidgetCatalog(profile_);
            Reload(catalog, id);
        }
        results.push_back({id, restored});
    }
    return results;
}
void DesktopWidgets::Reload(const WidgetCatalog& catalog, const std::string& id, bool upgrade) {
    trials_.erase(id);
    if (upgrade)
        for (const auto& i : instances_) {
            if (i->package.id == id && i->window.Handle() && i->host.Active()) {
                trials_.emplace(id, Trial{i->package, GetTickCount64() + 30000});
                break;
            }
        }
    instances_.erase(
        std::remove_if(instances_.begin(), instances_.end(), [&](const auto& i) { return i->package.id == id; }),
        instances_.end());
    const auto* p = catalog.At(catalog.Index(id));
    if (!p && registry_.Ready()) {
        auto rows = registry_.Items();
        for (auto& r : rows)
            if (r.plugin == id) {
                r.enabled = false;
                WidgetStateStore::Clear(registry_.Base(r) + ".state");
            }
        registry_.Commit(rows);
    }
    if (!p || p->extension || profile_.empty())
        return;
    if (!registry_.Load(catalog))
        return;
    for (const auto& r : registry_.Items()) {
        if (r.plugin != id || !r.enabled || !r.slot.empty() || Count() >= MaxActive)
            continue;
        auto next = Make(*p, r);
        next->prefs.enabled = true;
        if (next->Start(false))
            instances_.push_back(std::move(next));
        else
            Failed(id);
    }
}
bool DesktopWidgets::ApplyAccess(const Package& package) {
    if (package.extension)
        return false;
    trials_.erase(package.id);
    for (const auto& r : registry_.Items())
        if (r.plugin == package.id && !r.enabled)
            WidgetStateStore::Clear(registry_.Base(r) + ".state");
    bool ok = true;
    // Tear down every old context before starting any new one. Even a hidden
    // instance may still have a previous sample captured in a JS closure.
    for (auto& i : instances_)
        if (i->package.id == package.id && i->window.Handle()) {
            i->localMonitor.reset();
            i->sampled = false;
            i->host.Stop();
            WidgetStateStore::Clear(i->path + ".state");
            i->package.denied = package.denied;
            i->window.Paint();
        }
    for (auto& i : instances_)
        if (i->package.id == package.id && i->window.Handle()) {
            if (i->package.bytes != package.bytes || !i->StartScript())
                ok = false;
        }
    return ok;
}
void DesktopWidgets::Restore(const WidgetCatalog& catalog) {
    WatchProfile();
    for (size_t index = 1; const auto* p = catalog.At(index); ++index)
        if (!p->extension)
            Reload(catalog, p->id);
}
void DesktopWidgets::Shutdown() {
    if (stopWatch_) {
        SetEvent(stopWatch_);
        watcher_.join();
        CloseHandle(stopWatch_);
        stopWatch_ = nullptr;
    }
    profileChanged_ = false;
    trials_.clear();
    instances_.clear();
    registry_ = PluginInstanceRegistry(profile_, false);
}
} // namespace kongdesktop::shell::plugins
