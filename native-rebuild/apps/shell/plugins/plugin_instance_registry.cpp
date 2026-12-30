#include "plugin_settings.h"
#include "plugin_instance_registry.h"
#include "core/widget/widget_preferences_store.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/text_util.h"
#include "platform/windows/user_data_files.h"
#include <algorithm>
#include <objbase.h>
#include <regex>
#include <set>

namespace kongdesktop::shell::plugins {
using namespace platform::windows;
namespace fs = std::filesystem;
namespace {
using Json = nlohmann::json;
constexpr size_t MaxIndex = 65536;

bool Safe(fs::path path) {
    if (path.empty())
        return false;
    for (;;) {
        const auto attr = GetFileAttributesW(path.c_str());
        if (attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_REPARSE_POINT))
            return false;
        if (attr == INVALID_FILE_ATTRIBUTES && GetLastError() != ERROR_FILE_NOT_FOUND &&
            GetLastError() != ERROR_PATH_NOT_FOUND)
            return false;
        auto parent = path.parent_path();
        if (parent.empty() || parent == path)
            return true;
        path = std::move(parent);
    }
}
bool Valid(const PluginInstanceRegistry::Records& items, bool embedded) {
    static const std::regex package(R"([a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+)");
    std::set<std::string> ids;
    std::set<std::pair<std::string, unsigned>> numbers;
    if (items.size() > 128)
        return false;
    for (const auto& r : items) {
        if (!user_data::OwnedFile(text::Wide(r.id + ".json"), L"Plugins\\instances") || !ids.insert(r.id).second ||
            r.plugin.size() > 64 || !std::regex_match(r.plugin, package) ||
            !PluginInstanceRegistry::ValidName(r.name) || r.slot.empty() == embedded || !r.number ||
            r.number > PluginInstanceRegistry::Capacity(r.slot) || !numbers.emplace(r.plugin, r.number).second)
            return false;
    }
    return true;
}
} // namespace

