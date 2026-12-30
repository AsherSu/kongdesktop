#pragma once
#include "apps/shell/plugins/widget_catalog.h"
#include "plugin_instance_registry.h"
#include <windows.h>
#include "apps/shell/plugins/widget_host.h"
#include <functional>
#include <atomic>
#include <thread>
#include <map>
#include <memory>

namespace kongdesktop::shell::plugins {
// Separate from performance extensions. Each slot owns its
// native window, script context and persistent geometry.
class DesktopWidgets {
  public:
    DesktopWidgets(HINSTANCE, std::string profile, std::function<void()> settings, std::function<void()> wake = {});
    ~DesktopWidgets();
    bool Add(const Package&);
    std::string Configure(const Package&, const std::string& request);
    bool ApplyAccess(const Package&);
    void Restore(const WidgetCatalog&);
    void Reload(const WidgetCatalog&, const std::string& id, bool upgrade = false);
    // Called by the UI loop after window procedures have returned.
    struct Recovery {
        std::string id;
        bool restored;
    };
    std::vector<Recovery> DrainFailures(WidgetCatalog&);
    void Shutdown();
    unsigned DataFields() const;
    void Update(const Metrics&);
    bool WeatherRequested() const;
    std::function<void(Metrics&)> readWeather;
    std::function<void()> visibilityChanged;
    bool sharedSamples = false;
    size_t Count() const;

  private:
    struct Instance;
    void WatchProfile();
    void RefreshProfile();
    HANDLE stopWatch_ = nullptr;
    std::thread watcher_;
    std::atomic<bool> profileChanged_{false};
    PluginInstanceRegistry registry_;
    bool Create(const Package&, const InstanceRecord* copy = nullptr);
    bool SetEnabled(const std::string& id, bool enabled);
    std::unique_ptr<Instance> Make(const Package&, const InstanceRecord&);
    HINSTANCE instance_;
    std::string profile_;
    std::function<void()> settings_;
    std::function<void()> wake_;
    struct Trial {
        Package previous;
        ULONGLONG until;
        bool failed = false;
    };
    std::map<std::string, Trial> trials_;
    void Failed(const std::string& id);
    std::vector<std::unique_ptr<Instance>> instances_;
};
} // namespace kongdesktop::shell::plugins
