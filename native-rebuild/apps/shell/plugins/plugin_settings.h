#pragma once
#include "apps/shell/plugins/widget_catalog.h"
#include "vendor/nlohmann/json.hpp"
namespace kongdesktop::shell::plugins {
bool ValidSettings(const nlohmann::json& schema);
class PluginSettings {
    using Json = nlohmann::json;
    Json schema_, values_ = Json::object(), history_ = Json::object();
    std::string file_, version_, previous_;
    std::optional<Json> preview_;
    bool Save(Json next);
    uint64_t revision_ = 0;

  public:
    void Load(const Package&, const std::string& base);
    void LoadPaused(const Package&, const std::string& base);
    bool Enabled() const {
        return !schema_.is_null();
    }
    Json Describe(unsigned slot) const;
    bool CopySaved(const PluginSettings& source);
    bool Change(const Json& request);
    std::string Values() const {
        return preview_ ? preview_->dump() : values_.dump();
    }
};
} // namespace kongdesktop::shell::plugins
