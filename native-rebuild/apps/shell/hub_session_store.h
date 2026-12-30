#pragma once
#include <filesystem>
#include <string>
#include <string_view>

namespace kongdesktop::shell {
std::string LoadHubSession(const std::filesystem::path& folder);
bool SaveHubSession(const std::filesystem::path& folder, std::string_view token);
bool ClearHubSession(const std::filesystem::path& folder);
} // namespace kongdesktop::shell
