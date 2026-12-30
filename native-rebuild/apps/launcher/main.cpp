#include <windows.h>
#include <filesystem>
#include <string>

// 兼容旧快捷方式。始终启动同目录下的 Shell，由它统一处理单实例和启动参数。
int WINAPI WinMain(HINSTANCE, HINSTANCE, LPSTR, int) {
    wchar_t path[32768]{};
    const DWORD length = GetModuleFileNameW(nullptr, path, 32768);
    if (!length || length == 32768)
        return 1;
    const auto directory = std::filesystem::path(path).parent_path();
    const auto shell = directory / L"KongdesktopShell.exe";
    // 显式指定可执行文件，保留 Windows 原有的引号和参数边界。
    std::wstring command = GetCommandLineW();
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION child{};
    if (!CreateProcessW(shell.c_str(), command.data(), nullptr, nullptr, FALSE, 0, nullptr, directory.c_str(), &startup,
                        &child))
        return 1;
    CloseHandle(child.hThread);
    CloseHandle(child.hProcess);
    return 0;
}
