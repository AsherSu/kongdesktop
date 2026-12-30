#pragma once
#include "widget_catalog.h"
#include <chrono>
#include <deque>
#include <map>
#include <mutex>

namespace kongdesktop::shell::plugins {
// Keep script output separate from trusted lifecycle events. Only the host
// supplies the plugin identity. Neither stream is written to disk.
class PluginRuntimeLog {
  public:
    struct Entry {
        uint64_t id;
        int64_t time;
        std::string pluginId, version, slot;
        unsigned instance;
        std::string event, level;
        unsigned subscriptions;
        std::string text;
    };
    static constexpr size_t Capacity = 300;
    static PluginRuntimeLog& Current() {
        static PluginRuntimeLog log;
        return log;
    }
    void Record(const Package& package, unsigned instance, const char* event, const char* level = "info",
                unsigned subscriptions = 0) noexcept {
        Append(package, instance, event, level, subscriptions, {});
    }
    void Console(const Package& package, unsigned instance, const std::string& level, std::string text) noexcept {
        if (text.empty() || text.size() > 1024 ||
            (level != "info" && level != "debug" && level != "warn" && level != "error"))
            return;
        for (auto& ch : text)
            if (static_cast<unsigned char>(ch) < 32)
                ch = ' ';
        Append(package, instance, "console", level.c_str(), 0, std::move(text));
    }
    std::vector<Entry> Since(uint64_t after, const std::string& pluginId = {}) const {
        std::lock_guard lock(mutex_);
        const auto it = streams_.find(pluginId);
        if (it == streams_.end())
            return {};
        const auto& entries = it->second;
        auto first = entries.end();
        while (first != entries.begin() && (first - 1)->id > after)
            --first;
        return {first, entries.end()};
    }

  private:
    void Append(const Package& package, unsigned instance, const char* event, const char* level, unsigned subscriptions,
                std::string text) noexcept {
        try {
            std::lock_guard lock(mutex_);
            auto& entries = streams_[text.empty() ? std::string{} : package.id];
            const auto now = std::chrono::system_clock::now().time_since_epoch();
            entries.push_back({++sequence_, std::chrono::duration_cast<std::chrono::milliseconds>(now).count(),
                               package.id, package.version, package.slot, instance, event, level, subscriptions,
                               std::move(text)});
            if (entries.size() > Capacity)
                entries.pop_front();
            // The catalog holds 16 packages. Bound history across uninstall/reinstall cycles too.
            if (streams_.size() > 17) {
                auto oldest = streams_.end();
                for (auto it = streams_.begin(); it != streams_.end(); ++it) {
                    if (it->first.empty())
                        continue;
                    if (it->second.empty()) {
                        oldest = it;
                        break;
                    }
                    if (oldest == streams_.end() || it->second.back().id < oldest->second.back().id)
                        oldest = it;
                }
                streams_.erase(oldest);
            }
        } catch (...) {} // A diagnostic must never stop a worker.
    }
    mutable std::mutex mutex_;
    uint64_t sequence_ = 0;
    std::map<std::string, std::deque<Entry>> streams_;
};
} // namespace kongdesktop::shell::plugins
