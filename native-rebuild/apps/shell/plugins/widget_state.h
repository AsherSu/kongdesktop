#pragma once
#include "platform/windows/local_settings_file_store.h"
#include "vendor/nlohmann/json.hpp"
#include <windows.h>
#include <filesystem>

namespace kongdesktop::shell::plugins {
// One file per desktop instance, with independent snapshots for two releases.
// No path supplied by a plugin is used as a filesystem path.
class WidgetStateStore {
    using Json = nlohmann::json;
    platform::windows::LocalSettingsFileStore files_;
    std::string path_, version_, last_;
    unsigned allowed_ = 0;
    std::string current_;
    Json history_ = Json::object();
    bool Safe() const {
        if (path_.empty())
            return false;
        auto path = std::filesystem::u8path(path_);
        for (; !path.empty();) {
            const auto flags = GetFileAttributesW(path.c_str());
            if (flags != INVALID_FILE_ATTRIBUTES && (flags & FILE_ATTRIBUTE_REPARSE_POINT))
                return false;
            const auto parent = path.parent_path();
            if (parent == path)
                break;
            path = parent;
        }
        return true;
    }

  public:
    WidgetStateStore(std::string path, std::string version, unsigned allowed)
        : path_(std::move(path)), version_(std::move(version)), allowed_(allowed) {}
    Json Load() {
        if (!Safe())
            return nullptr;
        std::string raw;
        if (!files_.ReadBounded(path_, 24576, raw))
            return nullptr;
        const auto doc = Json::parse(raw, nullptr, false);
        if (!doc.is_object() || !doc.contains("allowed") || !doc["allowed"].is_number_unsigned() ||
            doc["allowed"] != allowed_ || !doc.contains("current") || !doc["current"].is_string() ||
            !doc.contains("versions") || !doc["versions"].is_object() || doc["versions"].size() > 2)
            return nullptr;
        history_ = doc["versions"];
        current_ = doc["current"].get<std::string>();
        const auto selected = history_.contains(version_) ? version_ : current_;
        if (!history_.contains(selected))
            return nullptr;
        const auto value = history_[selected];
        if (!value.is_object() || !value.contains("data") || !value["data"].is_object() || !value.contains("version") ||
            !value["version"].is_number_unsigned() || value.dump().size() > 9216)
            return nullptr;
        return value;
    }
    bool Save(Json value) {
        if (path_.empty())
            return true; // Isolated previews never persist business data.
        if (!Safe() || !value.is_object() || !value.contains("data") || !value["data"].is_object() ||
            !value.contains("version") || !value["version"].is_number_unsigned() || value["version"] < 1 ||
            value["version"] > 65535)
            return false;
        value.erase("revision");
        const auto raw = value.dump();
        if (raw.size() > 9216)
            return false;
        if (raw == last_)
            return true;
        auto next = history_;
        while (next.size() >= 2 && !next.contains(version_)) {
            // Keep the most recently running version as the rollback snapshot.
            auto victim = next.begin();
            if (victim.key() == current_)
                ++victim;
            next.erase(victim);
        }
        next[version_] = std::move(value);
        const auto encoded = Json{{"allowed", allowed_}, {"current", version_}, {"versions", next}}.dump();
        const auto temporary = path_ + ".tmp";
        if (!WidgetStateStore(temporary, version_, allowed_).Safe())
            return false;
        if (!files_.Write(temporary, encoded)) {
            files_.Remove(temporary);
            return false;
        }
        if (!files_.Rename(temporary, path_)) {
            files_.Remove(temporary);
            return false;
        }
        history_ = std::move(next);
        last_ = raw;
        current_ = version_;
        return true;
    }
    static void Clear(const std::string& path) {
        WidgetStateStore store(path, "", 0);
        if (store.Safe()) {
            store.files_.Remove(path);
            store.files_.Remove(path + ".tmp");
        }
    }
};
} // namespace kongdesktop::shell::plugins
