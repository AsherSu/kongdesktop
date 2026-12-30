#include "widget_docker.h"
#include "vendor/nlohmann/json.hpp"
#include <windows.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <future>
#include <mutex>
#include <sstream>
#include <vector>

namespace kongdesktop::shell::plugins {
namespace {
using Json = nlohmann::json;
struct Handle {
    HANDLE h = nullptr;
    ~Handle() {
        if (h)
            CloseHandle(h);
    }
};
// Never use PATH, the current Docker context, a shell, or widget-supplied arguments.
std::string Run(const std::wstring& args) {
    wchar_t folder[MAX_PATH]{};
    const auto length = GetEnvironmentVariableW(L"ProgramFiles", folder, MAX_PATH);
    if (!length || length >= MAX_PATH)
        throw std::runtime_error("Program Files");
    const auto exe = std::wstring(folder) + L"\\Docker\\Docker\\resources\\bin\\docker.exe";
    auto command = L"\"" + exe + L"\" --host npipe:////./pipe/docker_engine " + args;
    SECURITY_ATTRIBUTES sa{sizeof(sa), nullptr, TRUE};
    Handle input, output, process, thread;
    if (!CreatePipe(&input.h, &output.h, &sa, 0) || !SetHandleInformation(input.h, HANDLE_FLAG_INHERIT, 0))
        throw std::runtime_error("pipe");
    SIZE_T bytes = 0;
    InitializeProcThreadAttributeList(nullptr, 1, 0, &bytes);
    std::vector<unsigned char> buffer(bytes);
    STARTUPINFOEXW start{};
    start.StartupInfo.cb = sizeof(start);
    start.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    start.StartupInfo.hStdOutput = output.h;
    start.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(buffer.data());
    if (!InitializeProcThreadAttributeList(start.lpAttributeList, 1, 0, &bytes))
        throw std::runtime_error("attributes");
    PROCESS_INFORMATION pi{};
    const bool ok =
        UpdateProcThreadAttribute(start.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, &output.h,
                                  sizeof(HANDLE), nullptr, nullptr) &&
        CreateProcessW(exe.c_str(), command.data(), nullptr, nullptr, TRUE,
                       CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT, nullptr, folder, &start.StartupInfo, &pi);
    DeleteProcThreadAttributeList(start.lpAttributeList);
    if (!ok)
        throw std::runtime_error("docker.exe");
    process.h = pi.hProcess;
    thread.h = pi.hThread;
    const auto end = GetTickCount64() + 6500;
    std::string result;
    while (GetTickCount64() < end && result.size() < 1024 * 1024) {
        const bool done = WaitForSingleObject(process.h, 0) == WAIT_OBJECT_0;
        DWORD available = 0;
        if (!PeekNamedPipe(input.h, nullptr, 0, nullptr, &available, nullptr))
            break;
        if (available) {
            char chunk[8192];
            DWORD n = 0;
            if (!ReadFile(input.h, chunk, std::min<DWORD>(available, sizeof(chunk)), &n, nullptr) || !n)
                break;
            result.append(chunk, n);
        } else if (done) {
            DWORD code = 1;
            if (GetExitCodeProcess(process.h, &code) && !code)
                return result;
            throw std::runtime_error("engine");
        } else
            WaitForSingleObject(process.h, 15);
    }
    TerminateProcess(process.h, 1);
    throw std::runtime_error("timeout");
}
std::vector<std::string> Split(const std::string& text, char sep) {
    std::istringstream in(text);
    std::vector<std::string> result;
    for (std::string s; std::getline(in, s, sep);) {
        if (!s.empty() && s.back() == '\r')
            s.pop_back();
        if (sep != '\n' || !s.empty())
            result.push_back(s);
    }
    return result;
}
std::string Sample() {
    const auto ids = Split(Run(L"ps -aq --no-trunc"), '\n');
    Json rows = Json::array();
    size_t running = 0;
    for (size_t first = 0; first < ids.size(); first += 128) {
        std::wstring args =
            LR"(container inspect --format "{{.Id}}|{{.Name}}|{{.State.Status}}|{{.Config.Image}}|{{.State.StartedAt}}|{{.State.FinishedAt}}|{{.RestartCount}}|{{.State.ExitCode}}|{{range $p,$bindings := .HostConfig.PortBindings}}{{range $bindings}}{{.HostPort}}->{{$p}},{{end}}{{end}}|")";
        for (size_t i = first; i < std::min(ids.size(), first + 128); ++i) {
            const auto& id = ids[i];
            if (id.size() != 64 || id.find_first_not_of("0123456789abcdef") != std::string::npos)
                throw std::runtime_error("id");
            args += L" " + std::wstring(id.begin(), id.end());
        }
        for (const auto& line : Split(Run(args), '\n')) {
            auto v = Split(line, '|');
            if (v.size() != 9)
                continue;
            if (!v[8].empty())
                v[8].pop_back();
            const bool up = v[2] == "running";
            if (up)
                ++running;
            rows.push_back({v[0].substr(0, 12), v[1].substr(1, 80), v[2], v[3].substr(0, 120), up ? v[4] : v[5], v[6],
                            v[7], v[8].substr(0, 100), nullptr, nullptr});
        }
    }
    if (rows.size() != ids.size())
        throw std::runtime_error("incomplete");
    std::stable_partition(rows.begin(), rows.end(), [](const Json& row) { return row[2] == "running"; });
    if (running) {
        try {
            for (const auto& line :
                 Split(Run(LR"(stats --no-stream --format "{{.ID}}|{{.CPUPerc}}|{{.MemUsage}}")"), '\n')) {
                auto v = Split(line, '|');
                if (v.size() != 3)
                    continue;
                const auto mem = v[2].substr(0, v[2].find(' '));
                size_t n = 0;
                double mib = std::stod(mem, &n);
                const auto unit = mem.substr(n);
                if (unit == "GiB")
                    mib *= 1024;
                else if (unit == "KiB")
                    mib /= 1024;
                else if (unit == "B")
                    mib /= 1048576;
                else if (unit != "MiB")
                    continue;
                for (auto& row : rows)
                    if (row[0] == v[0] && row[2] == "running") {
                        row[8] = std::stod(v[1]);
                        row[9] = mib;
                        break;
                    }
            }
        } catch (const std::exception&) { /* keep metadata if the statistics endpoint is unavailable */
        }
    }
    Json snapshot = {
        {"total", ids.size()}, {"running", running}, {"time", std::time(nullptr)}, {"rows", Json::array()}};
    size_t budget = 48000;
    for (auto& row : rows) {
        const auto size = row.dump().size() + 1;
        if (size > budget)
            break;
        budget -= size;
        snapshot["rows"].push_back(std::move(row));
    }
    return snapshot.dump();
}
} // namespace
std::string DockerReading() {
    static std::mutex mutex;
    static std::future<std::string> pending;
    static std::string cached = "loading";
    static ULONGLONG next = 0;
    std::lock_guard lock(mutex);
    if (pending.valid() && pending.wait_for(std::chrono::seconds(0)) == std::future_status::ready) {
        try {
            cached = pending.get();
        } catch (...) {
            cached = "offline";
        }
    }
    if (!pending.valid() && GetTickCount64() >= next) {
        next = GetTickCount64() + 10000;
        try {
            pending = std::async(std::launch::async, Sample);
        } catch (...) {
            cached = "offline";
        }
    }
    return cached;
}
} // namespace kongdesktop::shell::plugins
