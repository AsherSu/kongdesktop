#pragma once
#include "widget_catalog.h"
#include "vendor/nlohmann/json.hpp"

namespace kongdesktop::shell::plugins {
struct InstanceRecord {
    std::string id, plugin, slot, name;
    unsigned number = 0;
    bool enabled = true;
};

// Each container adapter owns one ordered index. Mutations run on the UI thread.
// Data files are staged under a new UUID before the index is replaced.
class PluginInstanceRegistry {
    using Json = nlohmann::json;

  public:
    using Records = std::vector<InstanceRecord>;
    PluginInstanceRegistry(const std::string& profile, bool embedded);
    bool Load(const WidgetCatalog&);
    bool Ready() const {
        return ready_;
    }
    const Records& Items() const {
        return items_;
    }
    std::string Base(const InstanceRecord&) const;
    // Templates read the persisted index without migrating or committing a profile.
    std::string IndexPath() const;
    std::string DataPath(const InstanceRecord&, const std::string& suffix) const;
    static Records DecodeIndex(const Json&, bool embedded);
    static Json EncodeIndex(const Records&, bool embedded);
    bool Commit(const Records&);
    bool CopySettings(const Package&, const InstanceRecord& source, const InstanceRecord& added) const;
    void ClearData(const InstanceRecord&) const;
    static bool ValidName(const std::string&);
    static InstanceRecord New(const Package&, unsigned number);
    static unsigned Capacity(const std::string& slot);
    static unsigned FreeNumber(const Records&, const Package&);
    static bool Matches(const InstanceRecord&, const Package&, const Json&);

  private:
    bool Migrate(const WidgetCatalog&, Records&);
    std::string root_, index_;
    bool embedded_, ready_ = false;
    Records items_;
};
} // namespace kongdesktop::shell::plugins
