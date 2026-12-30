#pragma once
#include "plugin_instance_registry.h"
#include "plugin_settings.h"
#include "widget_host.h"
#include "platform/windows/widget_ui/widget_render_policy.h"

namespace kongdesktop::shell::plugins {
// 容器决定实例是否运行、是否可见，以及哪些数据需要订阅。这里仅组装公共协议字段。
inline nlohmann::json OptionsReply(const Package& package, bool ok) {
    using Json = nlohmann::json;
    return {{"type", "plugin-options"},
            {"id", package.id},
            {"name", package.name},
            {"packageVersion", package.version},
            {"schema", package.schema.empty() ? Json{{"groups", Json::array()}} : Json::parse(package.schema)},
            {"instances", Json::array()},
            {"managed", true},
            {"ok", ok}};
}

inline nlohmann::json DescribeInstance(const InstanceRecord& record, const PluginSettings* settings, bool failed) {
    auto row = settings ? settings->Describe(record.number) : nlohmann::json{{"instance", record.number}};
    row["instanceId"] = record.id;
    row["name"] = record.name;
    row["enabled"] = record.enabled;
    row["failed"] = record.enabled && (!settings || failed);
    return row;
}

inline nlohmann::json DescribeRender(const std::string& path, const WidgetRuntimeStats& stats) {
    // 提交帧数与实际显示帧数含义不同，无法观测后者时保留 null。
    return {{"requestedMode", platform::windows::WidgetRenderPolicy::Name()},
            {"actualPath", path},
            {"fallbackReason", path.rfind("software-", 0) == 0 ? path.substr(9) : ""},
            {"jsRequests", stats.requests},
            {"ipcBytes", stats.ipcBytes},
            {"displayedFrames", nullptr}};
}
} // namespace kongdesktop::shell::plugins
