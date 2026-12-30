#pragma once
#include "apps/shell/widget_instances.h"
#include <windows.h>
#include <functional>
#include <optional>
#include <vector>

namespace kongdesktop::shell {
// 绑定的 Session 由 DesktopApplication 持有。注册顺序同时决定初始快照的发送顺序。
class WidgetPages {
  public:
    template <class Session> void Add(WidgetInstances<Session>& sessions, std::function<void()> after = {}) {
        entries_.push_back(
            {[&sessions] { return sessions.State(); },
             [&sessions](ui::PageCommand command, HWND source) { return sessions.HandlePage(command, source); },
             std::move(after)});
    }
    template <class Post> void Publish(Post post) const {
        for (const auto& entry : entries_)
            post(entry.snapshot());
    }
    template <class Post> bool Dispatch(ui::PageCommand command, HWND source, Post post) const {
        for (const auto& entry : entries_) {
            const auto reply = entry.handle(command, source);
            if (!reply)
                continue;
            post(*reply);
            // 跨组件刷新依赖刚发布的状态，只在所属 Session 接受命令后触发一次。
            if (entry.after)
                entry.after();
            return true;
        }
        return false;
    }

  private:
    struct Entry {
        std::function<std::wstring()> snapshot;
        std::function<std::optional<std::wstring>(ui::PageCommand, HWND)> handle;
        std::function<void()> after;
    };
    std::vector<Entry> entries_;
};
} // namespace kongdesktop::shell
