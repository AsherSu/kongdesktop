#include "core/widget/preference_files.h"
#include "core/weather/weather_preferences.h"
#include "vendor/nlohmann/json.hpp"
#include <array>
#include <set>
#include <stdexcept>
namespace kongdesktop::weather {
bool DecodePreferences(const std::string& text, Preferences& out) {
    if (text.empty() || text.size() > 8192)
        return false;
    try {
        using Json = nlohmann::json;
        std::array<std::set<std::string>, 4> keys;
        const auto value = Json::parse(text, [&](int depth, Json::parse_event_t event, Json& parsed) {
            if (depth < 0 || depth >= static_cast<int>(keys.size()))
                throw std::runtime_error("settings depth");
            if (event == Json::parse_event_t::object_start)
                keys[static_cast<std::size_t>(depth)].clear();
            if (event == Json::parse_event_t::key &&
                !keys[static_cast<std::size_t>(depth - 1)].insert(parsed.get<std::string>()).second)
                throw std::runtime_error("duplicate key");
            return true;
        });
        Preferences p;
        // "style" is absent in files written before the styles existed.
        const bool styled = value.is_object() && value.contains("style");
        if (!value.is_object() || value.size() != (styled ? 3u : 2u) || !value.contains("city") ||
            !value["city"].is_string() || !value.contains("window"))
            return false;
        if (styled) {
            if (!value["style"].is_number_integer())
                return false;
            const auto style = value["style"].get<long long>();
            if (style < 1 || style > 4)
                return false;
            p.style = static_cast<int>(style);
        }
        p.city = value["city"].get<std::string>();
        if (!ValidCity(p.city) || !widget::Decode(value["window"].dump(), p.window, WindowLimits))
            return false;
        out = std::move(p);
        return true;
    } catch (...) {
        return false;
    }
}
bool EncodePreferences(const Preferences& p, std::string& out) {
    std::string window;
    if (!ValidCity(p.city) || p.style < 1 || p.style > 4 || !widget::Encode(p.window, window, WindowLimits))
        return false;
    out = "{\"city\":\"" + p.city + "\",\"style\":" + std::to_string(p.style) + ",\"window\":" + window + "}";
    return true;
}
LoadedPreferences PreferencesStore::Load(const std::string& path) const {
    LoadedPreferences result;
    result.state = widget::PreferenceFiles(files_, 8192).Load(path, result.value, DecodePreferences);
    return result;
}
bool PreferencesStore::Save(const std::string& path, const Preferences& value) {
    std::string text;
    if (path.empty() || !EncodePreferences(value, text))
        return false;
    return widget::PreferenceFiles(files_, 8192).Save(path, text, [](const std::string& original) {
        Preferences old;
        return DecodePreferences(original, old);
    });
}
} // namespace kongdesktop::weather
