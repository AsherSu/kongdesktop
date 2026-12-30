#include "instance_description.h"
#include "embedded_widget_host.h"
#include "plugin_runtime_log.h"
#include "plugin_installer.h"
#include "widget_state.h"
#include "platform/windows/local_settings_file_store.h"
#include <filesystem>
#include <algorithm>
#include <set>
namespace kongdesktop::shell::plugins {
using namespace platform::windows;
using Json = nlohmann::json;
using Registry = PluginInstanceRegistry;
struct EmbeddedWidgets::Instance {
    enum class RuntimeState {
        Stopped,
        Starting,
        Running,
        Failed
    };
    Package package;
    InstanceRecord record;
    WidgetHost host;
    PluginSettings settings;
    WidgetCanvas canvas;
    float width = 96, height = 96;
    bool visible = false, failed = false;
    RuntimeState runtime = RuntimeState::Stopped;
    bool summaryReady = false;
    bool detailReady = false;
    bool detailCached = false;
    std::set<std::uintptr_t> detailOwners;
    std::optional<Package> previous;
    ULONGLONG trialUntil = 0;
    std::shared_ptr<const WidgetBitmap> bitmap;
    bool Dock() const {
        return package.slot.rfind("dock.", 0) == 0;
    }
    ContainerTheme theme;
    std::shared_ptr<const WidgetGpuFrame> scene;
    std::string lastPath;
    void Paint() {
        // A circle's collapsed presentation is drawn by the island window from
        // its summary. Keep refreshing the current frame so the summary and
        // the detail-ready state cannot depend on the first expanded frame
        // arriving before the initial collapsed frame.
        const bool circle = package.slot == "island.circle@1";
        const bool detailFrame = !circle || host.CircleReady(true);
        summaryReady = !circle || host.Circle().has_value();
        // The collapsed island is painted from CircleSummary by IslandWindow.
        // Preserve the last expanded plugin frame while the worker switches
        // back to its collapsed summary. This makes a repeated open immediate
        // and keeps the previous detail visible during a later frame update.
        if (circle && !detailFrame && !failed) {
            // Establish the plugin viewport before waiting for a circle frame.
            // The worker will not render its first frame until width and height
            // are known. GpuFrame records those dimensions even when there is
            // no frame to return yet.
            host.GpuFrame(width, height, WidgetBackground::Ready);
            detailReady = false;
            detailCached = static_cast<bool>(scene || bitmap);
            return;
        }
        bitmap.reset();
        scene.reset();
        detailReady = false;
        if (!failed) {
            auto snapshot = host.GpuFrame(width, height, WidgetBackground::Ready);
            if (snapshot.paint)
                scene = std::make_shared<WidgetGpuFrame>(std::move(snapshot));
        }
        if (!scene)
            Raster();
        detailReady = !failed && detailFrame && (scene || bitmap);
        detailCached = detailCached || detailReady;
    }
    void Raster() {
        if (bitmap)
            return;
        if (!canvas.Begin(width, height, 192))
            return;
        const bool ok = !failed && host.Draw(canvas, width, height, nullptr, WidgetBackground::Ready);
        auto next = std::make_shared<WidgetBitmap>();
        if (!ok)
            canvas.Text(failed ? L"!" : L"…", {0, 0, width, height}, 20, 0xffffff, 1, true, WidgetTextAlign::Center);
        if (canvas.Finish(*next))
            bitmap = std::move(next);
    }
};
EmbeddedWidgets::EmbeddedWidgets(std::string profile, std::function<void()> wake)
    : profile_(std::move(profile)), wake_(std::move(wake)), registry_(profile_, true) {}
EmbeddedWidgets::~EmbeddedWidgets() {
    Shutdown();
}
void EmbeddedWidgets::Shutdown() {
    instances_.clear();
    registry_ = Registry(profile_, true);
}
void EmbeddedWidgets::Restore(const WidgetCatalog& catalog) {
    try {
        if (registry_.Load(catalog))
            Reconcile(catalog);
    } catch (...) {
        Shutdown();
    }
}
std::optional<std::string> EmbeddedWidgets::Recover(WidgetCatalog& catalog) {
    for (const auto& i : instances_) {
        if (!i->previous)
            continue;
        if (i->trialUntil && GetTickCount64() > i->trialUntil) {
            i->previous.reset();
            continue;
        }
        if (!i->failed)
            continue;
        const auto id = i->package.id;
        auto previous = std::move(*i->previous);
        i->previous.reset();
        if (!PluginInstaller(profile_).Recover(i->package, previous)) {
            PluginRuntimeLog::Current().Record(i->package, i->record.number, "recovery-failed", "error");
            continue;
        }
        PluginRuntimeLog::Current().Record(previous, i->record.number, "recovered", "warn");
        catalog = WidgetCatalog(profile_);
        Reload(catalog, id);
        return id;
    }
    return {};
}
void EmbeddedWidgets::Reload(const WidgetCatalog& catalog, const std::string& id, bool upgrade) {
    try {
        if (!registry_.Load(catalog))
            return;
        std::optional<Package> previous;
        const auto* next = catalog.At(catalog.Index(id));
        for (auto& i : instances_)
            if (i->package.id == id) {
                if (upgrade && i->package.theme.empty())
                    previous = i->package;
                if (!next || next->Allowed() != i->package.Allowed()) {
                    i->host.Stop();
                    WidgetStateStore::Clear(registry_.Base(i->record) + ".state");
                }
            }
        auto rows = registry_.Items();
        for (auto& r : rows)
            if (r.plugin == id) {
                if (!r.enabled || !next)
                    WidgetStateStore::Clear(registry_.Base(r) + ".state");
                if (!next)
                    r.enabled = false;
            }
        if (!next)
            registry_.Commit(rows);
        Reconcile(catalog);
        if (previous)
            for (auto& i : instances_)
                if (i->package.id == id)
                    i->previous = *previous;
    } catch (...) {
        Shutdown();
        changed_ = true;
    }
}
void EmbeddedWidgets::Reconcile(const WidgetCatalog& catalog) {
    std::vector<std::shared_ptr<Instance>> next;
    for (const auto& r : registry_.Items()) {
        if (!r.enabled)
            continue;
        const auto* p = catalog.At(catalog.Index(r.plugin));
        if (!p || !p->Embedded() || p->slot != r.slot)
            continue;
        const size_t used =
            std::count_if(next.begin(), next.end(), [&](const auto& i) { return i->package.slot == p->slot; });
        if (used >= Registry::Capacity(p->slot))
            continue;
        auto found = std::find_if(instances_.begin(), instances_.end(), [&](auto& i) { return i->record.id == r.id; });
        if (found != instances_.end() && (*found)->package.bytes == p->bytes && (*found)->package.denied == p->denied) {
            (*found)->record = r;
            next.push_back(*found);
            continue;
        }
        auto i = std::make_shared<Instance>();
        i->record = r;
        i->package = *p;
        if (!p->theme.empty()) {
            const auto v = Json::parse(p->theme);
            auto color = [](const Json& c) {
                return static_cast<unsigned>(std::stoul(c.get<std::string>().substr(1), nullptr, 16));
            };
            i->theme = {color(v.at("background")),
                        color(v.at("accent")),
                        v.at("opacity").get<int>() / 100.f,
                        v.value("radius", 34.f),
                        v.value("speed", "") == "slow"   ? -1
                        : v.value("speed", "") == "fast" ? 1
                                                         : 0,
                        v.value("shape", "") == "capsule"   ? 1
                        : v.value("shape", "") == "rounded" ? 2
                        : v.value("shape", "") == "square"  ? 3
                                                            : 0,
                        v.value("bounce", "") == "subtle"   ? -1
                        : v.value("bounce", "") == "bouncy" ? 1
                                                            : 0,
                        v.value("motion", "") == "smooth"   ? 1
                        : v.value("motion", "") == "snappy" ? 2
                                                            : 0};
        }
        if (p->slot == "island.expanded@1") {
            i->width = 216;
            i->height = 144;
        }
        if (p->slot == "island.compact@1") {
            i->width = 98;
            i->height = 32;
        }
        if (p->slot == "island.notification@1") {
            i->width = 256;
            i->height = 80;
        }
        if (p->slot == "island.circle@1") {
            i->width = static_cast<float>(p->width);
            i->height = static_cast<float>(p->height);
        }
        i->settings.Load(*p, registry_.Base(r));
        if (p->slot == "island.expanded@1" || p->slot == "island.circle@1") {
            // Start the worker during reconciliation. The first island
            // expansion should reveal an already mounted frame instead of
            // paying process startup and TSX mount latency on the animation.
            std::string path;
            try {
                path = registry_.Base(i->record) + ".state";
            } catch (...) {
                path.clear();
            }
            i->runtime = Instance::RuntimeState::Starting;
            if (path.empty() || !i->host.Start(nullptr, i->package, path, wake_, i->record.number)) {
                i->failed = true;
                i->runtime = Instance::RuntimeState::Failed;
            } else {
                if (i->settings.Enabled())
                    i->host.Settings(i->settings.Values());
                if (p->slot == "island.circle@1")
                    i->host.CircleExpanded(true);
                i->host.Visible(false);
                i->Paint();
                i->host.Warm();
            }
        }
        next.push_back(i);
    }
    instances_ = std::move(next);
    changed_ = true;
    wake_();
}
bool EmbeddedWidgets::WeatherRequested() const {
    for (const auto& i : instances_)
        if (i->visible && i->host.Active() && (i->host.Subscriptions() & 32))
            return true;
    return false;
}
bool EmbeddedWidgets::Drain(bool, bool, bool, unsigned) {
    bool paint = std::exchange(changed_, false);
    for (auto& i : instances_) {
        if (i->package.slot == "dock.theme@1" || i->package.slot == "island.theme@1")
            continue;
        if (i->host.Active()) {
            i->host.Stop();
            paint = true;
        }
        if (i->visible) {
            i->visible = false;
            paint = true;
        }
    }
    return paint;
}
unsigned EmbeddedWidgets::DataFields() const {
    unsigned fields = 0;
    for (const auto& i : instances_)
        if (i->visible && i->host.Active())
            fields |= i->host.Subscriptions();
    return fields;
}
void EmbeddedWidgets::Update(const Metrics& sample) {
    for (auto& i : instances_)
        if (i->visible && i->host.Subscriptions()) {
            auto reading = sample;
            i->host.Update(std::move(reading));
        }
}
void EmbeddedWidgets::UpdateApps(const std::vector<dock::RunningApp>& apps, std::uint64_t foreground) {
    const auto key = [](std::string value) {
        std::replace(value.begin(), value.end(), '/', '\\');
        std::transform(value.begin(), value.end(), value.begin(),
                       [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        return value;
    };
    for (auto& i : instances_) {
        if (!i->package.app || !i->visible || !i->host.Active() || !(i->host.Subscriptions() & (1u << 9)))
            continue;
        Json settings = Json::object();
        try {
            settings = Json::parse(i->settings.Values());
        } catch (...) {}
        const auto executable = settings.value("appExecutable", std::string{});
        Metrics sample;
        if (!executable.empty())
            if (const auto found = std::find_if(
                    apps.begin(), apps.end(), [&](const auto& app) { return key(app.executable) == key(executable); });
                found != apps.end()) {
                sample.app = found->executable;
                sample.appName = found->name;
                sample.appWindowCount = static_cast<double>(found->windows.size());
                sample.appForeground =
                    std::find(found->windows.begin(), found->windows.end(), foreground) != found->windows.end();
            }
        i->host.Update(std::move(sample));
    }
}
PluginViews EmbeddedWidgets::Views(bool dock, bool scenes) const {
    PluginViews result;
    for (auto& i : instances_)
        if (dock == i->Dock()) {
            const auto& p = i->package;
            std::weak_ptr<Instance> ref = i;
            if (!scenes && i->scene)
                i->Raster();
            result.push_back({i->record.id, i->record.name.empty() ? p.name : i->record.name, p.slot, i->bitmap,
                              [ref](float x, float y) {
                                  if (auto item = ref.lock()) {
                                      if (item->package.slot != "island.circle@1" || item->host.CircleReady(true))
                                          item->host.Press(x * item->width, y * item->height);
                                  }
                              },
                              [ref](bool inside) {
                                  if (auto item = ref.lock())
                                      item->host.Hover(inside);
                              },
                              i->theme});
            auto& entry = result.back();
            entry.width = i->width;
            entry.height = i->height;
            if (p.slot == "island.circle@1") {
                entry.circle = i->host.Circle().value_or(CircleSummary{"…", entry.name, "unknown"});
                entry.detail = [ref, wake = wake_](std::uintptr_t owner, bool open) {
                    if (auto item = ref.lock()) {
                        const bool nativeDetail =
                            item->host.Circle().value_or(CircleSummary{}).detailTemplate == "metrics";
                        if (open)
                            item->detailOwners.insert(owner);
                        else
                            item->detailOwners.erase(owner);
                        if (!nativeDetail)
                            item->host.CircleExpanded(!item->detailOwners.empty());
                        if (!nativeDetail && !item->visible && open)
                            item->host.Visible(true);
                        // The worker can already hold a frame for the requested
                        // presentation when the click arrives. Refresh the cached
                        // scene immediately so the island does not keep showing
                        // the preparation placeholder until another update tick.
                        if (!nativeDetail && open && item->host.CircleReady(true))
                            item->Paint();
                        if (!nativeDetail)
                            item->host.Warm();
                        wake();
                    }
                };
                entry.ready = [ref] {
                    auto item = ref.lock();
                    if (!item)
                        return false;
                    const bool nativeDetail = item->host.Circle().value_or(CircleSummary{}).detailTemplate == "metrics";
                    return nativeDetail || item->failed || item->detailReady || item->detailCached;
                };
                entry.wheel = [ref](float x, float y, float delta) {
                    auto item = ref.lock();
                    return item && item->host.CircleReady(true) &&
                           item->host.Wheel(x * item->width, y * item->height, delta);
                };
                entry.navigate = [ref](unsigned key, bool reverse) {
                    auto item = ref.lock();
                    return item && item->host.CircleReady(true) && item->host.Navigate(key, reverse);
                };
            }
            if (scenes && i->scene) {
                auto& view = result.back();
                view.scene = i->scene;
                view.width = i->width;
                view.height = i->height;
                view.raster = [ref]() -> std::shared_ptr<const WidgetBitmap> {
                    if (auto item = ref.lock()) {
                        item->Raster();
                        return item->bitmap;
                    }
                    return {};
                };
                view.report = [ref](const char* path) {
                    if (auto item = ref.lock(); item && item->lastPath != path) {
                        item->lastPath = path;
                        item->host.RenderPath(path);
                    }
                };
            }
        }
    return result;
}
std::string EmbeddedWidgets::Configure(const WidgetCatalog& catalog, const Package& p, const Json& q,
                                       unsigned expandedCapacity) {
    if (!p.Embedded() || !registry_.Load(catalog))
        throw std::runtime_error("instance registry unavailable");
    auto rows = registry_.Items();
    const auto action = q.at("action").get<std::string>();
    const auto single = Registry::Capacity(p.slot) == 1;
    const auto capacity = p.slot == "island.expanded@1" ? std::min(expandedCapacity, 5u) : Registry::Capacity(p.slot);
    auto current = std::find_if(rows.begin(), rows.end(), [&](const auto& r) {
        return r.plugin == p.id && r.slot == p.slot && Registry::Matches(r, p, q);
    });
    auto findLive = [&](const InstanceRecord& r) {
        return std::find_if(instances_.begin(), instances_.end(), [&](const auto& i) { return i->record.id == r.id; });
    };
    Json reply = OptionsReply(p, action == "get");
    reply["slot"] = p.slot;
    reply["single"] = single;
    bool commit = false;
    std::optional<InstanceRecord> added, removed;
    if (action == "add" || action == "copy" || action == "enable" || action == "toggle") {
        const bool legacyToggle = action == "toggle" && !q.contains("instanceId");
        if (legacyToggle)
            current = std::find_if(rows.begin(), rows.end(),
                                   [&](const auto& r) { return r.plugin == p.id && r.slot == p.slot; });
        const bool create = action == "add" || action == "copy" || (legacyToggle && current == rows.end());
        const auto number = Registry::FreeNumber(rows, p);
        const auto used = static_cast<unsigned>(
            std::count_if(rows.begin(), rows.end(), [&](const auto& r) { return r.enabled && r.slot == p.slot; }));
        if (legacyToggle && current != rows.end() && current->enabled) {
            current->enabled = false;
            commit = true;
        } else if ((legacyToggle || q.at("packageVersion") == p.version) &&
                   (create ? number != 0 : current != rows.end() && !current->enabled) &&
                   (action != "copy" || current != rows.end())) {
            if (!single && used >= capacity)
                reply["error"] = "slot-full";
            else {
                if (single)
                    for (auto& r : rows)
                        if (r.slot == p.slot)
                            r.enabled = false;
                if (create) {
                    added = Registry::New(p, number);
                    if (action == "copy" && !registry_.CopySettings(p, *current, *added))
                        return reply.dump();
                    rows.push_back(*added);
                } else
                    current->enabled = true;
                commit = true;
            }
        } else if (create && !number)
            reply["error"] = "slot-full";
    } else if (current != rows.end()) {
        auto found = findLive(*current);
        if (action == "remove" && q.value("confirmed", false)) {
            removed = *current;
            rows.erase(current);
            commit = true;
        } else if (action == "disable") {
            current->enabled = false;
            commit = true;
        } else if (action == "retry" && found != instances_.end()) {
            instances_.erase(found);
            Reconcile(catalog);
            reply["ok"] = true;
        } else if (action == "rename") {
            current->name = q.at("name").get<std::string>();
            commit = Registry::ValidName(current->name);
        } else if (action == "earlier" || action == "later") {
            const int dir = action == "earlier" ? -1 : 1;
            for (auto k = current - rows.begin() + dir; k >= 0 && k < static_cast<ptrdiff_t>(rows.size()); k += dir)
                if (rows[k].slot == p.slot && rows[k].enabled) {
                    std::iter_swap(current, rows.begin() + k);
                    break;
                }
            commit = true;
        } else if (found != instances_.end() &&
                   (action == "reset" || action == "set" || action == "preview" || action == "cancel")) {
            auto& i = **found;
            reply["ok"] = i.settings.Change(q);
            i.host.Settings(i.settings.Values());
        }
    }
    if (commit) {
        if (registry_.Commit(rows)) {
            Reconcile(catalog);
            if (removed)
                registry_.ClearData(*removed);
            if (added)
                reply["selected"] = added->number;
            reply["ok"] = true;
        } else if (added)
            registry_.ClearData(*added);
    }
    for (const auto& r : registry_.Items()) {
        if (r.plugin != p.id || r.slot != p.slot)
            continue;
        const auto i = findLive(r);
        const bool active = i != instances_.end();
        auto row = DescribeInstance(r, active ? &(*i)->settings : nullptr, active && (*i)->failed);
        if (active && r.slot == "island.expanded@1") {
            const auto before =
                std::count_if(instances_.begin(), i, [&](const auto& v) { return v->package.slot == r.slot; });
            row["overflow"] = static_cast<unsigned>(before) >= capacity;
        }
        row["visible"] = active && ((*i)->visible || !p.theme.empty());
        row["subscriptions"] = active && (*i)->visible ? (*i)->host.Subscriptions() : 0u;
        if (active && p.theme.empty()) {
            row["render"] = DescribeRender((*i)->lastPath, (*i)->host.Stats());
        }
        reply["instances"].push_back(std::move(row));
    }
    return reply.dump();
}
} // namespace kongdesktop::shell::plugins
