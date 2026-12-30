#pragma once
#include "plugin_settings.h"
#include "plugin_instance_registry.h"
#include "widget_host.h"
#include "platform/windows/widget_ui/plugin_view.h"
#include "core/dock/dock_model.h"
#include <optional>
namespace kongdesktop::shell::plugins {
class EmbeddedWidgets {
    struct Instance;
    std::vector<std::shared_ptr<Instance>> instances_;
    std::string profile_;
    std::function<void()> wake_;
    bool changed_ = false;
    PluginInstanceRegistry registry_;
    void Reconcile(const WidgetCatalog&);

  public:
    EmbeddedWidgets(std::string profile, std::function<void()> wake);
    ~EmbeddedWidgets();
    void Restore(const WidgetCatalog&);
    void Reload(const WidgetCatalog&, const std::string& id, bool upgrade = false);
    std::optional<std::string> Recover(WidgetCatalog&);
    void Shutdown();
    bool WeatherRequested() const;
    bool Drain(bool dock, bool island, bool expanded, unsigned expandedCapacity = 5);
    unsigned DataFields() const;
    void Update(const Metrics&);
    void UpdateApps(const std::vector<dock::RunningApp>&, std::uint64_t foreground);
    platform::windows::PluginViews Views(bool dock, bool scenes = false) const;
    std::string Configure(const WidgetCatalog&, const Package&, const nlohmann::json& request,
                          unsigned expandedCapacity = 5);
};
} // namespace kongdesktop::shell::plugins
