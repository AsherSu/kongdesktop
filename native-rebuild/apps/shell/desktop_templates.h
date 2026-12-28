#pragma once
#include <utility>
#include <filesystem>
#include <functional>
#include <map>
#include <optional>
#include <string>
#include <string_view>
#include <windows.h>

namespace kongdesktop::shell {
struct DesktopApplicationOptions;

class DesktopTemplates {
  public:
    using WallpaperReader = std::function<std::optional<std::wstring>(const RECT &, bool *)>;
    explicit DesktopTemplates(const DesktopApplicationOptions &, WallpaperReader verificationWallpaper = {});
    // A selected package is applied after all session writers have stopped.
    std::optional<std::wstring> Handle(std::wstring_view, HWND owner);
    std::string pending;
    std::string Apply(const std::string &id);
    std::wstring State(std::string notice = {}, bool reopen = false, std::string createdId = {}) const;
    // Used by the native command handler and by isolated round-trip tests.
    std::string Save(std::string name, bool todos, std::string cover = {}, bool systemWallpaper = true);
    std::string Import(const std::filesystem::path &source);
    void Export(const std::string &id, const std::filesystem::path &target) const;
    // Read a validated local template package for the creator upload flow.
    std::string ReadPackage(const std::string &id) const;

  private:
    void EnsureActivity() const;
    std::string Capture(std::string name, bool todos, std::string cover, bool systemWallpaper, bool includePlugins);
    WallpaperReader readWallpaper_;
    std::filesystem::path Package(const std::string &id) const;
    std::filesystem::path root_, wallpaper_;
    std::map<std::string, std::filesystem::path> slots_;
    mutable std::map<std::string, std::string> thumbnails_;
    mutable bool activityChecked_ = false;
};
} // namespace kongdesktop::shell
