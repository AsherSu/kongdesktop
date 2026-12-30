#include "apps/shell/hub_session_store.h"
#include <windows.h>
#include <wincrypt.h>
#include <fstream>
#include <vector>

namespace kongdesktop::shell {
namespace {
constexpr wchar_t fileName[] = L"hub-session.dat";
// Development and release builds must not exchange refresh tokens.
BYTE context[] = "Kongdesktop.Hub.Session.v1:" KONGDESKTOP_HUB_API_ORIGIN;
DATA_BLOB entropy{sizeof(context), context};

bool ValidToken(std::string_view token) {
    return !token.empty() && token.size() <= 512 &&
           token.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._~+/=-") ==
               token.npos;
}

struct ProtectedBuffer {
    DATA_BLOB value{};
    ~ProtectedBuffer() {
        if (value.pbData) {
            SecureZeroMemory(value.pbData, value.cbData);
            LocalFree(value.pbData);
        }
    }
};
} // namespace

std::string LoadHubSession(const std::filesystem::path& folder) {
    if (!folder.is_absolute())
        return {};
    std::ifstream input(folder / fileName, std::ios::binary | std::ios::ate);
    const auto size = input.tellg();
    if (size <= 0 || size > 8192)
        return {};
    std::vector<BYTE> bytes(static_cast<std::size_t>(size));
    input.seekg(0);
    if (!input.read(reinterpret_cast<char*>(bytes.data()), size))
        return {};
    DATA_BLOB encrypted{static_cast<DWORD>(bytes.size()), bytes.data()};
    ProtectedBuffer plain;
    if (!CryptUnprotectData(&encrypted, nullptr, &entropy, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &plain.value))
        return {};
    const std::string_view token(reinterpret_cast<const char*>(plain.value.pbData), plain.value.cbData);
    return ValidToken(token) ? std::string(token) : std::string{};
}

bool SaveHubSession(const std::filesystem::path& folder, std::string_view token) {
    if (!folder.is_absolute() || !ValidToken(token))
        return false;
    DATA_BLOB source{static_cast<DWORD>(token.size()), reinterpret_cast<BYTE*>(const_cast<char*>(token.data()))};
    ProtectedBuffer encrypted;
    if (!CryptProtectData(&source, L"Kongdesktop Hub", &entropy, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN,
                          &encrypted.value))
        return false;
    const auto file = folder / fileName;
    const auto temp = file.wstring() + L"." + std::to_wstring(GetCurrentProcessId()) + L".tmp";
    HANDLE handle = CreateFileW(temp.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (handle == INVALID_HANDLE_VALUE)
        return false;
    DWORD written = 0;
    const bool ok = WriteFile(handle, encrypted.value.pbData, encrypted.value.cbData, &written, nullptr) &&
                    written == encrypted.value.cbData && FlushFileBuffers(handle);
    CloseHandle(handle);
    if (ok && MoveFileExW(temp.c_str(), file.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
        return true;
    DeleteFileW(temp.c_str());
    return false;
}

bool ClearHubSession(const std::filesystem::path& folder) {
    return folder.is_absolute() && (DeleteFileW((folder / fileName).c_str()) || GetLastError() == ERROR_FILE_NOT_FOUND);
}
} // namespace kongdesktop::shell