unsigned PluginInstanceRegistry::Capacity(const std::string& slot) {
    if (slot.empty())
        return 4;
    if (slot == "dock.item@1")
        return 8;
    if (slot == "island.expanded@1")
        return 5;
    if (slot == "island.compact@1")
        return 2;
    if (slot == "island.circle@1")
        return 7;
    if (slot == "dock.theme@1" || slot == "island.theme@1" || slot == "island.notification@1")
        return 1;
    return 0;
}
unsigned PluginInstanceRegistry::FreeNumber(const Records& items, const Package& p) {
    for (unsigned n = 1; n <= Capacity(p.slot); ++n)
        if (std::none_of(items.begin(), items.end(), [&](const auto& r) { return r.plugin == p.id && r.number == n; }))
            return n;
    return 0;
}
bool PluginInstanceRegistry::ValidName(const std::string& name) {
    return text::Wide(name).size() <= 48 &&
           std::none_of(name.begin(), name.end(), [](unsigned char c) { return c < 32; });
}
bool PluginInstanceRegistry::Matches(const InstanceRecord& r, const Package& p, const Json& q) {
    return r.plugin == p.id && r.slot == p.slot && q.value("instanceId", "") == r.id && q.at("instance") == r.number &&
           q.at("packageVersion") == p.version;
}
InstanceRecord PluginInstanceRegistry::New(const Package& p, unsigned number) {
    GUID guid{};
    wchar_t name[39]{};
    if (FAILED(CoCreateGuid(&guid)) || StringFromGUID2(guid, name, 39) != 39)
        throw std::runtime_error("instance id");
    CharLowerBuffW(name, 38);
    return {text::Utf8(std::wstring(name + 1, 36)), p.id, p.slot, "", number, true};
}
PluginInstanceRegistry::PluginInstanceRegistry(const std::string& profile, bool embedded) : embedded_(embedded) {
    if (profile.empty())
        return;
    auto root = fs::u8path(profile) / "Plugins";
    root_ = root.u8string();
    index_ = (root / (embedded ? "embedded-v2.json" : "desktop-v2.json")).u8string();
}
std::string PluginInstanceRegistry::Base(const InstanceRecord& r) const {
    return DataPath(r, "");
}
std::string PluginInstanceRegistry::IndexPath() const {
    if (index_.empty() || !Safe(fs::u8path(index_)))
        throw std::runtime_error("invalid plugin index path");
    return index_;
}
std::string PluginInstanceRegistry::DataPath(const InstanceRecord& r, const std::string& suffix) const {
    if (suffix != "" && suffix != ".bak" && suffix != ".settings")
        throw std::runtime_error("invalid instance suffix");
    const auto path = fs::u8path(root_) / "instances" / fs::u8path(r.id + ".json");
    if (root_.empty() || !user_data::OwnedFile(text::Wide(r.id + ".json"), L"Plugins\\instances") ||
        !Safe(fs::path(path).concat(suffix)))
        throw std::runtime_error("invalid instance path");
    return path.u8string() + suffix;
}
bool PluginInstanceRegistry::CopySettings(const Package& package, const InstanceRecord& source,
                                          const InstanceRecord& added) const {
    if (package.schema.empty())
        return true;
    // 从持久化版本复制，不携带预览值、窗口位置或脚本运行状态。索引仍由容器提交。
    PluginSettings original, duplicate;
    original.Load(package, Base(source));
    duplicate.Load(package, Base(added));
    return duplicate.CopySaved(original);
}
void PluginInstanceRegistry::ClearData(const InstanceRecord& r) const {
    LocalSettingsFileStore files;
    const auto base = Base(r);
    for (const auto* suffix : {"", ".bak", ".state", ".settings", ".tmp", ".settings.tmp", ".state.tmp"}) {
        const auto path = base + suffix;
        if (Safe(fs::u8path(path)))
            files.Remove(path);
    }
}
PluginInstanceRegistry::Records PluginInstanceRegistry::DecodeIndex(const Json& doc, bool embedded) {
    Records rows;
    if (doc.at("version") != 2 || !doc.at("instances").is_array() || doc.at("instances").size() > 128)
        throw std::runtime_error("插件实例列表无效");
    for (const auto& v : doc.at("instances")) {
        if (!v.at("number").is_number_integer() || v.at("number") < 1 || v.at("number") > 8)
            throw std::runtime_error("插件实例编号无效");
        rows.push_back(
            {v.at("instanceId"), v.at("pluginId"), v.at("slot"), v.at("name"), v.at("number"), v.at("enabled")});
    }
    if (!Valid(rows, embedded))
        throw std::runtime_error("插件实例配置无效");
    return rows;
}
PluginInstanceRegistry::Json PluginInstanceRegistry::EncodeIndex(const Records& records, bool embedded) {
    if (!Valid(records, embedded))
        throw std::runtime_error("插件实例配置无效");
    Json rows = Json::array();
    for (const auto& r : records)
        rows.push_back({{"instanceId", r.id},
                        {"pluginId", r.plugin},
                        {"slot", r.slot},
                        {"name", r.name},
                        {"number", r.number},
                        {"enabled", r.enabled}});
    return Json{{"version", 2}, {"instances", std::move(rows)}};
}
bool PluginInstanceRegistry::Commit(const Records& records) {
    if (index_.empty() || !Safe(fs::u8path(index_)) || !Safe(fs::u8path(index_ + ".tmp")))
        return false;
    std::string bytes;
    try {
        bytes = EncodeIndex(records, embedded_).dump();
    } catch (...) {
        return false;
    }
    LocalSettingsFileStore files;
    if (bytes.size() > MaxIndex || !files.Write(index_ + ".tmp", bytes) || !files.Rename(index_ + ".tmp", index_))
        return false;
    items_ = records;
    return true;
}
bool PluginInstanceRegistry::Load(const WidgetCatalog& catalog) {
    if (ready_)
        return true;
    if (root_.empty())
        return false;
    try {
        const auto data = fs::u8path(root_) / "instances";
        if (!Safe(data) || !Safe(fs::u8path(index_)))
            return false;
        fs::create_directories(data);
        LocalSettingsFileStore files;
        Records rows;
        if (files.Exists(index_)) {
            std::string bytes;
            if (!files.ReadBounded(index_, MaxIndex, bytes))
                return false;
            rows = DecodeIndex(Json::parse(bytes), embedded_);
            for (const auto& r : rows)
                Base(r);
            items_ = std::move(rows);
        } else if (!Migrate(catalog, rows) || (!rows.empty() && !Commit(rows))) {
            for (const auto& r : rows)
                ClearData(r);
            return false;
        }
        ready_ = true;
        return true;
    } catch (...) {
        return false;
    }
}
bool PluginInstanceRegistry::Migrate(const WidgetCatalog& catalog, Records& rows) {
    LocalSettingsFileStore files;
    auto root = fs::u8path(root_);
    auto copy = [&](const std::string& from, const std::string& to, size_t limit) {
        if (!Safe(fs::u8path(from)) || !Safe(fs::u8path(to)))
            return false;
        if (!files.Exists(from))
            return true;
        std::string bytes;
        return files.ReadBounded(from, limit, bytes) && files.Write(to, bytes);
    };
    auto importRecord = [&](const Package& p, unsigned n, const std::string& legacy, bool enabled) {
        auto r = New(p, n);
        r.enabled = enabled;
        rows.push_back(r);
        const auto base = Base(r);
        return (embedded_ || (copy(legacy, base, 8192) && copy(legacy + ".bak", base + ".bak", 8192))) &&
               copy(legacy + ".settings", base + ".settings", 131072) &&
               copy(legacy + ".state", base + ".state", 24576);
    };
    if (embedded_) {
        const auto path = (root / "embedded-v1.json").u8string();
        if (!Safe(fs::u8path(path)))
            return false;
        std::set<std::string> seen;
        if (files.Exists(path)) {
            std::string raw;
            if (!files.ReadBounded(path, 4096, raw))
                return false;
            const auto doc = Json::parse(raw);
            if (doc.at("version") != 1 || !doc.at("ids").is_array() || doc.at("ids").size() > 16)
                return false;
            for (const auto& id : doc.at("ids").get<std::vector<std::string>>()) {
                const auto* p = catalog.At(catalog.Index(id));
                if (p && p->Embedded() && seen.insert(id).second &&
                    !importRecord(*p, 1, (root / fs::u8path(id + ".embedded")).u8string(), true))
                    return false;
            }
        }
        for (size_t k = 1; const auto* p = catalog.At(k); ++k) {
            if (!p->Embedded() || seen.count(p->id))
                continue;
            const auto old = (root / fs::u8path(p->id + ".embedded")).u8string();
            if ((files.Exists(old + ".settings") || files.Exists(old + ".state")) && !importRecord(*p, 1, old, false))
                return false;
        }
    } else
        for (size_t k = 1; const auto* p = catalog.At(k); ++k) {
            if (p->extension)
                continue;
            for (unsigned n = 1; n <= 4; ++n) {
                const auto old = (root / fs::u8path(p->id + "." + std::to_string(n) + ".json")).u8string();
                if (!files.Exists(old) && !files.Exists(old + ".bak"))
                    continue;
                if (!Safe(fs::u8path(old)) || !Safe(fs::u8path(old + ".bak")))
                    return false;
                const auto prefs =
                    widget::PreferencesStore(files, {p->width, p->height, 80, 80, 2048, 2048}).Load(old).value;
                if (!importRecord(*p, n, old, prefs.enabled))
                    return false;
            }
        }
    return true;
}
} // namespace kongdesktop::shell::plugins
