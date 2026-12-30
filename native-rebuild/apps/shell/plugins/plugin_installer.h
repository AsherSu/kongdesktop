#pragma once
#include "apps/shell/plugins/widget_catalog.h"
#include <utility>
#include <windows.h>

namespace kongdesktop::shell::plugins {
enum class Operation {
    Install,
    Rollback,
    Uninstall
};
// Returns the affected ID only after a successful commit.
class PluginInstaller {
  public:
    explicit PluginInstaller(std::string profile) : profile_(std::move(profile)) {}
    bool Commit(Operation op, const Package& package) const;
    bool SetAccess(const Package&, unsigned fieldId, bool allow) const;
    bool Recover(const Package& failed, const Package& previous) const;
    std::string Manage(HWND owner, Operation op, const WidgetCatalog& catalog, const std::string& selected) const;

  private:
    std::string profile_;
};
} // namespace kongdesktop::shell::plugins
