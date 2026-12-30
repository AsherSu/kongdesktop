#pragma once
#include <filesystem>
#include <string>
#include <windows.h>

namespace kongdesktop::shell {
struct DesktopBackup {
    std::filesystem::path archive;
    bool restore = false;
    std::string settings;

    bool Pick(HWND owner);
    void Run(const std::filesystem::path& data, const std::filesystem::path& wallpapers);
};
} // namespace kongdesktop::shell
