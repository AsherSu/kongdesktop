#pragma once
#include "widget_host.h"
#include "widget_storage.h"
#include "platform/windows/performance/performance_monitor.h"
#include <atomic>
namespace kongdesktop::shell::plugins {
// UI-thread fan-out. Only the sampler's notification crosses threads.
class PluginDataService {
    std::atomic<bool> ready_{false};
    platform::windows::PerformanceMonitor monitor_;
    unsigned fields_ = 0;

  public:
    explicit PluginDataService(std::function<void()> wake)
        : monitor_([this, wake = std::move(wake)] {
              if (!ready_.exchange(true))
                  wake();
          }) {}
    std::optional<Metrics> Drain(unsigned fields, const std::function<void(Metrics&)>& weather) {
        if (!fields) {
            Stop();
            return {};
        }
        if (!monitor_.Running() && !monitor_.Start())
            return {};
        const bool changed = fields_ != fields;
        fields_ = fields;
        if (!ready_.exchange(false) && !changed)
            return {};
        const auto value = monitor_.Latest();
        auto sample = Metrics::From(value ? *value : performance::Snapshot{});
        if (fields & (1u << 10))
            sample.storage = StorageReading();
        if ((fields & 32) && weather)
            weather(sample);
        return sample;
    }
    void Stop() {
        if (fields_)
            monitor_.Stop();
        fields_ = 0;
        ready_ = false;
    }
};
} // namespace kongdesktop::shell::plugins
