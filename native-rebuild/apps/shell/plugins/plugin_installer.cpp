#include "apps/shell/plugins/plugin_installer.h"
#include "apps/shell/plugins/widget_host.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/text_util.h"
#include "vendor/nlohmann/json.hpp"
#include <commdlg.h>
#include <filesystem>
#include <array>
#include <cwchar>
namespace kongdesktop::shell::plugins {
namespace {
namespace fs = std::filesystem;
using platform::windows::LocalSettingsFileStore;
bool Regular(const fs::path& path) {
    const DWORD attr = GetFileAttributesW(path.c_str());
    return attr != INVALID_FILE_ATTRIBUTES &&
           !(attr & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_DEVICE));
}
std::optional<Package> Load(const fs::path& path, std::string* unsupported = nullptr) {
    std::string bytes;
    if (!Regular(path) || !LocalSettingsFileStore{}.ReadBounded(path.u8string(), MaxPackageBytes, bytes))
        return {};
    return WidgetCatalog::Parse(bytes, unsupported);
}
std::array<unsigned, 3> Version(const Package& p) {
    std::array<unsigned, 3> v{};
    sscanf_s(p.version.c_str(), "%u.%u.%u", &v[0], &v[1], &v[2]);
    return v;
}
bool Save(const fs::path& path, const std::string& data) {
    LocalSettingsFileStore files;
    wchar_t temp[MAX_PATH]{};
    if (!GetTempFileNameW(path.parent_path().c_str(), L"kwp", 0, temp))
        return false;
    const auto name = fs::path(temp).u8string();
    if (files.Write(name, data) && files.Rename(name, path.u8string()))
        return true;
    files.Remove(name);
    return false;
}
} // namespace
bool PluginInstaller::SetAccess(const Package& package, unsigned fieldId, bool allow) const {
    if (profile_.empty() || !fieldId || fieldId > 30)
        return false;
    const auto verified = WidgetCatalog::Parse(package.Serialized());
    if (!verified || verified->id != package.id)
        return false;
    const auto bit = 1u << (fieldId - 1);
    if (!(verified->Requested() & bit))
        return false;
    const auto dir = fs::u8path(profile_) / L"Plugins";
    if (GetFileAttributesW(dir.c_str()) & FILE_ATTRIBUTE_REPARSE_POINT)
        return false;
    const auto current = Load(dir / fs::u8path(package.id + ".kong"));
    if (!current || current->Serialized() != verified->Serialized())
        return false;
    const auto denied = WidgetCatalog::ReadDenied(profile_, package.id);
    const auto updated = allow ? denied & ~bit : denied | bit;
    return Save(dir / fs::u8path(package.id + ".access.json"),
                nlohmann::json{{"id", package.id}, {"denied", updated}}.dump());
}
bool PluginInstaller::Recover(const Package& failed, const Package& previous) const {
    // Never resurrect a different on-disk release or silently grant a field
    // that the user did not approve for the new release.
    if (profile_.empty() || failed.extension || previous.extension || failed.id != previous.id ||
        Version(previous) >= Version(failed))
        return false;
    const WidgetCatalog catalog(profile_);
    const auto* current = catalog.At(catalog.Index(failed.id));
    const auto old = WidgetCatalog::Parse(previous.Serialized());
    if (!current || current->Serialized() != failed.Serialized() || !old || old->id != failed.id ||
        (old->Requested() & ~current->denied & ~current->Allowed()))
        return false;
    // Commit verifies the backup against the in-memory release and preflights it.
    return Commit(Operation::Rollback, *old);
}
bool PluginInstaller::Commit(Operation op, const Package& package) const {
    auto checked = WidgetCatalog::Parse(package.Serialized());
    if (profile_.empty() || !checked || checked->id != package.id || package.id.rfind("kong.", 0) == 0)
        return false;
    const auto dir = fs::u8path(profile_) / L"Plugins";
    std::error_code ec;
    fs::create_directories(dir, ec);
    if (ec || (GetFileAttributesW(dir.c_str()) & FILE_ATTRIBUTE_REPARSE_POINT))
        return false;
    const auto file = dir / fs::u8path(package.id + ".kong");
    const auto previous = dir / fs::u8path(package.id + ".kong.previous");
    auto current = Load(file);
    if (current && (current->id != package.id || current->slot != checked->slot))
        return false;
    if (op != Operation::Uninstall) {
        checked->denied = WidgetCatalog::ReadDenied(profile_, package.id);
        if (checked->theme.empty() && !WidgetHost::CheckFirstFrame(*checked))
            return false;
    }
    LocalSettingsFileStore files;
    if (op == Operation::Uninstall) {
        if (!current || current->Serialized() != checked->Serialized())
            return false;
        if (Regular(previous) && !files.Remove(previous.u8string()))
            return false;
        return files.Remove(file.u8string());
    }
    if (op == Operation::Rollback) {
        auto old = Load(previous);
        if (!old || old->Serialized() != checked->Serialized() || !current || !Save(file, old->Serialized()))
            return false;
        files.Remove(previous.u8string());
        return true;
    }
    if (current) {
        if (Version(*checked) <= Version(*current) || !Save(previous, current->Serialized()))
            return false;
    } else if (GetFileAttributesW(file.c_str()) != INVALID_FILE_ATTRIBUTES || WidgetCatalog(profile_).At(16))
        return false;
    return Save(file, checked->Serialized());
}
std::string PluginInstaller::Manage(HWND owner, Operation op, const WidgetCatalog& catalog,
                                    const std::string& selected) const {
    const auto fail = [&] {
        MessageBoxW(owner, L"请检查插件格式、版本、首帧渲染、安装数量和数据目录。回滚需要有上一版。", L"无法更改插件",
                    MB_ICONWARNING);
        return std::string{};
    };
    try {
        if (profile_.empty())
            return fail();
        std::optional<Package> candidate;
        if (op == Operation::Install) {
            std::wstring file(32768, L'\0');
            OPENFILENAMEW picker{};
            picker.lStructSize = sizeof(picker);
            picker.hwndOwner = owner;
            picker.lpstrFilter = L"Kongdesktop 插件 (*.kong)\0*.kong\0";
            picker.lpstrFile = file.data();
            picker.nMaxFile = static_cast<DWORD>(file.size());
            picker.Flags = OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_DONTADDTORECENT;
            if (!GetOpenFileNameW(&picker))
                return {};
            std::string unsupported;
            candidate = Load(file.c_str(), &unsupported);
            if (!unsupported.empty()) {
                const auto message =
                    L"当前客户端不支持组件要求的 " + text::Wide(unsupported) + L"。请更新客户端或选择其他版本。";
                MessageBoxW(owner, message.c_str(), L"插件不兼容", MB_ICONWARNING);
                return {};
            }
        } else {
            auto current = catalog.At(catalog.Index(selected));
            if (!current || selected.rfind("kong.", 0) == 0)
                return fail();
            if (op == Operation::Uninstall)
                candidate = *current;
            else
                candidate = Load(fs::u8path(profile_) / L"Plugins" / fs::u8path(selected + ".kong.previous"));
            if (candidate && candidate->id != selected)
                return fail();
        }
        if (!candidate || candidate->id.rfind("kong.", 0) == 0)
            return fail();
        const auto& p = *candidate;
        const std::wstring action = op == Operation::Install    ? L"安装或升级"
                                    : op == Operation::Rollback ? L"回滚到"
                                                                : L"卸载";
        auto info = action + L" " + text::Wide(p.name) + L"  " + text::Wide(p.version) + L"\n" + text::Wide(p.id);
        if (p.extension)
            info += L"\n" + text::Wide(p.slot);
        else
            info += L"\n独立桌面组件";
        if (op != Operation::Uninstall) {
            info += L"\n请求权限";
            if (p.cpu)
                info += L"  CPU";
            if (p.memory)
                info += L"  内存";
            if (p.gpu)
                info += L"  GPU";
            if (p.network)
                info += L"  网络速率";
            if (p.media)
                info += L"  媒体信息与封面";
            if (p.weather)
                info += L"  当前天气";
            if (p.docker)
                info += L"  本机 Docker 容器信息与资源用量";
            if (p.calendar)
                info += L"  本地日期";
            if (p.mediaControl)
                info += L"  控制媒体播放";
            if (!p.Requested())
                info += L"  无";
            info += L"\n\n本地脚本包未在此处验签。请仅使用可信来源。";
        }
        info += L"\n更改会影响所有使用此插件的实例。";
        if (MessageBoxW(owner, info.c_str(), L"Kongdesktop 插件", MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING) != IDYES)
            return {};
        return Commit(op, p) ? p.id : fail();
    } catch (const std::exception&) {
        return fail();
    }
}
} // namespace kongdesktop::shell::plugins
