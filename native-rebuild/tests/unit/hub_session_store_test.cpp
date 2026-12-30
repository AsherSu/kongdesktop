#include "apps/shell/hub_session_store.h"
#include <windows.h>
#include <fstream>
#include <iostream>
#include <iterator>

int main() {
    using namespace kongdesktop::shell;
    namespace fs = std::filesystem;
    const auto folder = fs::temp_directory_path() / (L"kong-hub-session-" + std::to_wstring(GetCurrentProcessId()));
    if (!fs::create_directory(folder))
        return 1;
    const auto file = folder / L"hub-session.dat";
    const std::string first = "test-session-1234567890";
    if (!LoadHubSession(folder).empty() || !SaveHubSession(folder, first) || LoadHubSession(folder) != first)
        return 2;
    {
        std::ifstream input(file, std::ios::binary);
        const std::string bytes(std::istreambuf_iterator<char>{input}, {});
        if (bytes.empty() || bytes.find(first) != std::string::npos)
            return 3;
    }
    if (SaveHubSession(folder, "bad\nvalue") || SaveHubSession(folder, std::string(513, 'a')) ||
        LoadHubSession(folder) != first)
        return 4;
    if (!SaveHubSession(folder, "replacement") || LoadHubSession(folder) != "replacement")
        return 5;
    std::ofstream(file, std::ios::binary) << "invalid";
    if (!LoadHubSession(folder).empty())
        return 6;
    if (!ClearHubSession(folder) || fs::exists(file) || !ClearHubSession(folder))
        return 7;
    if (!fs::remove(folder))
        return 8;
    std::cout << "PASS encrypted hub session storage\n";
    return 0;
}
