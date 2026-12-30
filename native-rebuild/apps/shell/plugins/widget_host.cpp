#include <filesystem>
#include <cstdio>
#include <cstring>
#include "apps/shell/plugins/widget_host.h"
#include "plugin_runtime_log.h"
#include "widget_contract.h"
#include "widget_scene.h"
#include "widget_patch_wire.h"
#include "widget_state.h"
#include "widget_media.h"
#include "widget_web_scene.h"
#include "widget_game.h"
#include "widget_docker.h"
#include <windowsx.h>
#include <deque>
#include <cmath>
#include "platform/windows/text_util.h"
#include "platform/windows/widget_ui/native_widget_window.h"
#include "vendor/nlohmann/json.hpp"
#include <userenv.h>
#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <chrono>
#include <filesystem>
#include <mutex>
#include <thread>
#include <map>
#include <psapi.h>

namespace kongdesktop::shell::plugins {
namespace {
using Json = nlohmann::json;
using namespace platform::windows;
struct Handle {
    HANDLE value = nullptr;
    Handle() = default;
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
    ~Handle() {
        Close();
    }
    void Close() {
        if (value)
            CloseHandle(value);
        value = nullptr;
    }
};
// Use a per-worker, interruptible timer instead of changing the system timer resolution.
// The condition variable remains the fallback for idle workers and older Windows builds.
using FrameClock = std::chrono::steady_clock;
struct FrameWake {
    std::condition_variable cv;
    Handle input, timer;
    FrameWake() {
        input.value = CreateEventW(nullptr, FALSE, FALSE, nullptr);
        if (input.value)
            timer.value = CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                                                 TIMER_MODIFY_STATE | SYNCHRONIZE);
    }
    void notify_one() {
        if (timer.value)
            SetEvent(input.value);
        cv.notify_one();
    }
    template <class Ready> void wait(std::unique_lock<std::mutex>& lock, Ready ready) {
        cv.wait(lock, ready);
    }
    template <class Ready>
    void until(std::unique_lock<std::mutex>& lock, FrameClock::time_point deadline, Ready ready) {
        while (!ready()) {
            const auto left = deadline - FrameClock::now();
            if (left <= FrameClock::duration::zero())
                return;
            LARGE_INTEGER due{};
            due.QuadPart =
                -std::max<int64_t>(1, std::chrono::duration_cast<std::chrono::nanoseconds>(left).count() / 100);
            if (!timer.value || !SetWaitableTimer(timer.value, &due, 0, nullptr, nullptr, FALSE)) {
                cv.wait_until(lock, deadline, ready);
                return;
            }
            HANDLE events[] = {input.value, timer.value};
            lock.unlock();
            const auto status = WaitForMultipleObjects(2, events, FALSE, INFINITE);
            lock.lock();
            if (status == WAIT_FAILED)
                throw std::runtime_error("widget timer wait failed");
        }
    }
};
struct Attributes {
    SECURITY_CAPABILITIES capabilities{};
    std::vector<unsigned char> buffer;
    LPPROC_THREAD_ATTRIBUTE_LIST list = nullptr;
    ~Attributes() {
        if (list)
            DeleteProcThreadAttributeList(list);
        if (capabilities.AppContainerSid)
            FreeSid(capabilities.AppContainerSid);
    }
    bool Init(HANDLE (&handles)[2]) {
        constexpr auto name = L"kongdesktop.widgethost";
        auto status = CreateAppContainerProfile(name, L"Kongdesktop Widget Host", L"Restricted widget scripts", nullptr,
                                                0, &capabilities.AppContainerSid);
        if (status == HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS))
            status = DeriveAppContainerSidFromAppContainerName(name, &capabilities.AppContainerSid);
        if (FAILED(status))
            return false;
        SIZE_T bytes = 0;
        InitializeProcThreadAttributeList(nullptr, 2, 0, &bytes);
        buffer.resize(bytes);
        auto raw = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(buffer.data());
        if (!InitializeProcThreadAttributeList(raw, 2, 0, &bytes))
            return false;
        list = raw;
        return UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handles, sizeof(handles), nullptr,
                                         nullptr) &&
               UpdateProcThreadAttribute(list, 0, PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &capabilities,
                                         sizeof(capabilities), nullptr, nullptr);
    }
};
struct Child {
    Handle job, writer, reader, process;
    uint64_t requests = 0, ipcBytes = 0;
    bool binary = false;
    PatchWire wire;
    uint64_t rawBytes = 0, packets = 0;
    PTP_TIMER watchdog = nullptr;
    ~Child() {
        if (watchdog) {
            Disarm();
            CloseThreadpoolTimer(watchdog);
        }
    }
    static void CALLBACK Timeout(PTP_CALLBACK_INSTANCE, void* context, PTP_TIMER) {
        auto& child = *static_cast<Child*>(context);
        TerminateProcess(child.process.value, ERROR_TIMEOUT);
    }
    void Arm() {
        // Bound blocked pipe I/O even if a runtime failure evades QuickJS's instruction checks.
        LARGE_INTEGER ticks{};
        ticks.QuadPart = -30000000LL;
        FILETIME due{ticks.LowPart, static_cast<DWORD>(ticks.HighPart)};
        SetThreadpoolTimer(watchdog, &due, 0, 0);
    }
    void Disarm() {
        SetThreadpoolTimer(watchdog, nullptr, 0, 0);
        WaitForThreadpoolTimerCallbacks(watchdog, TRUE);
    }
    bool Start(bool captureConsole = false) {
        std::wstring file(32768, L'\0');
        const DWORD length = GetModuleFileNameW(nullptr, file.data(), static_cast<DWORD>(file.size()));
        if (!length || length >= file.size())
            return false;
        file.resize(length);
        auto exe = std::filesystem::path(file).parent_path() / L"KongPluginHost.exe";
        SECURITY_ATTRIBUTES security{sizeof(security), nullptr, TRUE};
        Handle input, output;
        if (!CreatePipe(&input.value, &writer.value, &security, 0) ||
            !CreatePipe(&reader.value, &output.value, &security, 0) ||
            !SetHandleInformation(writer.value, HANDLE_FLAG_INHERIT, 0) ||
            !SetHandleInformation(reader.value, HANDLE_FLAG_INHERIT, 0))
            return false;
        job.value = CreateJobObjectW(nullptr, nullptr);
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
        limits.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.ProcessMemoryLimit = 96 * 1024 * 1024;
        if (!job.value ||
            !SetInformationJobObject(job.value, JobObjectExtendedLimitInformation, &limits, sizeof(limits)))
            return false;
        HANDLE inherited[] = {input.value, output.value};
        Attributes attributes;
        if (!attributes.Init(inherited))
            return false;
        STARTUPINFOEXW startup{};
        startup.StartupInfo.cb = sizeof(startup);
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = input.value;
        startup.StartupInfo.hStdOutput = output.value;
        startup.StartupInfo.hStdError = output.value;
        startup.lpAttributeList = attributes.list;
        PROCESS_INFORMATION pi{};
        // No inherited tokens/configuration via environment, network capabilities or shell.
        wchar_t systemRoot[MAX_PATH]{};
        const auto n = GetWindowsDirectoryW(systemRoot, MAX_PATH);
        if (!n || n >= MAX_PATH)
            return false;
        auto environment = std::wstring(L"SystemRoot=") + systemRoot + L'\0';
        for (const auto key : {L"LOCALAPPDATA", L"USERPROFILE", L"APPDATA", L"TEMP", L"TMP"}) {
            std::wstring value(32768, L'\0');
            const auto len = GetEnvironmentVariableW(key, value.data(), static_cast<DWORD>(value.size()));
            if (len && len < value.size())
                environment += std::wstring(key) + L"=" + value.substr(0, len) + L'\0';
        }
        wchar_t command[] = L"KongPluginHost.exe --console";
        if (!CreateProcessW(exe.c_str(), captureConsole ? command : nullptr, nullptr, nullptr, TRUE,
                            EXTENDED_STARTUPINFO_PRESENT | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT |
                                CREATE_SUSPENDED,
                            environment.data(), systemRoot, &startup.StartupInfo, &pi))
            return false;
        process.value = pi.hProcess;
        watchdog = CreateThreadpoolTimer(Timeout, this, nullptr);
        Handle thread;
        thread.value = pi.hThread;
        if (!watchdog || !AssignProcessToJobObject(job.value, process.value) ||
            ResumeThread(thread.value) == DWORD(-1)) {
            TerminateProcess(process.value, 1);
            return false;
        }
        return true;
    }
    void Write(std::string line) {
        line += '\n';
        DWORD written = 0;
        if (!WriteFile(writer.value, line.data(), static_cast<DWORD>(line.size()), &written, nullptr) ||
            written != line.size())
            throw std::runtime_error("plugin write failed");
    }
    std::string Read(size_t limit = 61440) {
        char bytes[4096];
        std::string result;
        bool retried = false;
        while (result.size() < limit) {
            DWORD n = 0;
            if (!ReadFile(reader.value, bytes, sizeof(bytes), &n, nullptr) || !n)
                break;
            result.append(bytes, n);
            if (binary) {
                size_t start = 0;
                if (result[0] == '@') {
                    const auto tab = result.find('\t');
                    if (tab == std::string::npos && result.size() <= 14336)
                        continue;
                    if (tab > 14336)
                        throw std::runtime_error("invalid console prefix");
                    start = tab + 1;
                }
                const auto packet = std::string_view(result).substr(start);
                // stderr shares the pipe. Preserve only the explicit console prefix if
                // the worker exits with a diagnostic instead of a binary response.
                if (packet.size() >= 4 && packet.substr(0, 4) != "KGP1") {
                    if (start) {
                        result.resize(start);
                        return result;
                    }
                    throw std::runtime_error("missing binary widget response");
                }
                if (packet.size() < PatchWire::Header || packet.size() < PatchWire::Size(packet))
                    continue;
                std::string body;
                try {
                    body = wire.Decode(packet);
                } catch (const PatchWire::MissingBase&) {
                    if (retried)
                        throw;
                    retried = true;
                    ipcBytes += packet.size() + 13;
                    result.resize(start);
                    Write("repeat-patch");
                    continue;
                }
                ipcBytes += result.size();
                rawBytes += body.size();
                ++packets;
                result.resize(start);
                result += body;
                return result;
            }
            if (result.back() == '\n')
                return result;
        }
        throw std::runtime_error("plugin frame failed");
    }
    void Load(const Package& package) {
        static const Json local = Json::parse(WidgetContract);
        wchar_t option[8]{};
        const bool negotiate =
            (GetEnvironmentVariableW(L"KONG_WIDGET_PATCH_WIRE", option, 8) != 1 || option[0] != L'0') &&
            package.slot != "island.circle@1";
        Write(Json{{"patchWire", negotiate ? 1 : 0},
                   {"hello", local.at("protocol")},
                   {"apiVersion", local.at("apiVersion")},
                   {"renderer", local.at("renderer")},
                   {"allowed", package.Allowed()}}
                  .dump());
        const auto runtime = Json::parse(Read());
        if (runtime.at("renderer") != local.at("renderer") || runtime.at("protocol") != local.at("protocol") ||
            runtime.at("apiVersion") != local.at("apiVersion"))
            throw std::runtime_error("incompatible plugin host");
        binary = negotiate && runtime.value("patchWire", 0) == 1;
        const auto& features = runtime.at("features");
        const auto document = Json::parse(package.bytes);
        const auto& manifest = document.at("manifest");
        if (manifest.contains("requires"))
            for (const auto& feature : manifest.at("requires"))
                if (std::find(features.begin(), features.end(), feature) == features.end())
                    throw std::runtime_error("missing plugin capability");
        Write(package.bytes);
    }
};
struct Op {
    int kind;
    uint32_t color;
    WidgetRect bounds;
    float size, fraction;
    std::wstring label;
    WidgetTextAlign align = WidgetTextAlign::Center;
    WidgetTextWeight weight = WidgetTextWeight::Semibold;
    bool truncate = false, wrap = false;
    unsigned clamp = 0;
    std::optional<WidgetRect> clip = {};
    WidgetLinearGradient gradient = {};
    std::shared_ptr<const WidgetBitmap> image = {};
    std::shared_ptr<const WidgetVectorDrawing> drawing = {};
    std::array<float, 6> transform{1, 0, 0, 1, 0, 0};
    float opacity = 1;
    bool clippedPath = false;
    std::vector<std::array<float, 2>> clipPath;
};
// A group can be reused only if every paint input (including image ownership)
// still matches. Dynamic paths, filters and transforms are explicit boundaries.
bool Stable(const Op& op) {
    return (op.kind == 1 || op.kind == 2 || op.kind == 5) && op.gradient.stops.empty() && !op.clippedPath &&
           op.opacity == 1 && op.transform == std::array<float, 6>{1, 0, 0, 1, 0, 0};
}
bool SamePaint(const Op& a, const Op& b) {
    auto rect = [](WidgetRect x, WidgetRect y) {
        return x.x == y.x && x.y == y.y && x.width == y.width && x.height == y.height;
    };
    return Stable(b) && a.kind == b.kind && a.color == b.color && rect(a.bounds, b.bounds) && a.size == b.size &&
           a.fraction == b.fraction && a.label == b.label && a.align == b.align && a.weight == b.weight &&
           a.wrap == b.wrap && a.truncate == b.truncate && a.clamp == b.clamp && a.image == b.image &&
           a.clip.has_value() == b.clip.has_value() && (!a.clip || rect(*a.clip, *b.clip));
}
struct PaintGroup {
    size_t start = 0, end = 0;
    std::shared_ptr<const void> identity;
};
struct List {
    bool circleExpanded = true;
    std::optional<CircleSummary> circle;
    std::vector<std::array<float, 4>> regions;
    std::array<PaintGroup, 2> groups;
    void Group(const List* previous) {
        size_t slot = 0;
        // Keep a moving label or changing value from invalidating an entire row.
        auto reusable = [&](size_t i) {
            return Stable(ops[i]) && (!previous || i >= previous->ops.size() ||
                                      (Stable(previous->ops[i]) && SamePaint(ops[i], previous->ops[i])));
        };
        for (size_t i = 0; i < ops.size() && slot < groups.size();) {
            if (!reusable(i)) {
                ++i;
                continue;
            }
            const auto start = i;
            bool image = false;
            while (i < ops.size() && reusable(i)) {
                image |= ops[i].kind == 5;
                ++i;
            }
            if (!image && i - start < 2)
                continue;
            auto& group = groups[slot];
            group.start = start;
            group.end = i;
            if (previous && previous->groups[slot].start == start && previous->groups[slot].end == i &&
                std::equal(ops.begin() + start, ops.begin() + i, previous->ops.begin() + start, SamePaint))
                group.identity = previous->groups[slot].identity;
            else
                group.identity = std::make_shared<int>(0);
            ++slot;
        }
    }
    std::vector<Op> ops;
    std::optional<WidgetParticles> particles;
    std::optional<WidgetGpuLayer> gpuLayer;
    std::optional<WebLayer> webLayer;
    std::vector<scene::Hit> hits;
    bool legacy = false;
    uint64_t processed = 0;
};
struct Renderer {
    std::unique_ptr<scene::Worker, decltype(&scene::kong_scene_destroy)> handle{scene::kong_scene_create(),
                                                                                scene::kong_scene_destroy};
    std::shared_ptr<List> previousList;
    std::map<std::string, std::shared_ptr<const WidgetBitmap>> images;
    static int Asset(void* context, const char* path, size_t bytes, uint32_t w, uint32_t h, const uint32_t* data,
                     size_t count) noexcept {
        try {
            auto image = std::make_shared<WidgetBitmap>();
            image->width = w;
            image->height = h;
            image->pixels.assign(data, data + count);
            static_cast<Renderer*>(context)->images.emplace(std::string(path, bytes), std::move(image));
            return 1;
        } catch (...) {
            return 0;
        }
    }
    std::shared_ptr<GpuResources> resources;
    const std::map<std::string, std::string>& webAssets;
    bool webTransparent = false;
    bool emptyAllowed = false;
    explicit Renderer(const Package& package)
        : resources(package.resources), webAssets(package.webAssets), webTransparent(package.webTransparent),
          emptyAllowed(package.slot == "island.circle@1") {
        if (!handle)
            throw std::runtime_error("scene creation failed");
        if (resources) {
            const auto& catalog = resources->catalog;
            if (!scene::kong_scene_gpu(handle.get(), catalog.data(), catalog.size()))
                throw std::runtime_error("invalid GPU catalog");
            if (WidgetGpuPresenter::Requested())
                resources->Compile();
        }
        const auto document = Json::parse(package.bytes);
        if (document.contains("assets")) {
            const auto assets = document.at("assets").dump();
            if (!scene::kong_scene_assets(handle.get(), assets.data(), assets.size(), 1, Asset, this))
                throw std::runtime_error("invalid packaged images");
        }
    }
    unsigned frameRate = 0;
    WidgetRuntimeStats stats;
    void Media(const WidgetMediaReading& reading) {
        scene::kong_scene_external_image(handle.get(), reading.cover ? 1u : 0u);
        if (reading.cover)
            images["media:cover"] = reading.cover;
        else
            images.erase("media:cover");
    }
    std::map<std::string, std::shared_ptr<const WidgetVectorDrawing>> drawings;
    std::shared_ptr<const WidgetVectorDrawing> Drawing(const std::string& raw) {
        const auto old = drawings.find(raw);
        if (old != drawings.end())
            return old->second;
        const auto doc = Json::parse(raw);
        auto drawing = std::make_shared<WidgetVectorDrawing>();
        drawing->width = doc.at("viewBox")[0].get<float>();
        drawing->height = doc.at("viewBox")[1].get<float>();
        for (const auto& value : doc.at("shapes")) {
            WidgetVectorShape shape;
            shape.paths = value.at("paths").get<std::vector<std::vector<float>>>();
            shape.closed = value.at("closed").get<std::vector<bool>>();
            shape.width = value.at("width").get<float>();
            shape.clips = value.at("clips").get<std::vector<std::vector<std::vector<float>>>>();
            if (!value.at("color").is_null())
                shape.rgba =
                    static_cast<uint32_t>(std::stoul(value.at("color").get<std::string>().substr(1), nullptr, 16));
            if (!value.at("gradient").is_null()) {
                const auto& g = value.at("gradient");
                auto& out = shape.gradient;
                out.startX = g.at("start")[0].get<float>();
                out.startY = g.at("start")[1].get<float>();
                out.endX = g.at("end")[0].get<float>();
                out.endY = g.at("end")[1].get<float>();
                out.linear = g.at("linear").get<bool>();
                for (const auto& stop : g.at("stops"))
                    out.stops.push_back({stop.at("offset").get<float>(),
                                         static_cast<uint32_t>(
                                             std::stoul(stop.at("color").get<std::string>().substr(1), nullptr, 16))});
            }
            drawing->shapes.push_back(std::move(shape));
        }
        return drawing;
    }
    std::shared_ptr<List> Sample(std::string_view commit, float w, float h, uint64_t ms, bool& active,
                                 unsigned& dependencies) {
        scene::Frame result{};
        if (!scene::kong_scene_frame(handle.get(), commit.data(), commit.size(), w, h, ms, &result))
            throw std::runtime_error("invalid scene commit");
        if (!result.count && !emptyAllowed)
            throw std::runtime_error("empty scene");
        if (result.count > 128 || result.hitCount > 64)
            throw std::runtime_error("scene limit");
        active = result.active != 0;
        frameRate = result.frameRate;
        stats.commits = result.commits;
        stats.layouts = result.layouts;
        stats.repaints = result.repaints;
        stats.samples = result.samples;
        dependencies = result.dependencies;
        auto list = std::make_shared<List>();
        list->legacy = result.legacy != 0;
        list->ops.reserve(result.count);
        decltype(drawings) nextDrawings;
        for (size_t i = 0; i < result.count; ++i) {
            const auto& op = result.ops[i];
            list->ops.push_back(
                {static_cast<int>(op.kind),
                 op.color,
                 {op.x, op.y, op.w, op.h},
                 op.size,
                 op.fraction,
                 op.kind >= 6 ? std::wstring{} : text::Wide(std::string(op.label, op.bytes)),
                 static_cast<WidgetTextAlign>(op.align),
                 static_cast<WidgetTextWeight>(op.weight),
                 op.truncate != 0,
                 op.wrap != 0,
                 op.clamp,
                 op.clipped ? std::optional<WidgetRect>{{op.clipX, op.clipY, op.clipW, op.clipH}} : std::nullopt});
            auto& target = list->ops.back();
            std::copy(std::begin(op.visual.matrix), std::end(op.visual.matrix), target.transform.begin());
            target.opacity = op.visual.opacity;
            target.clippedPath = op.visual.clip.count != UINT32_MAX;
            if (target.clippedPath) {
                if (op.visual.clip.count > 288)
                    throw std::runtime_error("clip polygon count");
                for (uint32_t j = 0; j < op.visual.clip.count; ++j)
                    target.clipPath.push_back({op.visual.clip.points[j][0], op.visual.clip.points[j][1]});
            }
            if (op.kind == 8) {
                const auto p = Json::parse(op.label, op.label + op.bytes);
                target.image = images.at(p.at("fallbackImage").get<std::string>());
                if (resources && resources->ready) {
                    auto& layer = list->gpuLayer.emplace();
                    layer.target = op.color;
                    layer.bounds = target.bounds;
                    layer.scene = resources->scenes.at(p.at("source").get<std::string>());
                    layer.fps = p.at("fps");
                    layer.pointer = p.at("pointer");
                    size_t k = 0;
                    for (const auto& [key, value] : layer.scene->defaults) {
                        layer.values[k] = p.at("uniforms").value(key, value);
                        if (p.at("transitions").contains(key))
                            layer.seconds[k] = p.at("transitions").at(key).at("durationMs").get<float>() * .001f;
                        ++k;
                    }
                }
            }
            if (op.kind == 9) {
                const auto p = Json::parse(op.label, op.label + op.bytes);
                const auto source = p.at("source").get<std::string>();
                if (webAssets.find(source) == webAssets.end())
                    throw std::runtime_error("missing packaged WebGL entry");
                const auto settings =
                    Json{{"type", "kong.webScene"}, {"fps", p.at("fps")}, {"uniforms", p.at("uniforms")}};
                const auto& input = p.at("input");
                list->webLayer = WebLayer{source,
                                          text::Wide(settings.dump()),
                                          input.at("pointer"),
                                          input.at("wheel"),
                                          input.value("dragHeight", 0),
                                          op.size,
                                          webTransparent};
                target.image = images.at(p.at("fallbackImage").get<std::string>());
            }
            if (op.kind == 7) {
                const auto p = Json::parse(op.label, op.label + op.bytes);
                target.image = images.at(p.at("fallbackImage").get<std::string>());
                list->particles =
                    WidgetParticles{op.color,          p.at("seed"),          p.at("count"), p.at("snowCount"),
                                    p.at("burstId"),   p.at("rotationSpeed"), p.at("yaw"),   p.at("tilt"),
                                    p.at("intensity"), p.at("paused"),        target.bounds, p.at("dragRotate")};
            }
            if (op.kind == 6) {
                const std::string raw(op.label, op.bytes);
                auto drawing = Drawing(raw);
                list->ops.back().drawing = drawing;
                nextDrawings.emplace(raw, std::move(drawing));
            }
            if (op.kind == 5) {
                const auto found = images.find(std::string(op.label, op.bytes));
                if (found == images.end())
                    throw std::runtime_error("missing packaged image");
                list->ops.back().image = found->second;
            }
            const auto& g = op.gradient;
            if (g.count > 8)
                throw std::runtime_error("gradient stop count");
            auto& gradient = list->ops.back().gradient;
            gradient.startX = g.startX;
            gradient.startY = g.startY;
            gradient.endX = g.endX;
            gradient.endY = g.endY;
            gradient.linear = g.linear != 0;
            for (uint32_t j = 0; j < g.count; ++j)
                gradient.stops.push_back({g.stops[j].offset, g.stops[j].rgba});
        }
        drawings = std::move(nextDrawings);
        list->Group(previousList.get());
        previousList = list;
        if (result.hitCount)
            list->hits.assign(result.hits, result.hits + result.hitCount);
        return list;
    }
};
// Keep the default path dependency-free. The optional DLL only receives bounded numeric parameters.
using RenderGeometry = int(__cdecl*)(unsigned, unsigned, unsigned, float, float, unsigned, uint32_t*);
RenderGeometry LoadGeometry() {
    wchar_t option[16]{};
    if (GetEnvironmentVariableW(L"KONG_WIDGET_BACKEND", option, 16) != 5 || std::wstring_view(option) != L"vello")
        return nullptr;
    wchar_t exe[32768]{};
    const auto n = GetModuleFileNameW(nullptr, exe, 32768);
    if (!n || n >= 32768)
        return nullptr;
    const auto dll = std::filesystem::path(exe).parent_path() / L"kong_widget_vello.dll";
    if (GetFileAttributesW(dll.c_str()) & FILE_ATTRIBUTE_REPARSE_POINT)
        return nullptr;
    const auto module =
        LoadLibraryExW(dll.c_str(), nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!module)
        return nullptr;
    const auto address = GetProcAddress(module, "kong_vello_geometry");
    RenderGeometry fn = nullptr;
    static_assert(sizeof(fn) == sizeof(address));
    std::memcpy(&fn, &address, sizeof(fn));
    return fn;
}
bool GpuGeometry(WidgetCanvas& c, const Op& op) {
    static const auto render = LoadGeometry();
    if (!render || !op.gradient.stops.empty() || (op.kind != 1 && op.kind != 3 && op.kind != 4))
        return false;
    const auto& r = op.bounds;
    const auto scale = static_cast<float>(c.WidgetDpi()) / 96.f;
    const auto width = static_cast<unsigned>(std::ceil(r.width * scale)),
               height = static_cast<unsigned>(std::ceil(r.height * scale));
    if (!width || !height || width > 1024 || height > 1024)
        return false;
    auto image = std::make_shared<WidgetBitmap>();
    image->width = width;
    image->height = height;
    image->pixels.resize(static_cast<size_t>(width) * height);
    if (!render(static_cast<unsigned>(op.kind), width, height, op.size * scale, op.fraction, op.color,
                image->pixels.data()))
        return false;
    if (!c.PackagedImage(image, r, 2, 1.f, 0.f))
        return false;
    static const bool reported = []() {
        std::fputs("KONG_VELLO_DRAW\n", stderr);
        return true;
    }();
    (void)reported;
    return true;
}
void Replay(WidgetCanvas& c, const Op& op, std::vector<LabelLayout>* labels) {
    const auto& r = op.bounds;
    if (op.kind == 2) {
        const float size = !op.wrap && r.height > 0 ? std::min(r.height, op.size) : op.size;
        const auto metrics =
            c.TextBlock(op.label, r, size, op.color, op.weight, op.align, op.truncate, op.wrap, op.clamp);
        if (labels && !op.label.empty())
            labels->push_back({op.label, r, metrics, op.align, op.weight, size, op.clip});
        return;
    }
    if (r.width <= 0 || r.height <= 0)
        return;
    const float shortSide = std::min(r.width, r.height), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if ((op.kind == 7 || op.kind == 8) && !c.DrawGpuLayer(r))
        c.PackagedImage(op.image, r, 2, 1, 0);
    if (op.kind == 9)
        c.PackagedImage(op.image, r, 2, 1, op.size);
    if (!c.Gpu() && GpuGeometry(c, op)) {
        const auto inner = shortSide / 2 - op.size;
        if (op.kind == 3 && inner > 0)
            c.Text(op.label, r, std::min(24.f, inner * .65f), 0xffffff, 1, true, WidgetTextAlign::Center);
        return;
    }
    if (op.kind == 6)
        c.Vector(op.drawing, r);
    if (op.kind == 5)
        c.PackagedImage(op.image, r, op.color, op.fraction, op.size);
    if (op.kind == 1) {
        if (op.gradient.stops.empty())
            c.Rounded(r, std::min(shortSide / 2, op.size), op.color);
        else
            c.LinearGradient(r, op.size, op.gradient);
    }
    if (op.kind == 3) {
        const float outer = shortSide / 2, inner = std::max(0.f, outer - op.size);
        c.AnnularSector(x, y, inner, outer, 0, 360, op.color, .18f);
        if (op.fraction > 0)
            c.AnnularSector(x, y, inner, outer, 0, 360 * op.fraction, op.color);
        if (inner > 0)
            c.Text(op.label, r, std::min(24.f, inner * .65f), 0xffffff, 1, true, WidgetTextAlign::Center);
    }
    if (op.kind == 4) {
        const float h = std::min(r.height, op.size);
        c.Rounded({r.x, y - h / 2, r.width, h}, h / 2, op.color, .18f);
        if (op.fraction > 0)
            c.Rounded({r.x, y - h / 2, r.width * op.fraction, h}, h / 2, op.color);
    }
}
} // namespace
struct WidgetHost::State {
    HWND window;
    Package package;
    WidgetWebScene web;
    unsigned instance = 0;
    void Log(const char* event, const char* level = "info", unsigned mask = 0) const noexcept {
        PluginRuntimeLog::Current().Record(package, instance, event, level, mask);
    }
    std::string ReadFrame() {
        // The restricted worker optionally prefixes one response with a JSON
        // array and a tab. Never interpret plugin text as a host event or frame.
        auto reply = child.Read(61440 + 14336);
        if (!reply.empty() && reply.front() == '@') {
            const auto end = reply.find('\t');
            if (end > 14336)
                throw std::runtime_error("invalid console header");
            const auto batch = Json::parse(reply.begin() + 1, reply.begin() + end, nullptr, false);
            if (batch.is_array() && batch.size() <= 8)
                for (const auto& row : batch) {
                    if (row.is_array() && row.size() == 2 && row[0].is_string() && row[1].is_string())
                        PluginRuntimeLog::Current().Console(package, instance, row[0].get_ref<const std::string&>(),
                                                            row[1].get<std::string>());
                }
            reply.erase(0, end + 1);
        }
        if (reply.size() > 61440)
            throw std::runtime_error("oversized reply");
        return reply;
    }
    Child child;
    std::thread worker;
    std::mutex mutex;
    FrameWake cv;
    bool dirty = true, visible = true, stopping = false, resume = false, warmPending = false;
    struct Action {
        const char* name;
        uint32_t target, focus;
        const char* key;
        float delta;
        uint64_t serial;
    };
    GameControls controls;
    GameTone synth;
    uint64_t submitted = 0;
    uint32_t focus = 0;
    bool focusRing = false;
    std::deque<Action> actions;
    std::optional<uint32_t> hover;
    struct Cursor {
        float x, y;
        bool showCloseButton;
    };
    std::optional<Cursor> cursor; // UI thread only
    uint32_t pressed = 0;
    // Independent of the pressed node: leaving a small button cancels its
    // click, but the same capture can still turn into a window move.
    struct DragCandidate {
        POINT origin;
        int dx, dy;
        bool Reached(POINT p) const {
            return std::abs(p.x - origin.x) >= dx || std::abs(p.y - origin.y) >= dy;
        }
    };
    std::optional<DragCandidate> drag;
    struct Orbit {
        float x, y, yaw, tilt;
        bool moved = false;
    };
    std::optional<Orbit> orbit;
    uint32_t orbitTarget = 0;
    float yawOffset = 0, tiltOffset = 0;
    std::shared_ptr<int> lifetime = std::make_shared<int>(0);
    std::shared_ptr<List> displayed; // UI thread only, never hit-test a queued frame
    uint32_t Hit(float x, float y, uint32_t mask) const {
        if (!displayed || x < 0 || y < 0 || x >= width || y >= height)
            return 0;
        for (auto i = displayed->hits.rbegin(); i != displayed->hits.rend(); ++i)
            if ((i->events & mask) && x >= i->x && y >= i->y && x < i->x + i->w && y < i->y + i->h) {
                if (i->shape.count == UINT32_MAX)
                    return i->target;
                if (i->shape.count < 3 || i->shape.count > 288)
                    continue;
                bool inside = false;
                for (uint32_t a = 0, b = i->shape.count - 1; a < i->shape.count; b = a++) {
                    const auto* p = i->shape.points[a];
                    const auto* q = i->shape.points[b];
                    if ((p[1] > y) != (q[1] > y) && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0])
                        inside = !inside;
                }
                if (inside)
                    return i->target;
            }
        return 0;
    }
    void CancelClick() {
        if (!pressed)
            return;
        if (displayed && std::any_of(displayed->hits.begin(), displayed->hits.end(), [&](const auto& hit) {
                return hit.target == pressed && (hit.events & scene::PointerUp);
            }))
            Queue("pointercancel", pressed);
        pressed = 0;
    }
    void CancelPress() {
        orbit.reset();
        if (!pressed && !drag)
            return;
        drag.reset();
        CancelClick();
        if (GetCapture() == window)
            ReleaseCapture();
    }
    void LeaveTarget() {
        if (drag)
            CancelClick();
        else
            CancelPress();
    }
    void RefreshHover() {
        if (!cursor || !displayed)
            return;
        const auto [x, y, showCloseButton] = *cursor;
        const auto hit = Hit(x, y, scene::Hover);
        const bool inside = x >= 0 && y >= 0 && x < width && y < height &&
                            !(showCloseButton && WidgetCloseAt(width, x, y)) && (displayed->legacy || hit);
        const auto target = inside ? std::optional<uint32_t>{hit} : std::nullopt;
        std::lock_guard lock(mutex);
        if (visible && hover != target) {
            hover = target;
            cv.notify_one();
        }
    }
    bool CanFocus(const scene::Hit& hit) const {
        return (hit.events & scene::Focus) && hit.x < width && hit.y < height && hit.x + hit.w > 0 && hit.y + hit.h > 0;
    }
    const scene::Hit* Focused() const {
        if (focus && displayed)
            for (const auto& hit : displayed->hits)
                if (hit.target == focus && CanFocus(hit))
                    return &hit;
        return nullptr;
    }
    void Queue(const char* name, uint32_t target, const char* key = nullptr, float delta = 0) {
        std::lock_guard lock(mutex);
        if (!visible)
            return;
        // Opposite directions must stay separate at a scroll boundary.
        if (delta && !actions.empty() && actions.back().delta * delta > 0 && actions.back().target == target) {
            auto& last = actions.back();
            last.delta = std::clamp(last.delta + delta, -4096.f, 4096.f);
        } else {
            if (actions.size() >= 32)
                actions.pop_front();
            actions.push_back({name, target, focus, key, delta, ++submitted});
        }
        cv.notify_one();
    }
    void SetTarget(uint32_t id, bool ring) {
        if (focus == id && focusRing == ring)
            return;
        focus = id;
        focusRing = ring;
        Queue("focus", id);
    }
    float width = 0, height = 0;
    bool circleExpanded = true, presentationChanged = false;
    Metrics metrics;
    Json settings;
    bool settingsChanged = false;
    Json theme = Json::object();
    bool themeChanged = false;
    bool themeSolid = false;
    const FrameClock::time_point started = FrameClock::now();
    uint64_t ElapsedMs(FrameClock::time_point now) const {
        return static_cast<uint64_t>(std::chrono::duration_cast<std::chrono::milliseconds>(now - started).count());
    }
    uint64_t sampleTime = 0;
    std::optional<uint64_t> captureTime;
    bool clockOnly = false, nativeOnly = false;
    std::atomic<bool> failed{false}, pending{false};
    std::atomic<unsigned> subscriptions{0};
    std::shared_ptr<List> frame;
    WidgetRuntimeStats stats;
    WidgetStateStore storage;
    std::shared_ptr<WidgetMediaSource> mediaSource;
    State(HWND hwnd, const Package& p, const std::string& statePath)
        : window(hwnd), package(p), storage(statePath, p.version, p.Allowed()) {
        if (!statePath.empty() && (p.Allowed() & ((1u << 4) | (1u << 7))))
            mediaSource = AcquireWidgetMedia();
    }
    ~State() {
        web.Reset();
        CancelPress();
        {
            std::lock_guard lock(mutex);
            stopping = true;
        }
        cv.notify_one();
        child.job.Close(); // cancels a blocked read or write
        if (worker.joinable()) {
            worker.join();
            Log("stopped");
        }
    }
    std::function<void()> wake;
    void Notify() {
        if (pending.exchange(true))
            return;
        if (wake) {
            wake();
            return;
        }
        if (!PostMessageW(window, NativeWidgetWindow::UpdateMessage, 0, 0))
            pending = false;
    }
    void Run() noexcept {
        const auto com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        struct Apartment {
            HRESULT result;
            ~Apartment() {
                if (SUCCEEDED(result))
                    CoUninitialize();
            }
        } apartment{com};
        const char* failure = "load-failed";
        try {
            child.Arm();
            child.Load(package);
            child.Disarm();
            bool first = true, active = false, rendered = false;
            Renderer renderer(package);
            std::optional<uint32_t> inside;
            unsigned canvasRate = 0;
            std::vector<std::array<float, 4>> regions;
            auto nextCanvas = started;
            uint64_t nextCapture = 0;
            const auto allowed = package.Allowed();
            unsigned subscribed = allowed, bindings = 0;
            bool bindingOnly = false, sampleClock = false;
            Json bindingCommit;
            const auto saved = storage.Load();
            Json actionResults = Json::array();
            uint64_t lastAction = 0;
            uint64_t processed = 0;
            float oldWidth = 0, oldHeight = 0;
            bool oldCircleExpanded = true;
            std::optional<CircleSummary> summary;
            for (;;) {
                failure = "update-failed";
                std::unique_lock lock(mutex);
                const auto ready = [&] {
                    return stopping ||
                           ((visible || warmPending) && width > 0 && height > 0 &&
                            (dirty || warmPending || !actions.empty() || inside != hover || !actionResults.empty()));
                };
                if ((active || canvasRate) && visible && !captureTime) {
                    const auto animation = FrameClock::now() + std::chrono::milliseconds(16);
                    const auto deadline = !canvasRate ? animation
                                          : active    ? std::min(animation, nextCanvas)
                                                      : nextCanvas;
                    cv.until(lock, deadline, [&] { return ready() || !visible; });
                } else
                    cv.wait(lock, ready);
                if (stopping)
                    return;
                if (!visible && !warmPending)
                    continue;
                warmPending = false;
                const auto now = FrameClock::now();
                const bool replay = captureTime.has_value();
                const auto frameTime = captureTime.value_or(ElapsedMs(now));
                const bool canvasDue = canvasRate && (replay ? frameTime >= nextCapture : now >= nextCanvas);
                Json bindingValues;
                bool direct = false;
                bool requestedPresentationChange = false, requestedCircleExpanded = false;
                std::string request = "tick";
                if (dirty || !actions.empty() || inside != hover || canvasDue || !actionResults.empty() ||
                    (active && !dirty)) {
                    Json data = Json::object();
                    auto add = [&](const char* key, const auto& value) {
                        data[key] = value ? Json(*value) : Json(nullptr);
                    };
                    if (mediaSource && (subscribed & (1u << 4))) {
                        const auto reading = mediaSource->Read();
                        metrics.media = reading.title;
                        metrics.mediaArtist = reading.artist;
                        metrics.mediaPlaying = reading.playing;
                        metrics.mediaCover = reading.cover ? std::optional<std::string>{"media:cover"} : std::nullopt;
                        renderer.Media(reading);
                    }
#define KONG_FIELD(id, group, key, fixture)                                                                            \
    if (package.group && (subscribed & (1u << (id - 1))))                                                              \
        add(#group, metrics.group);
#include "widget_fields.inc"
#undef KONG_FIELD
#define KONG_PROPERTY(id, group, wire, fixture)                                                                        \
    if (package.group && (subscribed & (1u << (id - 1))))                                                              \
        add(#wire, metrics.wire);
#include "widget_properties.inc"
#undef KONG_PROPERTY
                    uint32_t target = 0;
                    std::optional<Action> action;
                    // An active retained scene is paced by the host's 16 ms
                    // timer even without a canvas node. Give the plugin a
                    // frame event on those timer wakes so it can advance its
                    // animations instead of sampling an empty commit and
                    // failing the worker.
                    const char* event = clockOnly || (canvasDue && !dirty) || (active && !dirty) ? "frame" : "update";
                    if (!actionResults.empty())
                        event = "action";
                    if (first)
                        event = "mount";
                    else if (resume) {
                        event = "resume";
                        inside.reset();
                    } else if (width != oldWidth || height != oldHeight || presentationChanged)
                        event = "resize";
                    else if (!actions.empty()) {
                        action = actions.front();
                        actions.pop_front();
                        event = action->name;
                        target = action->target;
                        processed = action->serial;
                    } else if (inside != hover) {
                        inside = hover;
                        target = hover.value_or(0);
                        event = hover ? "enter" : "leave";
                    }
                    Json message = {{"event", event}, {"width", width}, {"height", height}, {"data", data}};
                    if (package.slot == "island.circle@1")
                        message["circleExpanded"] = circleExpanded;
                    if (package.gameInput) {
                        message["game"] = Json::array({controls.x, controls.y, controls.keys, controls.down,
                                                       controls.inside, controls.focused, controls.direction});
                        if (std::string_view(event) == "frame") {
                            message["gameEdges"] = Json::array({controls.pressed, controls.released, controls.clicked,
                                                                controls.lifted, controls.cancelled, controls.wheel});
                            controls.Consume();
                        }
                        if (package.roam && controls.direction && controls.work[2] > 0)
                            message["gameWork"] = controls.work;
                    }
                    direct = bindingOnly && !settingsChanged && !themeChanged && std::string_view(event) == "update";
                    bindingValues = Json{{"cpu", data.value("cpu", Json(nullptr))},
                                         {"memory", data.value("memory", Json(nullptr))},
                                         {"gpu", data.value("gpu", Json(nullptr))}};
                    if (first || themeChanged)
                        message["theme"] = theme;
                    themeChanged = false;
                    if (settingsChanged) {
                        message["settings"] = settings;
                        settingsChanged = false;
                    }
                    if (!actionResults.empty()) {
                        message["actionResults"] = actionResults;
                        actionResults = Json::array();
                    }
                    if (first && !saved.is_null())
                        message["storage"] = saved;
                    message["time"] = frameTime;
                    message["sampleTime"] = sampleTime;
                    if (target)
                        message["target"] = target;
                    if (action) {
                        message["focus"] = action->focus;
                        if (action->key)
                            message["key"] = action->key;
                        if (action->delta)
                            message["delta"] = action->delta;
                    }
                    request = nativeOnly && !canvasRate && !first ? "tick" : message.dump();
                    requestedPresentationChange = presentationChanged;
                    requestedCircleExpanded = circleExpanded;
                    first = dirty = resume = clockOnly = nativeOnly = presentationChanged = false;
                    oldWidth = width;
                    oldHeight = height;
                    oldCircleExpanded = circleExpanded;
                }
                lock.unlock();
                std::shared_ptr<List> next;
                std::string commit;
                Json payload;
                if (direct) {
                    bindingCommit["values"] = bindingValues;
                    commit = bindingCommit.dump();
                } else if (request != "tick") {
                    failure = "response-failed";
                    child.Arm();
                    child.Write(request);
                    ++child.requests;
                    child.ipcBytes += request.size();
                    commit = ReadFrame();
                    if (!child.binary) {
                        child.ipcBytes += commit.size();
                        child.rawBytes += commit.size();
                    }
                    child.Disarm();
                    while (!commit.empty() && (commit.back() == '\n' || commit.back() == '\r'))
                        commit.pop_back();
                    // A replay tick without a changed script scene must still sample retained animations.
                    if (commit == "null") {
                        if (!replay) {
                            // A circle may keep the exact same scene when its
                            // expanded state changes. The script protocol then
                            // returns null, but the host still needs to retire
                            // the pending presentation transition or readiness
                            // can remain stuck on the previous mode forever.
                            if (requestedPresentationChange && package.slot == "island.circle@1") {
                                bool changed = false;
                                {
                                    std::lock_guard guard(mutex);
                                    if (circleExpanded == requestedCircleExpanded && frame && frame->circle &&
                                        frame->circleExpanded != requestedCircleExpanded) {
                                        auto tagged = std::make_shared<List>(*frame);
                                        tagged->circleExpanded = requestedCircleExpanded;
                                        frame = std::move(tagged);
                                        changed = true;
                                    }
                                }
                                if (changed)
                                    Notify();
                            }
                            continue;
                        }
                        commit.clear();
                    } else {
                        failure = "invalid-frame";
                        if (commit.empty())
                            throw std::runtime_error("empty commit");
                        payload = Json::parse(commit);
                        if (payload.contains("values"))
                            throw std::runtime_error("reserved host binding field");
                        if (payload.contains("circle")) {
                            if (package.slot != "island.circle@1")
                                throw std::runtime_error("circle summary outside circle slot");
                            const auto& value = payload.at("circle");
                            summary =
                                CircleSummary{value.at("value").get<std::string>(), value.at("hint").get<std::string>(),
                                              value.at("state").get<std::string>(), value.value("badge", -1),
                                              value.value("progress", -1.f),        value.value("visible", true)};
                            if (value.contains("detail")) {
                                const auto& detail = value.at("detail");
                                summary->detailTemplate = detail.value("template", std::string{});
                                summary->detailTitle = detail.value("title", std::string{});
                                if (summary->detailTemplate != "metrics" || summary->detailTitle.size() > 120 ||
                                    !detail.contains("metrics") || !detail.at("metrics").is_array() ||
                                    detail.at("metrics").size() > 8)
                                    throw std::runtime_error("invalid native circle detail");
                                for (const auto& metric : detail.at("metrics")) {
                                    if (!metric.is_object() || !metric.contains("label") || !metric.contains("value") ||
                                        !metric.at("label").is_string() || !metric.at("value").is_string() ||
                                        metric.at("label").get<std::string>().size() > 48 ||
                                        metric.at("value").get<std::string>().size() > 80)
                                        throw std::runtime_error("invalid native circle metric");
                                    summary->detailMetrics.push_back(
                                        {metric.at("label").get<std::string>(), metric.at("value").get<std::string>()});
                                }
                            }
                        }
                        sampleClock = payload.value("clock", false);
                        bindings = payload.value("bindings", 0u);
                        bindingOnly = bindings && !payload.value("dependencies", 0u) &&
                                      !payload.value("clock", false) && !payload.value("frameRate", 0u);
                        if (bindings) {
                            payload["values"] = bindingValues;
                            commit = payload.dump();
                            bindingCommit = Json{{"dependencies", 0}, {"bindings", bindings}};
                            if (payload.contains("scale"))
                                bindingCommit["scale"] = payload["scale"];
                        }
                    }
                }
                unsigned dependencies = 0;
                failure = "invalid-frame";
                next = renderer.Sample(commit, oldWidth, oldHeight, frameTime, active, dependencies);
                if (!payload.is_null()) {
                    const auto& value = payload;
                    if (package.gameInput)
                        regions = value.value("regions", std::vector<std::array<float, 4>>{});
                    if (package.tone && !replay && value.contains("tone") && controls.audible.load()) {
                        const auto& t = value.at("tone");
                        synth.Play(t.at(0), t.at(1), t.at(2));
                    }
                    failure = "storage-failed";
                    if (value.contains("storage") && !value["storage"].is_null() && !storage.Save(value["storage"]))
                        throw std::runtime_error("state persistence failed");
                    failure = "invalid-action";
                    if (value.contains("actions"))
                        for (const auto& call : value["actions"]) {
                            const auto id = call.at("id").get<uint64_t>();
                            if (!id || id <= lastAction || call.at("name") != "media.toggle")
                                throw std::runtime_error("invalid action sequence");
                            lastAction = id;
                            const auto input = Json::parse(request);
                            const auto event = input.value("event", std::string{});
                            const bool gesture = event == "press" || event == "click" || event == "pointerdown" ||
                                                 event == "pointerup" || event == "key";
                            std::string code;
                            if (!(allowed & (1u << 7)))
                                code = "PERMISSION_DENIED";
                            else if (!gesture)
                                code = "INVALID_CONTEXT";
                            else if (!mediaSource)
                                code = "PREVIEW_ONLY";
                            else if (!mediaSource->Toggle())
                                code = "NO_SESSION";
                            if (!code.empty())
                                Log(code.c_str(), "warn");
                            actionResults.push_back(
                                code.empty() ? Json{{"id", id}, {"ok", true}}
                                             : Json{{"id", id}, {"ok", false}, {"code", code}, {"message", code}});
                        }
                }
                if (next)
                    next->regions = regions;
                if (renderer.frameRate && (canvasDue || canvasRate != renderer.frameRate)) {
                    const auto rate = renderer.frameRate;
                    if (replay) {
                        nextCapture = frameTime + (1000u + rate - 1) / rate;
                    } else {
                        // Advance from the scheduled deadline. Drop missed slots instead of
                        // accumulating rounding error or running a burst after a hidden window.
                        const auto step =
                            std::chrono::duration_cast<FrameClock::duration>(std::chrono::seconds(1)) / rate;
                        if (canvasRate != rate)
                            nextCanvas = now;
                        nextCanvas += step * ((now - nextCanvas) / step + 1);
                    }
                }
                canvasRate = renderer.frameRate;
                const auto mask = dependencies & allowed;
                if (mask & ~subscribed) {
                    std::lock_guard guard(mutex);
                    dirty = true;
                }
                subscribed = mask;
                const unsigned fields = mask | (sampleClock ? WidgetHost::SampleClock : 0u);
                if (subscriptions.load() != fields) {
                    subscriptions.store(fields);
                    if (rendered)
                        Log("subscriptions", "info", fields);
                }
                if (next) {
                    next->circleExpanded = oldCircleExpanded;
                    next->circle = summary;
                    if (!rendered) {
                        Log("ready", "info", subscriptions.load());
                        rendered = true;
                    }
                    next->processed = actionResults.empty() ? processed : 0;
                    {
                        std::lock_guard guard(mutex);
                        frame = std::move(next);
                        stats = renderer.stats;
                        stats.requests = child.requests;
                        stats.ipcBytes = child.ipcBytes;
                        stats.binaryPackets = child.packets;
                        stats.decodedBytes = child.rawBytes;
                    }
                    Notify();
                }
            }
        } catch (const std::exception&) {
            child.Disarm();
            // Closing the job on normal shutdown also interrupts pipe I/O.
            {
                std::lock_guard lock(mutex);
                if (stopping)
                    return;
            }
            DWORD exitCode = 0;
            const bool timeout = GetExitCodeProcess(child.process.value, &exitCode) && exitCode == ERROR_TIMEOUT;
            Log(timeout ? "timeout" : failure, "error");
            failed = true;
            Notify();
        } catch (...) {
            child.Disarm();
            {
                std::lock_guard lock(mutex);
                if (stopping)
                    return;
            }
            Log(failure, "error");
            failed = true;
            Notify();
        }
    }
};
WidgetHost::WidgetHost() = default;
WidgetHost::~WidgetHost() = default;
bool WidgetHost::CheckFirstFrame(const Package& package) {
    if (!package.theme.empty())
        return true; // Static theme was validated by WidgetCatalog.
    // Exercise the exact packaged script in AppContainer before switching
    // versions. No live samples, user state or desktop window are needed.
    try {
        Child child;
        if (!child.Start())
            return false;
        child.Arm();
        child.Load(package);
        Json data = Json::object();
#define KONG_FIELD(id, group, key, fixture)                                                                            \
    if (package.Allowed() & (1u << (id - 1)))                                                                          \
        data[#group] = nullptr;
#include "widget_fields.inc"
#undef KONG_FIELD
        child.Write(
            Json{{"event", "mount"}, {"width", package.width}, {"height", package.height}, {"data", data}}.dump());
        auto response = child.Read();
        child.Disarm();
        while (!response.empty() && (response.back() == '\n' || response.back() == '\r'))
            response.pop_back();
        bool active = false;
        unsigned dependencies = 0;
        if (package.resources && !package.resources->Compile())
            return false;
        return !Renderer{package}
                    .Sample(response, static_cast<float>(package.width), static_cast<float>(package.height), 0, active,
                            dependencies)
                    ->ops.empty();
    } catch (const std::exception&) {
        return false;
    }
}
void WidgetHost::Stop() {
    state_.reset();
}
bool WidgetHost::Start(HWND hwnd, const Package& package, const std::string& statePath, std::function<void()> wake,
                       unsigned instance) {
    Stop();
    if (!package.theme.empty())
        return false;
    try {
        auto s = std::make_unique<State>(hwnd, package, statePath);
        s->instance = instance;
        s->wake = std::move(wake);
        if ((!hwnd && !s->wake) || !s->child.Start(true)) {
            s->Log("start-failed", "error");
            return false;
        }
        s->Log("started");
        s->worker = std::thread([ptr = s.get()] { ptr->Run(); });
        state_ = std::move(s);
        return true;
    } catch (...) {
        PluginRuntimeLog::Current().Record(package, instance, "start-failed", "error");
        return false;
    }
}
WidgetRuntimeStats WidgetHost::Stats() const {
    if (!state_)
        return {};
    std::lock_guard lock(state_->mutex);
    auto result = state_->stats;
    FILETIME created{}, exited{}, kernel{}, user{};
    if (GetProcessTimes(state_->child.process.value, &created, &exited, &kernel, &user)) {
        const auto ticks = [](FILETIME t) { return (static_cast<uint64_t>(t.dwHighDateTime) << 32) | t.dwLowDateTime; };
        result.cpu100ns = ticks(kernel) + ticks(user);
    }
    PROCESS_MEMORY_COUNTERS memory{};
    if (GetProcessMemoryInfo(state_->child.process.value, &memory, sizeof(memory)))
        result.workingSetBytes = memory.WorkingSetSize;
    return result;
}
bool WidgetHost::Failed() const {
    return state_ && state_->failed;
}
bool WidgetHost::Active() const {
    return state_ && !Failed();
}
unsigned WidgetHost::Subscriptions() const {
    return Active() ? state_->subscriptions.load() : 0;
}
bool WidgetHost::InputPending() const {
    return state_ && state_->displayed && state_->displayed->processed < state_->submitted;
}
bool WidgetHost::TakeUpdate() {
    return state_ && state_->pending.exchange(false);
}
void WidgetHost::PatrolArea(const RECT& work, LONG x, LONG y, UINT dpi) {
    if (!state_ || !dpi)
        return;
    std::lock_guard lock(state_->mutex);
    state_->controls.work = {MulDiv(work.left - x, 96, dpi), MulDiv(work.top - y, 96, dpi),
                             MulDiv(work.right - work.left, 96, dpi), MulDiv(work.bottom - work.top, 96, dpi)};
}
void WidgetHost::Patrol(int direction) {
    if (!state_)
        return;
    std::lock_guard lock(state_->mutex);
    state_->controls.direction = direction;
    if (!direction)
        state_->controls.work = {};
}
void WidgetHost::Visible(bool visible) {
    if (!state_)
        return;
    state_->web.Visible(visible);
    if (!visible)
        state_->CancelPress();
    std::lock_guard lock(state_->mutex);
    if (state_->visible == visible)
        return;
    state_->visible = visible;
    if (!state_->failed)
        state_->Log(visible ? "resumed" : "paused");
    if (visible)
        state_->dirty = state_->resume = true;
    else {
        state_->controls.Clear();
        state_->cursor.reset();
        state_->hover.reset();
        state_->focus = state_->pressed = 0;
        state_->focusRing = false;
        auto& queued = state_->actions;
        queued.erase(std::remove_if(queued.begin(), queued.end(),
                                    [](const auto& event) { return std::string_view(event.name) != "pointercancel"; }),
                     queued.end());
    }
    state_->cv.notify_one();
}
void WidgetHost::Warm() {
    if (!state_)
        return;
    std::lock_guard lock(state_->mutex);
    if (state_->failed || state_->frame)
        return;
    state_->warmPending = true;
    state_->dirty = true;
    state_->cv.notify_one();
}
void WidgetHost::CircleExpanded(bool expanded) {
    if (!state_ || state_->package.slot != "island.circle@1")
        return;
    std::lock_guard lock(state_->mutex);
    if (state_->circleExpanded == expanded)
        return;
    state_->circleExpanded = expanded;
    state_->presentationChanged = state_->dirty = true;
    state_->cv.notify_one();
}
bool WidgetHost::CircleReady(bool expanded) const {
    if (!state_ || Failed())
        return false;
    std::lock_guard lock(state_->mutex);
    return state_->frame && state_->frame->circle && state_->frame->circleExpanded == expanded;
}
std::optional<CircleSummary> WidgetHost::Circle() const {
    if (!state_ || Failed())
        return {};
    std::lock_guard lock(state_->mutex);
    return state_->frame ? state_->frame->circle : std::nullopt;
}
void WidgetHost::Update(Metrics data) {
    if (!Active())
        return;
    std::lock_guard lock(state_->mutex);
    if (state_->visible && (state_->subscriptions.load() & 256u))
        data.docker = DockerReading();
    state_->metrics = std::move(data);
    state_->sampleTime = state_->ElapsedMs(FrameClock::now());
    state_->dirty = true;
    state_->cv.notify_one();
}
void WidgetHost::ReplaySample(Metrics data, uint64_t time) {
    if (!Active())
        return;
    std::lock_guard lock(state_->mutex);
    state_->captureTime = time;
    state_->sampleTime = time;
    state_->metrics = std::move(data);
    state_->dirty = true;
    state_->cv.notify_one();
}
void WidgetHost::ReplayTime(uint64_t time, bool nativeOnly) {
    if (!Active())
        return;
    std::lock_guard lock(state_->mutex);
    state_->captureTime = time;
    state_->nativeOnly = nativeOnly;
    state_->clockOnly = true;
    state_->dirty = true;
    state_->cv.notify_one();
}
void WidgetHost::Settings(const std::string& json) {
    if (!Active())
        return;
    auto values = Json::parse(json, nullptr, false);
    if (!values.is_object())
        return;
    std::lock_guard lock(state_->mutex);
    if (values == state_->settings)
        return;
    state_->settings = std::move(values);
    state_->settingsChanged = state_->dirty = true;
    state_->cv.notify_one();
}
void WidgetHost::Theme(const std::string& json) {
    if (!Active() || json.size() > 1024)
        return;
    auto theme = Json::parse(json, nullptr, false);
    if (!theme.is_object())
        return;
    std::lock_guard lock(state_->mutex);
    if (state_->theme == theme)
        return;
    state_->themeSolid = theme.contains("material") && theme["material"] == "none";
    state_->theme = std::move(theme);
    state_->themeChanged = state_->dirty = true;
    state_->cv.notify_one();
}
void WidgetHost::Press(float x, float y) {
    if (!Active() || !state_->visible || !state_->displayed)
        return;
    if (const auto id = state_->Hit(x, y, scene::Press))
        state_->Queue("press", id);
}
void WidgetHost::Click() {
    if (!Active())
        return;
    state_->Queue("click", 0);
}
void WidgetHost::Hover(bool inside) {
    if (!Active())
        return;
    state_->cursor.reset();
    std::lock_guard lock(state_->mutex);
    state_->hover = inside ? std::optional<uint32_t>{0} : std::nullopt;
    state_->cv.notify_one();
}
bool WidgetHost::Navigate(UINT key, bool reverse, bool repeat) {
    if (!Active() || !state_->visible || !state_->displayed)
        return false;
    auto& s = *state_;
    if (key == VK_TAB) {
        std::vector<uint32_t> order;
        for (const auto& hit : s.displayed->hits)
            if (s.CanFocus(hit))
                order.push_back(hit.target);
        if (order.empty())
            return false;
        const auto current = std::find(order.begin(), order.end(), s.focus);
        auto index = static_cast<size_t>(current - order.begin());
        if (current == order.end())
            index = reverse ? order.size() - 1 : 0;
        else
            index = (index + (reverse ? order.size() - 1 : 1)) % order.size();
        s.SetTarget(order[index], true);
        return true;
    }
    const auto* hit = s.Focused();
    if (!hit)
        return false;
    if (key == VK_ESCAPE) {
        s.SetTarget(0, false);
        return true;
    }
    if ((key == VK_SPACE || key == VK_RETURN) && (hit->events & scene::Press)) {
        if (!repeat) {
            s.focusRing = true;
            s.Queue("press", s.focus);
        }
        return true;
    }
    if (!(hit->events & scene::Navigation))
        return false;
    const char* name = nullptr;
    switch (key) {
    case VK_UP:
        name = "ArrowUp";
        break;
    case VK_DOWN:
        name = "ArrowDown";
        break;
    case VK_LEFT:
        name = "ArrowLeft";
        break;
    case VK_RIGHT:
        name = "ArrowRight";
        break;
    case VK_HOME:
        name = "Home";
        break;
    case VK_END:
        name = "End";
        break;
    case VK_PRIOR:
        name = "PageUp";
        break;
    case VK_NEXT:
        name = "PageDown";
        break;
    default:
        return false;
    }
    s.focusRing = true;
    s.Queue("key", s.focus, name);
    return true;
}
bool WidgetHost::Wheel(float x, float y, float deltaY, WidgetInputOptions options) {
    if (!Active() || !state_->visible || !std::isfinite(deltaY) || !deltaY ||
        (options.showCloseButton && WidgetCloseAt(state_->width, x, y)))
        return false;
    const auto id = state_->Hit(x, y, scene::Wheel);
    if (!id)
        return false;
    state_->Queue("wheel", id, nullptr, std::clamp(deltaY, -4096.f, 4096.f));
    return true;
}
std::optional<LRESULT> WidgetHost::Input(HWND hwnd, UINT message, WPARAM wp, LPARAM lp, WidgetInputOptions options) {
    if (!state_)
        return {};
    if (!Failed() && state_->web.Input(message, wp, lp, options.beginMove))
        return message == WM_SETCURSOR ? TRUE : 0;
    if (Failed() || (message == WM_MOUSEMOVE && (state_->drag || state_->orbit) && !(wp & MK_LBUTTON))) {
        state_->CancelPress();
        return {};
    }
    if (state_->package.gameInput) {
        std::lock_guard lock(state_->mutex);
        if (state_->controls.Input(hwnd, message, wp))
            return 0;
    }
    if (message == WM_KILLFOCUS) {
        state_->CancelPress();
        state_->SetTarget(0, false);
    } else if (message == WM_KEYDOWN && GetFocus() == hwnd && GetKeyState(VK_CONTROL) >= 0 &&
               GetKeyState(VK_MENU) >= 0 && GetKeyState(VK_LWIN) >= 0 && GetKeyState(VK_RWIN) >= 0) {
        if (Navigate(static_cast<UINT>(wp), GetKeyState(VK_SHIFT) < 0, (lp & (1LL << 30)) != 0))
            return 0;
    } else if (message == WM_MOUSEWHEEL && !(GET_KEYSTATE_WPARAM(wp) & MK_CONTROL)) {
        POINT point{GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
        const auto dpi = GetDpiForWindow(hwnd);
        if (dpi && ScreenToClient(hwnd, &point) &&
            Wheel(static_cast<float>(point.x) * 96 / dpi, static_cast<float>(point.y) * 96 / dpi,
                  -40.f * GET_WHEEL_DELTA_WPARAM(wp) / WHEEL_DELTA, options))
            return 0;
    }
    return Pointer(hwnd, message, lp, options);
}
std::optional<LRESULT> WidgetHost::Pointer(HWND hwnd, UINT message, LPARAM position, WidgetInputOptions options,
                                           unsigned dpi) {
    if (!state_)
        return {};
    auto& s = *state_;
    if (Failed()) {
        s.CancelPress();
        return {};
    }
    if (s.package.gameInput) {
        std::lock_guard lock(s.mutex);
        s.controls.Mouse(hwnd, message, position, dpi);
    }
    if (message == WM_CAPTURECHANGED || message == WM_CANCELMODE) {
        s.CancelPress();
        return {};
    }
    const bool gpuPointer = s.displayed && s.displayed->gpuLayer && s.displayed->gpuLayer->pointer;
    if (message == WM_MOUSELEAVE) {
        if (gpuPointer)
            s.Notify();
        s.LeaveTarget();
        Hover(false);
        return {};
    }
    if (message != WM_MOUSEMOVE && message != WM_LBUTTONDOWN && message != WM_LBUTTONUP && message != WM_LBUTTONDBLCLK)
        return {};
    if (!dpi)
        dpi = GetDpiForWindow(hwnd);
    if (!dpi)
        return {};
    const float x = static_cast<float>(GET_X_LPARAM(position)) * 96 / dpi;
    const float y = static_cast<float>(GET_Y_LPARAM(position)) * 96 / dpi;
    if (gpuPointer) {
        s.cursor = State::Cursor{x, y, options.showCloseButton};
        s.Notify();
    }
    const bool close = options.showCloseButton && WidgetCloseAt(s.width, x, y);
    const auto press = close ? 0 : s.Hit(x, y, scene::Press | scene::PointerDown | scene::PointerUp);
    const auto focus = close ? 0 : s.Hit(x, y, scene::Focus);
    const bool legacy = s.displayed && s.displayed->legacy;
    POINT point{GET_X_LPARAM(position), GET_Y_LPARAM(position)};
    if (s.orbit && (message == WM_MOUSEMOVE || message == WM_LBUTTONUP)) {
        if (GetCapture() != hwnd) {
            s.CancelPress();
            return 0;
        }
        auto& orbit = *s.orbit;
        const float dx = x - orbit.x, dy = y - orbit.y;
        if (orbit.moved || dx * dx + dy * dy >= 16) {
            orbit.moved = true;
            s.yawOffset = std::remainder(orbit.yaw + dx * .012f, 6.2831853f);
            s.tiltOffset = std::clamp(orbit.tilt + dy * .004f, -.65f, .65f);
            s.Notify(); // Rotate the retained layer without a frame callback or an IPC round trip.
            if (message == WM_LBUTTONUP)
                s.CancelPress();
            return 0;
        }
        if (message == WM_LBUTTONUP)
            s.orbit.reset();
    }
    if (s.drag && (message == WM_MOUSEMOVE || message == WM_LBUTTONUP)) {
        if (!options.beginMove || GetCapture() != hwnd || !ClientToScreen(hwnd, &point)) {
            s.CancelPress();
            return 0;
        }
        // Also check the release, in case Windows coalesced the last move.
        if (s.drag->Reached(point)) {
            s.CancelPress(); // ReleaseCapture and the native move loop can reenter this handler.
            if (message == WM_MOUSEMOVE)
                options.beginMove(hwnd, point);
            return 0;
        }
    }
    if (message == WM_MOUSEMOVE) {
        if (!s.package.gameInput && s.pressed != press)
            s.LeaveTarget();
        s.cursor = State::Cursor{x, y, options.showCloseButton};
        s.RefreshHover();
    } else if (message == WM_LBUTTONDBLCLK && !close && (legacy || s.Hit(x, y, scene::DoublePress))) {
        s.Queue("click", s.Hit(x, y, scene::DoublePress));
        return 0;
    } else if ((message == WM_LBUTTONDOWN || message == WM_LBUTTONDBLCLK) && (press || (focus && options.beginMove))) {
        if (IsWindowVisible(hwnd))
            SetFocus(hwnd);
        if (!press)
            s.SetTarget(focus, false);
        SetCapture(hwnd);
        if (GetCapture() == hwnd) {
            s.pressed = press;
            const auto& layer = s.displayed->particles;
            if (press && s.orbitTarget == press && layer && layer->target == press && layer->dragRotate &&
                std::abs(x - layer->bounds.x - layer->bounds.width * .5f) < layer->bounds.width * .29f) {
                s.orbit = State::Orbit{x, y, s.yawOffset, s.tiltOffset};
            } else if (options.beginMove && (!s.package.gameInput || !press || GetKeyState(VK_SHIFT) < 0) &&
                       ClientToScreen(hwnd, &point)) {
                s.drag = State::DragCandidate{point, std::max(1, GetSystemMetricsForDpi(SM_CXDRAG, dpi)),
                                              std::max(1, GetSystemMetricsForDpi(SM_CYDRAG, dpi))};
            } else if (!press)
                ReleaseCapture();
            if (press && s.Hit(x, y, scene::PointerDown) == press)
                s.Queue("pointerdown", press);
        }
        return 0;
    } else if (message == WM_LBUTTONDOWN && !close) {
        if (focus && IsWindowVisible(hwnd))
            SetFocus(hwnd);
        s.SetTarget(focus, false);
        if (focus)
            return 0;
    } else if (message == WM_LBUTTONUP && (s.pressed || s.drag)) {
        const bool fire = s.pressed && s.pressed == press && GetCapture() == hwnd;
        if (!fire) {
            s.CancelPress();
            return 0;
        }
        s.drag.reset();
        s.pressed = 0;
        if (GetCapture() == hwnd)
            ReleaseCapture();
        s.focus = focus;
        s.focusRing = false;
        if (s.Hit(x, y, scene::PointerUp) == press)
            s.Queue("pointerup", press);
        if (s.Hit(x, y, scene::Press) == press)
            s.Queue("press", press);
        return 0;
    }
    return {};
}
namespace {
void PaintFrame(WidgetCanvas& c, const std::shared_ptr<List>& frame, std::vector<LabelLayout>* labels,
                bool liveWeb = false) {
    auto range = [&](size_t start, size_t end) {
        std::optional<WidgetRect> batchClip;
        auto flush = [&] {
            if (batchClip) {
                c.PopClip();
                batchClip.reset();
            }
        };
        for (size_t i = start; i < end; ++i) {
            const auto& op = frame->ops[i];
            const bool effect =
                op.opacity != 1 || op.clippedPath || op.transform != std::array<float, 6>{1, 0, 0, 1, 0, 0};
            // Adjacent commands with identical clip state share one clip stack
            // entry. Never reorder translucent draws or merge effect groups.
            if (batchClip && (effect || !op.clip || op.clip->x != batchClip->x || op.clip->y != batchClip->y ||
                              op.clip->width != batchClip->width || op.clip->height != batchClip->height))
                flush();
            if (effect && !c.BeginEffect(op.transform, op.opacity, op.clipPath, op.clippedPath))
                continue;
            if (op.clip) {
                const auto& r = *op.clip;
                if (r.width <= 0 || r.height <= 0 || op.bounds.x >= r.x + r.width || op.bounds.y >= r.y + r.height ||
                    op.bounds.x + op.bounds.width <= r.x || op.bounds.y + op.bounds.height <= r.y ||
                    (!batchClip && !c.PushClip(r))) {
                    if (effect)
                        c.EndEffect();
                    continue;
                }
                batchClip = r;
            }
            if (liveWeb && op.kind == 9)
                c.Rounded(op.bounds, op.size, 0, 1.f / 255); // layered HWND hit surface
            else
                Replay(c, op, labels);
            if (effect) {
                flush();
                c.EndEffect();
            }
        }
        flush();
    };
    size_t next = 0;
    if (c.Gpu() && !labels)
        for (unsigned slot = 0; slot < frame->groups.size(); ++slot) {
            const auto& group = frame->groups[slot];
            if (!group.identity)
                break;
            range(next, group.start);
            c.CachedLayer(slot, group.identity, [&] { range(group.start, group.end); });
            next = group.end;
        }
    range(next, frame->ops.size());
}
} // namespace
void WidgetHost::RenderPath(const char* path) const {
    if (state_)
        state_->Log(path);
}
WidgetGpuFrame WidgetHost::GpuFrame(float w, float h, WidgetBackground background) {
    if (!state_ || Failed() || !state_->package.webAssets.empty())
        return {};
    std::shared_ptr<List> frame;
    {
        std::lock_guard lock(state_->mutex);
        if (w != state_->width || h != state_->height) {
            state_->width = w;
            state_->height = h;
            state_->dirty = true;
            state_->cv.notify_one();
        }
        frame = state_->frame;
    }
    if (!frame)
        return {};
    WidgetGpuFrame snapshot;
    snapshot.regions = frame->regions;
    snapshot.particles = frame->particles;
    snapshot.scene = frame->gpuLayer;
    if (auto& layer = snapshot.scene; layer && layer->pointer && state_->cursor) {
        const auto& b = layer->bounds;
        if (b.width > 0 && b.height > 0) {
            const auto op =
                std::find_if(frame->ops.begin(), frame->ops.end(), [](const auto& entry) { return entry.kind == 8; });
            const auto& m = op->transform;
            const float det = m[0] * m[3] - m[1] * m[2];
            if (std::abs(det) > 1e-6f) {
                const float u = state_->cursor->x - m[4], v = state_->cursor->y - m[5];
                const float x = ((u * m[3] - v * m[2]) / det - b.x) / b.width,
                            y = ((v * m[0] - u * m[1]) / det - b.y) / b.height;
                layer->mouse = {2 * x - 1, 1 - 2 * y, x >= 0 && x <= 1 && y >= 0 && y <= 1 ? 1.f : 0.f,
                                state_->pressed == layer->target ? 1.f : 0.f};
            }
        }
    }
    if (!frame->particles && !frame->ops.empty() &&
        std::all_of(frame->ops.begin(), frame->ops.end(), [](const Op& op) { return op.kind == 5 && Stable(op); }))
        snapshot.staticAlpha = frame;
    // An opaque full-bleed background also catches the square corners.
    snapshot.rectangular = std::any_of(frame->ops.begin(), frame->ops.end(), [&](const auto& op) {
        return op.kind == 1 && op.size == 0 && op.opacity == 1 && !op.clip && !op.clippedPath &&
               op.gradient.stops.empty() && op.transform == std::array<float, 6>{1, 0, 0, 1, 0, 0} &&
               op.bounds.x <= 0 && op.bounds.y <= 0 && op.bounds.width + op.bounds.x >= w - .01f &&
               op.bounds.height + op.bounds.y >= h - .01f;
    });
    if (snapshot.particles && snapshot.particles->target == state_->orbitTarget) {
        snapshot.particles->yaw += state_->yawOffset;
        snapshot.particles->tilt = std::clamp(snapshot.particles->tilt + state_->tiltOffset, -1.57f, 1.57f);
    }
    const auto focus = state_->focusRing ? state_->focus : 0;
    std::optional<uint32_t> panel;
    if (background != WidgetBackground::Transparent) {
        if (!state_->package.materialFallback && state_->themeSolid)
            panel = 0x17202eff;
        if (state_->package.materialFallback && (!state_->package.glass || background == WidgetBackground::Fallback))
            panel = *state_->package.materialFallback;
    }
    snapshot.paint = [frame, focus, panel, w, h](WidgetCanvas& c) {
        if (panel)
            c.Rounded({0, 0, w, h}, 16, *panel >> 8, (*panel & 255) / 255.f);
        PaintFrame(c, frame, nullptr);
        if (focus)
            for (const auto& hit : frame->hits)
                if (hit.target == focus && hit.w >= 5 && hit.h >= 5) {
                    c.DashedRounded({hit.x + 1, hit.y + 1, hit.w - 2, hit.h - 2}, 4, 0x9adfff, 1, 1.5f);
                    break;
                }
    };
    snapshot.accepted = [this, frame, life = std::weak_ptr<int>(state_->lifetime)] {
        if (life.expired() || !state_ || life.lock() != state_->lifetime)
            return;
        const auto target = frame->particles ? frame->particles->target : 0;
        if (state_->orbitTarget != target) {
            state_->orbitTarget = target;
            state_->yawOffset = state_->tiltOffset = 0;
            state_->orbit.reset();
        }
        // An input can scroll a new row under a stationary pointer. Re-hit only
        // after an action, never in response to a hover animation itself.
        const bool recheck = !state_->displayed || state_->displayed->processed != frame->processed;
        state_->displayed = frame;
        if (recheck)
            state_->RefreshHover();
        if (!state_->Focused() && state_->focus)
            state_->SetTarget(0, false);
        if (state_->pressed && std::none_of(frame->hits.begin(), frame->hits.end(), [&](const auto& hit) {
                return hit.target == state_->pressed &&
                       (hit.events & (scene::Press | scene::PointerDown | scene::PointerUp));
            }))
            state_->LeaveTarget();
    };
    return snapshot;
}
bool WidgetHost::Draw(WidgetCanvas& c, float w, float h, std::vector<LabelLayout>* labels,
                      WidgetBackground background) {
    if (labels)
        labels->clear();
    if (!state_)
        return false;
    if (background != WidgetBackground::Transparent) {
        if (!state_->package.materialFallback && state_->themeSolid)
            c.Rounded({0, 0, w, h}, 16, 0x17202e);
        if (state_->package.materialFallback && (!state_->package.glass || background == WidgetBackground::Fallback)) {
            const auto rgba = *state_->package.materialFallback;
            c.Rounded({0, 0, w, h}, 16, rgba >> 8, (rgba & 255) / 255.f);
        }
    }
    std::shared_ptr<List> frame;
    {
        std::lock_guard lock(state_->mutex);
        if (w != state_->width || h != state_->height) {
            state_->width = w;
            state_->height = h;
            state_->dirty = true;
            state_->cv.notify_one();
        }
        frame = state_->frame;
    }
    if (!frame)
        return false;
    state_->orbitTarget = 0;
    state_->orbit.reset();
    bool liveWeb = false;
    if (!labels && !state_->package.webAssets.empty() && !frame->ops.empty()) {
        // A composition visual is above the native canvas. Keep the packaged
        // fallback when later siblings or effects require native compositing.
        auto& s = *state_;
        const auto& op = frame->ops.back();
        const auto& r = op.bounds;
        const bool covered =
            !op.clip || (op.clip->x <= r.x && op.clip->y <= r.y && op.clip->x + op.clip->width >= r.x + r.width &&
                         op.clip->y + op.clip->height >= r.y + r.height);
        if (!Failed() && frame->webLayer && op.kind == 9 && op.opacity == 1 && !op.clippedPath && covered &&
            op.transform == std::array<float, 6>{1, 0, 0, 1, 0, 0} && r.width > 0 && r.height > 0 && s.window) {
            const float scale = GetDpiForWindow(s.window) / 96.f;
            const RECT bounds{std::lround(r.x * scale), std::lround(r.y * scale), std::lround((r.x + r.width) * scale),
                              std::lround((r.y + r.height) * scale)};
            liveWeb = s.web.Update(s.window, s.package.webAssets, *frame->webLayer, bounds, s.visible, [&s](bool ok) {
                s.Log(ok ? "web-scene-ready" : "web-scene-failed", ok ? "info" : "error");
                s.Notify();
            });
        } else
            s.web.Reset();
    }
    PaintFrame(c, frame, labels, liveWeb);
    // An input can scroll a new row under a stationary pointer. Re-hit only
    // after an action, never in response to a hover animation itself.
    const bool recheck = !state_->displayed || state_->displayed->processed != frame->processed;
    state_->displayed = frame;
    if (recheck)
        state_->RefreshHover();
    if (const auto* hit = state_->Focused()) {
        if (state_->focusRing && hit->w >= 5 && hit->h >= 5)
            c.DashedRounded({hit->x + 1, hit->y + 1, hit->w - 2, hit->h - 2}, 4, 0x9adfff, 1, 1.5f);
    } else if (state_->focus)
        state_->SetTarget(0, false);
    if (state_->pressed && std::none_of(frame->hits.begin(), frame->hits.end(), [&](const auto& hit) {
            return hit.target == state_->pressed &&
                   (hit.events & (scene::Press | scene::PointerDown | scene::PointerUp));
        }))
        state_->LeaveTarget();
    return true;
}
} // namespace kongdesktop::shell::plugins
