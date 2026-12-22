#pragma once
#include <optional>
#include <string>
#include <string_view>

namespace kongdesktop::shell {
template<class Session> class WidgetInstances;
class PerformanceSession;
namespace plugins {
class WidgetCatalog;
class DesktopWidgets;
class EmbeddedWidgets;

// 仅在 UI 线程同步借用当前容器。预览和取消操作没有页面回包。
struct PluginOptions {
    WidgetCatalog& catalog;
    DesktopWidgets& desktop;
    EmbeddedWidgets& embedded;
    WidgetInstances<PerformanceSession>& performance;
    unsigned expandedCapacity;
    std::optional<std::string> Handle(std::wstring_view message) const;
};
}  // namespace plugins
}  // namespace kongdesktop::shell
