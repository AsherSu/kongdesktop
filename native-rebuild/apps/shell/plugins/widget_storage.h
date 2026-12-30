#pragma once
#include "vendor/nlohmann/json.hpp"
#include <windows.h>
#include <algorithm>
#include <chrono>
#include <mutex>
#include <optional>
#include <string>
#include <vector>

namespace kongdesktop::shell::plugins {
inline std::optional<std::string> StorageReading() {
    struct Cache {
        std::mutex mutex;
        ULONGLONG sampledAt = 0;
        bool sampled = false;
        std::optional<std::string> value;
    };
    static Cache cache;
    std::lock_guard lock(cache.mutex);
    const auto now = GetTickCount64();
    if (cache.sampled && now - cache.sampledAt < 15000)
        return cache.value;
    cache.sampled = true;
    cache.sampledAt = now;

    const auto drives = GetLogicalDrives();
    if (!drives) {
        cache.value.reset();
        return {};
    }

    wchar_t windowsPath[MAX_PATH]{}, systemRoot[MAX_PATH]{};
    std::string systemDrive;
    if (GetWindowsDirectoryW(windowsPath, MAX_PATH) && GetVolumePathNameW(windowsPath, systemRoot, MAX_PATH) &&
        systemRoot[0] && systemRoot[1] == L':') {
        systemDrive = std::string(1, static_cast<char>(systemRoot[0])) + ":";
    }

    struct Volume {
        std::string name;
        unsigned long long total;
        unsigned long long free;
        unsigned long long available;
    };
    std::vector<Volume> volumes;
    for (unsigned index = 0; index < 26; ++index) {
        if (!(drives & (1u << index)))
            continue;
        wchar_t root[] = {static_cast<wchar_t>(L'A' + index), L':', L'\\', L'\0'};
        if (GetDriveTypeW(root) != DRIVE_FIXED)
            continue;
        ULARGE_INTEGER available{}, total{}, free{};
        if (!GetDiskFreeSpaceExW(root, &available, &total, &free) || !total.QuadPart)
            continue;
        volumes.push_back(
            {std::string(1, static_cast<char>(root[0])) + ":", total.QuadPart, free.QuadPart, available.QuadPart});
    }
    if (volumes.empty()) {
        cache.value.reset();
        return {};
    }
    std::stable_sort(volumes.begin(), volumes.end(),
                     [&](const Volume& a, const Volume& b) { return a.name == systemDrive && b.name != systemDrive; });

    nlohmann::json result = nlohmann::json::array();
    for (const auto& volume : volumes) {
        result.push_back({{"name", volume.name},
                          {"totalBytes", volume.total},
                          {"freeBytes", volume.free},
                          {"availableBytes", volume.available}});
    }
    cache.value = result.dump();
    return cache.value;
}
} // namespace kongdesktop::shell::plugins
