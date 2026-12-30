#pragma once
#include "core/widget/widget_preferences_store.h"

namespace kongdesktop::widget {
// 只共享文件事务。调用者负责默认值、历史格式及字段校验。
class PreferenceFiles {
  public:
    explicit PreferenceFiles(settings::IFileStore& files, std::size_t limit = 0) : files_(files), limit_(limit) {}

    template <class Value, class Decode> LoadState Load(const std::string& path, Value& value, Decode decode) const {
        if (path.empty())
            return LoadState::Failed;
        std::string text;
        const bool exists = files_.Exists(path);
        if (exists && Read(path, text) && decode(text, value))
            return LoadState::Loaded;
        if (!files_.Exists(path + ".bak"))
            return exists ? LoadState::Failed : LoadState::Fresh;
        return Read(path + ".bak", text) && decode(text, value) ? LoadState::Recovered : LoadState::Failed;
    }

    template <class Valid> bool Save(const std::string& path, const std::string& text, Valid valid) const {
        if (path.empty())
            return false;
        std::string original;
        bool backup = false;
        if (files_.Exists(path)) {
            // 无法读取的原件可能仅仅超出大小限制，不能按损坏文件处理。
            if (!Read(path, original))
                return false;
            backup = valid(original);
            if (!backup && !Isolate(path))
                return false;
        }
        const auto pending = path + ".tmp", previous = path + ".bak.tmp";
        // 只有通过解码的旧版本才能替换备份。主文件最后提交。
        if (files_.Write(pending, text) &&
            (!backup || (files_.Write(previous, original) && files_.Rename(previous, path + ".bak"))) &&
            files_.Rename(pending, path))
            return true;
        files_.Remove(pending);
        files_.Remove(previous);
        return false;
    }

  private:
    bool Read(const std::string& path, std::string& text) const {
        return limit_ ? files_.ReadBounded(path, limit_, text) : files_.Read(path, text);
    }
    bool Isolate(const std::string& path) const {
        for (unsigned i = 0; i < 1024; ++i) {
            const auto destination = path + ".corrupt" + (i ? "." + std::to_string(i) : "");
            if (!files_.Exists(destination))
                return files_.Rename(path, destination);
        }
        return false;
    }
    settings::IFileStore& files_;
    std::size_t limit_;
};
} // namespace kongdesktop::widget
