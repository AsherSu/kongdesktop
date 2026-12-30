#include "apps/shell/plugins/plugin_options.h"
#include "apps/shell/plugins/desktop_widgets.h"
#include "apps/shell/plugins/embedded_widget_host.h"
#include "apps/shell/plugins/plugin_runtime_log.h"
#include "apps/shell/performance_session.h"
#include "apps/shell/widget_instances.h"
#include <set>
#include <stdexcept>
#include <vector>
#include "platform/windows/text_util.h"

namespace kongdesktop::shell::plugins {
namespace {
using Json = nlohmann::json;
Json LogEntries(const std::string& id, uint64_t after) {
    Json rows = Json::array();
    for (const auto& e : PluginRuntimeLog::Current().Since(after, id)) {
        rows.push_back({{"id", e.id},
                        {"time", e.time},
                        {"pluginId", e.pluginId},
                        {"version", e.version},
                        {"slot", e.slot},
                        {"instance", e.instance},
                        {"event", e.event},
                        {"level", e.level},
                        {"subscriptions", e.subscriptions},
                        {"text", e.text}});
    }
    return {{"type", "plugin-logs"}, {"pluginId", id}, {"entries", rows}};
}

Json Inventory(const PluginOptions& containers) {
    Json rows = Json::array();
    Json limits = Json::object();
    const Json get = {{"action", "get"}, {"inventory", true}};
    // 目录索引 0 代表原生组件。总览不返回每个实例的私有设置值。
    for (size_t k = 1; const auto* p = containers.catalog.At(k); ++k) {
        if (p->Performance())
            continue;
        limits[p->id] = PluginInstanceRegistry::Capacity(p->slot);
        const auto options = Json::parse(
            p->Embedded() ? containers.embedded.Configure(containers.catalog, *p, get, containers.expandedCapacity)
                          : containers.desktop.Configure(*p, get.dump()));
        for (auto row : options.at("instances")) {
            row.erase("values");
            row["pluginId"] = p->id;
            rows.push_back(std::move(row));
        }
    }
    return {{"type", "plugin-inventory"}, {"limits", limits}, {"instances", rows}};
}

Json PerformanceOptions(WidgetInstances<PerformanceSession>& sessions, const Package& p, const Json& q) {
    Json reply = {{"type", "plugin-options"},
                  {"name", p.name},
                  {"id", p.id},
                  {"packageVersion", p.version},
                  {"schema", p.schema.empty() ? Json{{"groups", Json::array()}} : Json::parse(p.schema)},
                  {"instances", Json::array()},
                  {"ok", q.at("action") == "get"}};
    unsigned index = 0;
    sessions.ForEach([&](PerformanceSession& session) {
        ++index;
        if (session.SelectedPlugin() != p.id || !session.Running())
            return;
        const bool change = q.at("action") != "get" && q.at("instance") == index;
        const auto description = Json::parse(session.PluginSettings(index, change ? q.dump() : std::string{}));
        if (change)
            reply["ok"] = description.at("ok");
        reply["instances"].push_back(description);
    });
    return reply;
}
} // namespace

std::optional<std::string> PluginOptions::Handle(std::wstring_view message) const {
    constexpr auto failed = R"({"type":"plugin-options","ok":false})";
    try {
        const auto raw = text::Utf8(message);
        if (raw.empty() || raw.size() > 8192 || raw.find('\0') != raw.npos)
            return {};
        std::vector<std::set<std::string>> keys;
        const auto q = Json::parse(raw, [&](int depth, Json::parse_event_t event, Json& value) {
            if (depth > 24)
                throw std::invalid_argument("plugin command depth");
            if (event == Json::parse_event_t::object_start)
                keys.emplace_back();
            if (event == Json::parse_event_t::object_end)
                keys.pop_back();
            if (event == Json::parse_event_t::key && !keys.back().insert(value.get<std::string>()).second)
                throw std::invalid_argument("duplicate plugin command key");
            return true;
        });
        if (q.at("scope") != "plugin-options" || q.at("version") != 1)
            return {};
        const auto& action = q.at("action");
        if (action == "logs") {
            if (!q.at("after").is_number_unsigned())
                return {};
            const auto id = q.value("pluginId", std::string{});
            if (!id.empty() && !catalog.Index(id))
                return {};
            return LogEntries(id, q.at("after").get<uint64_t>()).dump();
        }
        if (action == "inventory")
            return Inventory(*this).dump();
        const auto* p = catalog.At(catalog.Index(q.at("id").get<std::string>()));
        if (!p)
            return failed;
        std::string result;
        if (p->Embedded())
            result = embedded.Configure(catalog, *p, q, expandedCapacity);
        else if (p->Performance())
            result = PerformanceOptions(performance, *p, q).dump();
        else if (!p->extension)
            result = desktop.Configure(*p, q.dump());
        else
            return failed;
        if (action == "set" || action == "reset") {
            const bool saved = Json::parse(result).value("ok", false);
            PluginRuntimeLog::Current().Record(*p, q.value("instance", 0u),
                                               saved ? "settings-saved" : "settings-failed", saved ? "info" : "warn");
        }
        if (action == "preview" || action == "cancel")
            return {};
        return result;
    } catch (...) {
        return failed;
    }
}
} // namespace kongdesktop::shell::plugins
