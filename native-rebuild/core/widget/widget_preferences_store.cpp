#include "core/widget/preference_files.h"
#include "core/widget/widget_preferences_store.h"
namespace kongdesktop::widget {
LoadedPreferences PreferencesStore::Load(const std::string& path) const {
    LoadedPreferences result{Defaults(limits_), LoadState::Fresh};
    result.state = PreferenceFiles(files_).Load(
        path, result.value, [this](const auto& text, auto& out) { return Decode(text, out, limits_); });
    return result;
}
bool PreferencesStore::Save(const std::string& path, const Preferences& value) {
    std::string text;
    if (path.empty() || !Encode(value, text, limits_))
        return false;
    return PreferenceFiles(files_).Save(path, text, [this](const std::string& original) {
        Preferences old;
        return Decode(original, old, limits_);
    });
}
} // namespace kongdesktop::widget
