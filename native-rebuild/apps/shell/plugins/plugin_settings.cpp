#include "plugin_settings.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/text_util.h"
#include <filesystem>
#include <regex>
#include <set>

namespace kongdesktop::shell::plugins {
using Json = nlohmann::json;
namespace {
bool Label(const Json& j) {
    if (!j.is_string())
        return false;
    const auto s = text::Wide(j.get<std::string>());
    return !s.empty() && s.size() <= 96 && std::none_of(s.begin(), s.end(), [](auto c) { return c < 32; });
}
bool Number(const Json& j) {
    return j.is_number_integer() && j >= -1000000 && j <= 1000000;
}
bool Accept(const Json& f, const Json& v) {
    const auto& type = f.at("type");
    if (type == "boolean")
        return f.size() == 4 && v.is_boolean();
    if (type == "color")
        return f.size() == 4 && v.is_string() && std::regex_match(v.get<std::string>(), std::regex("#[a-fA-F0-9]{6}"));
    if (type == "string")
        return f.size() == 5 && v.is_string() && Number(f.at("maxLength")) && f.at("maxLength") > 0 &&
               f.at("maxLength") <= 256 && text::Wide(v.get<std::string>()).size() <= f.at("maxLength").get<unsigned>();
    if (type == "range" || type == "number") {
        if (f.size() != 7 || !Number(v) || !Number(f.at("min")) || !Number(f.at("max")) || !Number(f.at("step")))
            return false;
        return v >= f.at("min") && v <= f.at("max") && f.at("step") > 0 &&
               (v.get<int>() - f.at("min").get<int>()) % f.at("step").get<int>() == 0;
    }
    if (type != "select" && type != "radio")
        return false;
    const auto& options = f.at("options");
    if (f.size() != 5 || !options.is_array() || options.size() > 32 || !v.is_string())
        return false;
    std::set<std::string> choices;
    for (const auto& o : options)
        if (o.size() != 2 || !Label(o.at("label")) || !Label(o.at("value")) ||
            !choices.insert(o.at("value").get<std::string>()).second)
            return false;
    return choices.count(v.get<std::string>()) != 0;
}
bool Safe(const std::string& path) {
    if (path.empty())
        return false;
    for (auto p = std::filesystem::u8path(path); !p.empty();) {
        auto flags = GetFileAttributesW(p.c_str());
        if (flags != INVALID_FILE_ATTRIBUTES && (flags & FILE_ATTRIBUTE_REPARSE_POINT))
            return false;
        auto parent = p.parent_path();
        if (parent == p)
            break;
        p = parent;
    }
    return true;
}
} // namespace
bool ValidSettings(const Json& schema) {
    try {
        if (schema.size() != 2 || schema.at("version") != 1 || !schema.at("groups").is_array() ||
            schema.at("groups").empty() || schema.at("groups").size() > 8 || schema.dump().size() > 32768)
            return false;
        std::set<std::string> keys;
        static const std::regex key("[A-Za-z][A-Za-z0-9_]{0,47}");
        for (const auto& group : schema.at("groups")) {
            if (group.size() != 2 || !Label(group.at("title")) || !group.at("fields").is_array() ||
                group.at("fields").empty())
                return false;
            for (const auto& field : group.at("fields")) {
                const auto k = field.at("key").get<std::string>();
                if (!std::regex_match(k, key) || k == "constructor" || k == "prototype" || k == "toString" ||
                    k == "valueOf" || k == "hasOwnProperty" || k == "propertyIsEnumerable" || k == "isPrototypeOf" ||
                    k == "toLocaleString" || !keys.insert(k).second || keys.size() > 64 || !Label(field.at("label")) ||
                    !Accept(field, field.at("default")))
                    return false;
            }
        }
        return true;
    } catch (...) {
        return false;
    }
}
void PluginSettings::Load(const Package& p, const std::string& base) {
    *this = PluginSettings{};
    if (p.schema.empty())
        return;
    schema_ = Json::parse(p.schema);
    version_ = p.version;
    file_ = base + ".settings";
    std::string bytes;
    Json saved = Json::object();
    if (Safe(file_) && platform::windows::LocalSettingsFileStore{}.ReadBounded(file_, 131072, bytes)) {
        auto doc = Json::parse(bytes, nullptr, false);
        if (doc.is_object() && doc.contains("versions") && doc["versions"].is_object() && doc["versions"].size() <= 2 &&
            doc.contains("current") && doc["current"].is_string()) {
            history_ = doc["versions"];
            previous_ = doc["current"].get<std::string>();
            auto key = history_.contains(version_) ? version_ : doc["current"].get<std::string>();
            if (history_.contains(key) && history_[key].is_object())
                saved = history_[key];
        }
    }
    for (const auto& g : schema_.at("groups"))
        for (const auto& f : g.at("fields")) {
            const auto key = f.at("key").get<std::string>();
            values_[key] = saved.contains(key) && Accept(f, saved[key]) ? saved[key] : f.at("default");
        }
    revision_ = GetTickCount64();
}
void PluginSettings::LoadPaused(const Package& package, const std::string& base) {
    // Paused instances have no long-lived host. Use an on-disk revision that
    // survives reloading a settings object, in a separate JS-safe number range.
    Load(package, base);
    if (!Enabled())
        return;
    std::error_code error;
    const auto stamp = std::filesystem::last_write_time(std::filesystem::u8path(file_), error);
    constexpr uint64_t paused = 1ULL << 52;
    revision_ = paused | (error ? 0 : static_cast<uint64_t>(stamp.time_since_epoch().count()) & (paused - 1));
}
Json PluginSettings::Describe(unsigned slot) const {
    return {{"instance", slot}, {"revision", revision_}, {"values", values_}};
}
bool PluginSettings::Change(const Json& q) {
    if (!Enabled() || q.at("revision") != revision_ || q.at("packageVersion") != version_)
        return false;
    preview_.reset();
    if (q.at("action") == "cancel")
        return true;
    auto next = values_;
    bool found = false;
    unsigned groupIndex = 0;
    for (const auto& group : schema_.at("groups")) {
        const auto index = groupIndex++;
        for (const auto& f : group.at("fields")) {
            const auto k = f.at("key").get<std::string>();
            if (q.at("action") == "reset" && (!q.contains("key") || q.at("key") == k) &&
                (!q.contains("group") || q.at("group") == index)) {
                next[k] = f.at("default");
                found = true;
            } else if ((q.at("action") == "set" || q.at("action") == "preview") && q.at("key") == k &&
                       Accept(f, q.at("value"))) {
                next[k] = q.at("value");
                found = true;
            }
        }
    }
    if (!found)
        return false;
    if (q.at("action") == "preview") {
        preview_ = std::move(next);
        return true;
    }
    if (next == values_)
        return true;
    return Save(std::move(next));
}
bool PluginSettings::CopySaved(const PluginSettings& source) {
    return !Enabled() || (source.schema_ == schema_ && Save(source.values_));
}
bool PluginSettings::Save(Json next) {
    auto versions = history_;
    versions[version_] = next;
    if (versions.size() > 2) {
        for (auto it = versions.begin(); it != versions.end(); ++it) {
            if (it.key() != version_ && it.key() != previous_) {
                versions.erase(it);
                break;
            }
        }
    }
    const auto bytes = Json{{"current", version_}, {"versions", versions}}.dump();
    const auto tmp = file_ + ".tmp";
    platform::windows::LocalSettingsFileStore files;
    if (bytes.size() > 131072 || !Safe(file_) || !Safe(tmp) || !files.Write(tmp, bytes) || !files.Rename(tmp, file_))
        return false;
    history_ = std::move(versions);
    values_ = std::move(next);
    ++revision_;
    return true;
}
} // namespace kongdesktop::shell::plugins
