#include "widget_gpu_resources.h"
#include "core/gpu/compiler_protocol.h"
#include <windows.h>
#include <filesystem>
namespace kongdesktop::platform::windows {
namespace {
struct Handle {
    HANDLE value;
    ~Handle() {
        if (value)
            CloseHandle(value);
    }
};
struct Mapping {
    gpu::Batch* data;
    ~Mapping() {
        if (data)
            UnmapViewOfFile(data);
    }
};
bool RunCompiler(HANDLE mapping) {
    wchar_t path[32768];
    const auto n = GetModuleFileNameW(nullptr, path, 32768);
    if (!n || n >= 32768)
        return false;
    const auto exe = std::filesystem::path(path).parent_path() / L"KongGpuCompiler.exe";
    std::wstring line = L"KongGpuCompiler.exe " + std::to_wstring(reinterpret_cast<uintptr_t>(mapping));
    Handle job{CreateJobObjectW(nullptr, nullptr)};
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags =
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    limits.BasicLimitInformation.ActiveProcessLimit = 1;
    limits.ProcessMemoryLimit = 128u << 20;
    if (!job.value || !SetInformationJobObject(job.value, JobObjectExtendedLimitInformation, &limits, sizeof limits))
        return false;
    STARTUPINFOEXW si{};
    si.StartupInfo.cb = sizeof si;
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(nullptr, 1, 0, &size);
    std::vector<unsigned char> attributes(size);
    si.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attributes.data());
    if (!InitializeProcThreadAttributeList(si.lpAttributeList, 1, 0, &size))
        return false;
    PROCESS_INFORMATION pi{};
    const bool started = UpdateProcThreadAttribute(si.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, &mapping,
                                                   sizeof(mapping), nullptr, nullptr) &&
                         CreateProcessW(exe.c_str(), line.data(), nullptr, nullptr, TRUE,
                                        CREATE_NO_WINDOW | CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT, nullptr,
                                        nullptr, &si.StartupInfo, &pi);
    DeleteProcThreadAttributeList(si.lpAttributeList);
    if (!started)
        return false;
    Handle process{pi.hProcess}, thread{pi.hThread};
    if (!AssignProcessToJobObject(job.value, process.value) || ResumeThread(thread.value) == DWORD(-1) ||
        WaitForSingleObject(process.value, 3000) != WAIT_OBJECT_0) {
        TerminateProcess(process.value, 1);
        return false;
    }
    DWORD exitCode = 1;
    return GetExitCodeProcess(process.value, &exitCode) && exitCode == 0;
}
} // namespace
bool GpuResources::Compile() {
    std::call_once(compiled, [this] {
        SECURITY_ATTRIBUTES sa{sizeof(sa), nullptr, TRUE};
        Handle handle{CreateFileMappingW(INVALID_HANDLE_VALUE, &sa, PAGE_READWRITE, 0, sizeof(gpu::Batch), nullptr)};
        if (!handle.value || programs.empty() || programs.size() > 8)
            return;
        Mapping view{
            static_cast<gpu::Batch*>(MapViewOfFile(handle.value, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(gpu::Batch)))};
        if (!view.data)
            return;
        view.data->count = static_cast<unsigned>(programs.size());
        for (size_t i = 0; i < programs.size(); ++i) {
            const auto& text = programs[i]->source;
            auto& p = view.data->programs[i];
            if (text.size() > sizeof p.source)
                return;
            p.length = static_cast<unsigned>(text.size());
            memcpy(p.source, text.data(), text.size());
        }
        if (!RunCompiler(handle.value))
            return;
        for (size_t i = 0; i < programs.size(); ++i) {
            const auto& p = view.data->programs[i];
            if (!p.vsBytes || p.vsBytes > sizeof p.vs || !p.psBytes || p.psBytes > sizeof p.ps)
                return;
            programs[i]->vs.assign(p.vs, p.vs + p.vsBytes);
            programs[i]->ps.assign(p.ps, p.ps + p.psBytes);
        }
        ready = true;
    });
    return ready;
}
} // namespace kongdesktop::platform::windows
