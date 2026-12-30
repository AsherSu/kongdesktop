#include "platform/windows/widget_ui/widget_gpu_presenter.h"
#include "platform/windows/widget_ui/widget_particles.h"
#include "widget_gpu_scene.h"
#include <dcomp.h>
#include <dxgi1_3.h>
#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <thread>
#include <string_view>

namespace kongdesktop::platform::windows {
namespace {
using Microsoft::WRL::ComPtr;
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;
void Check(HRESULT hr) {
    if (FAILED(hr))
        throw hr;
}
struct Device {
    ComPtr<ID3D11Device> gpu;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<IDXGIFactory2> factory;
    ComPtr<ID2D1Device> draw;
    ComPtr<IDCompositionDevice> composition;
    uint64_t id = 0;
    static uint64_t AdapterId(IDXGIAdapter* adapter) {
        DXGI_ADAPTER_DESC desc{};
        Check(adapter->GetDesc(&desc));
        return (uint64_t(uint32_t(desc.AdapterLuid.HighPart)) << 32) | desc.AdapterLuid.LowPart;
    }
    static ComPtr<IDXGIAdapter1> Output(HMONITOR monitor) {
        ComPtr<IDXGIFactory1> list;
        Check(CreateDXGIFactory1(IID_PPV_ARGS(&list)));
        ComPtr<IDXGIAdapter1> adapter;
        for (UINT i = 0; SUCCEEDED(list->EnumAdapters1(i, adapter.ReleaseAndGetAddressOf())); ++i) {
            DXGI_ADAPTER_DESC1 desc{};
            Check(adapter->GetDesc1(&desc));
            if (desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)
                continue;
            ComPtr<IDXGIOutput> output;
            for (UINT j = 0; SUCCEEDED(adapter->EnumOutputs(j, output.ReleaseAndGetAddressOf())); ++j) {
                DXGI_OUTPUT_DESC info{};
                if (SUCCEEDED(output->GetDesc(&info)) && info.Monitor == monitor)
                    return adapter;
            }
        }
        return {};
    }
    explicit Device(IDXGIAdapter* selected = nullptr) {
        const D3D_FEATURE_LEVEL level = D3D_FEATURE_LEVEL_11_0;
        Check(D3D11CreateDevice(selected, selected ? D3D_DRIVER_TYPE_UNKNOWN : D3D_DRIVER_TYPE_HARDWARE, nullptr,
                                D3D11_CREATE_DEVICE_BGRA_SUPPORT, &level, 1, D3D11_SDK_VERSION, &gpu, nullptr,
                                &context));
        ComPtr<IDXGIDevice> dxgi;
        Check(gpu.As(&dxgi));
        ComPtr<IDXGIAdapter> adapter;
        Check(dxgi->GetAdapter(&adapter));
        id = AdapterId(adapter.Get());
        Check(adapter->GetParent(IID_PPV_ARGS(&factory)));
        Check(D2D1CreateDevice(dxgi.Get(), nullptr, &draw));
        Check(DCompositionCreateDevice(dxgi.Get(), IID_PPV_ARGS(&composition)));
    }
};
struct Job {
    WidgetGpuFrame frame;
    unsigned width, height, dpi;
    uint64_t generation;
};
// Timestamp results are polled several frames later. Never force a flush or wait for a query.
struct GpuTimer {
    struct Set {
        ComPtr<ID3D11Query> disjoint, start, end;
        bool pending = false;
    };
    Set queries[4];
    unsigned next = 0;
    bool disabled = false;
    std::optional<double> ms;
    Set* Begin(Device& d) {
        if (disabled)
            return nullptr;
        auto& q = queries[next++ % 4];
        if (!q.disjoint) {
            D3D11_QUERY_DESC span{D3D11_QUERY_TIMESTAMP_DISJOINT, 0}, stamp{D3D11_QUERY_TIMESTAMP, 0};
            if (FAILED(d.gpu->CreateQuery(&span, &q.disjoint)) || FAILED(d.gpu->CreateQuery(&stamp, &q.start)) ||
                FAILED(d.gpu->CreateQuery(&stamp, &q.end))) {
                disabled = true;
                ms.reset();
                return nullptr;
            }
        }
        ms.reset();
        if (q.pending) {
            D3D11_QUERY_DATA_TIMESTAMP_DISJOINT result{};
            UINT64 a = 0, b = 0;
            constexpr UINT flags = D3D11_ASYNC_GETDATA_DONOTFLUSH;
            if (d.context->GetData(q.disjoint.Get(), &result, sizeof result, flags) != S_OK ||
                d.context->GetData(q.start.Get(), &a, sizeof a, flags) != S_OK ||
                d.context->GetData(q.end.Get(), &b, sizeof b, flags) != S_OK)
                return nullptr;
            if (!result.Disjoint && result.Frequency && b >= a)
                ms = 1000. * double(b - a) / double(result.Frequency);
        }
        d.context->Begin(q.disjoint.Get());
        d.context->End(q.start.Get());
        return &q;
    }
    void End(Device& d, Set* q) {
        if (!q)
            return;
        d.context->End(q->end.Get());
        d.context->End(q->disjoint.Get());
        q->pending = true;
    }
};
struct Surface {
    GpuTimer timer;
    ComPtr<IDXGISwapChain2> chain;
    ComPtr<IDCompositionTarget> target;
    ComPtr<IDCompositionDevice> compositor;
    ComPtr<IDCompositionVisual> visual;
    ComPtr<IDCompositionEffectGroup> opacityEffect;
    int opacity = 100;
    ComPtr<ID2D1DeviceContext> dc;
    WidgetCanvas canvas;
    WidgetParticleRenderer particles;
    WidgetSceneRenderer scene;
    HANDLE latency = nullptr;
    uint64_t generation;
    Surface(Device& d, HWND display, const Job& job) : generation(job.generation) {
        DXGI_SWAP_CHAIN_DESC1 desc{};
        desc.Width = job.width;
        desc.Height = job.height;
        desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
        desc.BufferCount = 2;
        desc.SampleDesc.Count = 1;
        desc.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT;
        desc.SwapEffect = DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL;
        desc.Scaling = DXGI_SCALING_STRETCH;
        desc.AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED;
        desc.Flags = DXGI_SWAP_CHAIN_FLAG_FRAME_LATENCY_WAITABLE_OBJECT;
        ComPtr<IDXGISwapChain1> swap;
        Check(d.factory->CreateSwapChainForComposition(d.gpu.Get(), &desc, nullptr, &swap));
        Check(swap.As(&chain));
        Check(chain->SetMaximumFrameLatency(1));
        Check(d.draw->CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE, &dc));
        ComPtr<IDXGISurface> buffer;
        Check(chain->GetBuffer(0, IID_PPV_ARGS(&buffer)));
        const auto props = D2D1::BitmapProperties1(D2D1_BITMAP_OPTIONS_TARGET | D2D1_BITMAP_OPTIONS_CANNOT_DRAW,
                                                   D2D1::PixelFormat(desc.Format, D2D1_ALPHA_MODE_PREMULTIPLIED));
        ComPtr<ID2D1Bitmap1> bitmap;
        Check(dc->CreateBitmapFromDxgiSurface(buffer.Get(), &props, &bitmap));
        dc->SetTarget(bitmap.Get());
        compositor = d.composition;
        Check(d.composition->CreateTargetForHwnd(display, TRUE, &target));
        Check(d.composition->CreateVisual(&visual));
        Check(visual->SetContent(chain.Get()));
        Check(target->SetRoot(visual.Get()));
        Check(d.composition->Commit());
        latency = chain->GetFrameLatencyWaitableObject();
        if (!latency)
            throw E_FAIL;
    }
    ~Surface() {
        if (target && SUCCEEDED(target->SetRoot(nullptr)))
            compositor->Commit();
        if (latency)
            CloseHandle(latency);
    }
    bool Draw(Device& d, const Job& job, double seconds) {
        const auto ready = WaitForSingleObject(latency, 0);
        if (ready == WAIT_TIMEOUT)
            return false;
        if (ready != WAIT_OBJECT_0)
            throw E_FAIL;
        if (opacity != job.frame.opacity) {
            if (!opacityEffect) {
                Check(compositor->CreateEffectGroup(&opacityEffect));
                Check(visual->SetEffect(opacityEffect.Get()));
            }
            Check(opacityEffect->SetOpacity(job.frame.opacity / 100.f));
            Check(compositor->Commit());
            opacity = job.frame.opacity;
        }
        auto query = job.frame.scene ? timer.Begin(d) : nullptr;
        ID2D1Bitmap* image = nullptr;
        if (const auto& p = job.frame.particles) {
            auto pixels = [&](float dip) {
                return static_cast<unsigned>(std::clamp(std::round(dip * job.dpi / 96.f), 1.f, 2048.f));
            };
            image = particles.Render(d.gpu.Get(), d.context.Get(), dc.Get(), *p, pixels(p->bounds.width),
                                     pixels(p->bounds.height), seconds);
        }
        if (job.frame.scene)
            image = scene.Render(d.gpu.Get(), d.context.Get(), dc.Get(), *job.frame.scene, job.dpi, seconds);
        if (!canvas.BeginGpu(dc.Get(), job.width, job.height, job.dpi, image))
            throw E_FAIL;
        job.frame.paint(canvas);
        Check(canvas.EndGpuDraw());
        timer.End(d, query);
        const HRESULT hr = chain->Present(0, DXGI_PRESENT_DO_NOT_WAIT);
        if (hr == DXGI_ERROR_WAS_STILL_DRAWING)
            return false;
        Check(hr);
        return true;
    }
};
} // namespace
struct WidgetGpuPresenter::Slot {
    HWND display, notify;
    HMONITOR monitor = nullptr, activeMonitor = nullptr;
    std::shared_ptr<Device> device; // accessed only by the render worker
    uint64_t estimatedBytes = 0;
    unsigned hz = 60;
    bool visible = true, closed = false, dirty = false, posted = false, failed = false;
    std::shared_ptr<Job> latest;
    WidgetGpuResult result;
    Clock::time_point due{}, last{}, blocked{}, lastRecovery{};
    double time = 0;
    bool transitioning = false;
    std::unique_ptr<Surface> surface; // Render thread only, including destruction.
};
struct WidgetGpuPresenter::Service {
    std::mutex mutex;
    std::condition_variable changed;
    HANDLE wake = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    HANDLE timer = CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
                                          TIMER_MODIFY_STATE | SYNCHRONIZE);
    void Signal() {
        if (wake)
            SetEvent(wake);
        changed.notify_one();
    }
    void Wait(std::unique_lock<std::mutex>& lock, Clock::time_point until) {
        LARGE_INTEGER due{};
        due.QuadPart = -std::max<int64_t>(
            1, std::chrono::duration_cast<std::chrono::nanoseconds>(until - Clock::now()).count() / 100);
        if (!wake || !timer || !SetWaitableTimer(timer, &due, 0, nullptr, nullptr, FALSE)) {
            changed.wait_until(lock, until);
            return;
        }
        HANDLE handles[] = {wake, timer};
        lock.unlock();
        WaitForMultipleObjects(2, handles, FALSE, INFINITE);
        lock.lock();
    }
    bool stop = false;
    std::vector<std::shared_ptr<Slot>> slots;
    std::thread worker;
    static Service& Get() {
        static Service service;
        return service;
    }
    Service() : worker([this] { Run(); }) {}
    ~Service() {
        {
            std::lock_guard guard(mutex);
            stop = true;
        }
        Signal();
        worker.join();
        if (timer)
            CloseHandle(timer);
        if (wake)
            CloseHandle(wake);
    }
    void Notify(Slot& s) {
        if (!s.posted)
            s.posted = PostMessageW(s.notify, Ready, 0, 0) != FALSE;
    }
    void Run() {
        const auto com = CoInitializeEx(nullptr, COINIT_MULTITHREADED);

        std::unique_lock lock(mutex);
        while (!stop) {
            auto deadline = Clock::time_point::max();
            auto selected = slots.end();
            for (auto it = slots.begin(); it != slots.end(); ++it) {
                auto& slot = **it;
                if (slot.closed) {
                    selected = it;
                    break;
                }
                if (!slot.visible || slot.failed || !slot.latest)
                    continue;
                if (!slot.dirty && !slot.transitioning && !slot.latest->frame.Rate(slot.hz))
                    continue;
                if (slot.due < deadline) {
                    deadline = slot.due;
                    selected = it;
                }
            }
            if (selected == slots.end()) {
                changed.wait(lock);
                continue;
            }
            auto slot = *selected;
            auto& s = *slot;
            if (s.closed) {
                slots.erase(selected);
                lock.unlock();
                s.surface.reset();
                s.device.reset();
                lock.lock();
                continue;
            }
            const auto now = Clock::now();
            if (deadline > now) {
                Wait(lock, deadline);
                continue;
            }
            std::rotate(selected, selected + 1, slots.end());
            const auto job = s.latest;
            s.dirty = false;
            const auto rate = job->frame.Rate(s.hz);
            const bool animated = rate || s.transitioning;
            if (animated && s.last.time_since_epoch().count())
                s.time += std::min(rate ? std::max(.12, 1.0 / rate + .03) : .12,
                                   std::chrono::duration<double>(now - s.last).count());
            s.last = animated ? now : Clock::time_point{};
            const double seconds = s.time;
            const auto monitor = s.monitor;
            auto& device = s.device;
            // Keep the device list stable while the UI can enqueue another slot.
            std::vector<std::shared_ptr<Device>> candidates;
            if (!device || monitor != s.activeMonitor)
                for (const auto& item : slots)
                    if (item->device)
                        candidates.push_back(item->device);
            lock.unlock();
            HRESULT error = S_OK;
            bool presented = false;
            try {
                Check(com);
                if (!device || monitor != s.activeMonitor) {
                    auto adapter = Device::Output(monitor);
                    const auto id = adapter ? Device::AdapterId(adapter.Get()) : 0;
                    std::shared_ptr<Device> next;
                    for (const auto& candidate : candidates)
                        if (candidate->id == id) {
                            next = candidate;
                            break;
                        }
                    if (!next)
                        next = std::make_shared<Device>(adapter.Get());
                    if (next != device)
                        s.surface.reset();
                    device = std::move(next);
                    s.activeMonitor = monitor;
                }
                if (!s.surface || s.surface->generation != job->generation) {
                    s.surface.reset();
                    s.surface = std::make_unique<Surface>(*device, s.display, *job);
                }
                presented = s.surface->Draw(*device, *job, seconds);
            } catch (HRESULT hr) {
                error = hr;
            } catch (...) {
                error = E_FAIL;
            }
            const auto end = Clock::now();
            lock.lock();
            if (s.closed)
                continue;
            if (!presented && SUCCEEDED(error)) {
                if (!s.blocked.time_since_epoch().count())
                    s.blocked = now;
                if (end - s.blocked < 2s) {
                    s.dirty = true;
                    s.due = end + 2ms;
                    ++s.result.skipped;
                    continue;
                }
                error = DXGI_ERROR_WAIT_TIMEOUT;
            }
            s.blocked = {};
            if (FAILED(error)) {
                const bool removed = device && FAILED(device->gpu->GetDeviceRemovedReason());
                const bool recoverable = removed || error == D2DERR_RECREATE_TARGET;
                std::vector<std::shared_ptr<Slot>> reset;
                for (auto& item : slots)
                    if ((removed && item->device == device) || item == slot) {
                        reset.push_back(item);
                        if (item->closed)
                            continue;
                        if (recoverable &&
                            (!item->lastRecovery.time_since_epoch().count() || end - item->lastRecovery > 60s)) {
                            item->lastRecovery = end;
                            item->dirty = true;
                            item->due = end + 100ms;
                        } else {
                            item->failed = true;
                            item->result.error = error;
                            Notify(*item);
                        }
                    }
                lock.unlock();
                for (auto& item : reset) {
                    item->surface.reset();
                    if (removed)
                        item->device.reset();
                }
                lock.lock();
                continue;
            }
            if (s.latest->generation != job->generation || s.monitor != monitor || s.failed)
                continue;
            ++s.result.presents;
            s.result.adapter = device->id;
            s.result.reservedBytes = s.estimatedBytes;
            s.transitioning = job->frame.scene && s.surface->scene.Active();
            const auto target = rate ? rate : std::min(s.hz, 60u);
            s.result.targetHz = job->frame.scene ? (s.transitioning ? target : rate) : s.hz;
            s.result.seconds = seconds;
            s.result.cacheHits = s.surface->canvas.LayerHits();
            s.result.cacheBytes = s.surface->canvas.LayerBytes();
            s.result.gpuMs = job->frame.scene ? s.surface->timer.ms : std::nullopt;
            s.result.drawMs = std::chrono::duration<double, std::milli>(end - now).count();
            if (job->frame.accepted)
                s.result.accepted = std::move(job->frame.accepted);
            Notify(s);
            if (!s.dirty && (rate || s.transitioning)) {
                const auto period = std::chrono::nanoseconds(1000000000ll / target);
                if (s.due.time_since_epoch().count() == 0 || now - s.due > period)
                    s.due = now;
                s.due += period;
            }
        }
        for (auto& s : slots) {
            s->surface.reset();
            s->device.reset();
        }
        lock.unlock();
        if (SUCCEEDED(com))
            CoUninitialize();
    }
};
HRESULT WidgetGpuPresenter::Capture(const WidgetGpuFrame& frame, unsigned w, unsigned h, unsigned dpi, double seconds,
                                    WidgetBitmap& out) {
    if (!frame.paint || !w || !h || !dpi || uint64_t(w) * h > 4194304)
        return E_INVALIDARG;
    try {
        Device d;
        ComPtr<ID2D1DeviceContext> dc;
        Check(d.draw->CreateDeviceContext(D2D1_DEVICE_CONTEXT_OPTIONS_NONE, &dc));
        D3D11_TEXTURE2D_DESC desc{
            w, h, 1, 1, DXGI_FORMAT_B8G8R8A8_UNORM, {1, 0}, D3D11_USAGE_DEFAULT, D3D11_BIND_RENDER_TARGET};
        ComPtr<ID3D11Texture2D> color, staging;
        Check(d.gpu->CreateTexture2D(&desc, nullptr, &color));
        ComPtr<IDXGISurface> surface;
        Check(color.As(&surface));
        const auto props = D2D1::BitmapProperties1(D2D1_BITMAP_OPTIONS_TARGET | D2D1_BITMAP_OPTIONS_CANNOT_DRAW,
                                                   D2D1::PixelFormat(desc.Format, D2D1_ALPHA_MODE_PREMULTIPLIED));
        ComPtr<ID2D1Bitmap1> bitmap;
        Check(dc->CreateBitmapFromDxgiSurface(surface.Get(), &props, &bitmap));
        dc->SetTarget(bitmap.Get());
        WidgetParticleRenderer particles;
        ID2D1Bitmap* layer = nullptr;
        if (const auto& p = frame.particles) {
            auto size = [&](float dip) {
                return static_cast<unsigned>(std::clamp(std::round(dip * dpi / 96.f), 1.f, 2048.f));
            };
            const auto pw = size(p->bounds.width), ph = size(p->bounds.height);
            auto initial = *p;
            initial.burst = 0;
            particles.Render(d.gpu.Get(), d.context.Get(), dc.Get(), initial, pw, ph, 0);
            layer = particles.Render(d.gpu.Get(), d.context.Get(), dc.Get(), *p, pw, ph, seconds);
        }
        WidgetSceneRenderer scene;
        if (frame.scene && frame.captureStart) {
            scene.Render(d.gpu.Get(), d.context.Get(), dc.Get(), *frame.captureStart, dpi, 0);
            scene.Render(d.gpu.Get(), d.context.Get(), dc.Get(), *frame.scene, dpi, 0);
        }
        if (frame.scene)
            layer = scene.Render(d.gpu.Get(), d.context.Get(), dc.Get(), *frame.scene, dpi, seconds);
        WidgetCanvas canvas;
        if (!canvas.BeginGpu(dc.Get(), w, h, dpi, layer))
            return E_FAIL;
        frame.paint(canvas);
        Check(canvas.EndGpuDraw());
        dc->SetTarget(nullptr);
        desc.Usage = D3D11_USAGE_STAGING;
        desc.BindFlags = 0;
        desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        Check(d.gpu->CreateTexture2D(&desc, nullptr, &staging));
        d.context->CopyResource(staging.Get(), color.Get());
        D3D11_MAPPED_SUBRESOURCE mapped{};
        out.pixels.resize(size_t(w) * h);
        out.width = w;
        out.height = h;
        Check(d.context->Map(staging.Get(), 0, D3D11_MAP_READ, 0, &mapped));
        for (unsigned row = 0; row < h; ++row)
            std::memcpy(out.pixels.data() + size_t(row) * w,
                        static_cast<const char*>(mapped.pData) + size_t(row) * mapped.RowPitch, w * 4);
        d.context->Unmap(staging.Get(), 0);
        return S_OK;
    } catch (HRESULT hr) {
        return hr;
    } catch (...) {
        return E_FAIL;
    }
}
bool WidgetGpuPresenter::Requested() {
    return WidgetRenderPolicy::Mode() != RenderMode::Software;
}
WidgetGpuPresenter::WidgetGpuPresenter(HWND display, HWND notify) : slot_(std::make_shared<Slot>()) {
    slot_->monitor = MonitorFromWindow(display, MONITOR_DEFAULTTONEAREST);
    slot_->display = display;
    slot_->notify = notify;
    slot_->hz = WidgetRefreshRate(notify);
    auto& service = Service::Get();
    std::lock_guard guard(service.mutex);
    service.slots.push_back(slot_);
}
WidgetGpuPresenter::~WidgetGpuPresenter() {
    auto& service = Service::Get();
    std::lock_guard guard(service.mutex);
    slot_->closed = true;
    service.Signal();
}
void WidgetGpuPresenter::Submit(WidgetGpuFrame frame, unsigned w, unsigned h, unsigned dpi) {
    auto& service = Service::Get();
    std::lock_guard guard(service.mutex);
    auto& s = *slot_;
    if (s.failed || !w || !h || !dpi || !frame.paint)
        return;
    if (w > 16384 || h > 16384) {
        s.failed = true;
        s.result.error = E_OUTOFMEMORY;
        service.Notify(s);
        return;
    }
    // Reserve the two swap buffers plus HDR mip pyramid, composite and instances.
    uint64_t bytes = uint64_t(w) * h * 8 + std::min<uint64_t>(uint64_t(w) * h * 8, 8u << 20);
    if (const auto& p = frame.particles) {
        auto size = [&](float dip) {
            return static_cast<uint64_t>(std::clamp(std::round(dip * dpi / 96.f), 1.f, 2048.f));
        };
        bytes += size(p->bounds.width) * size(p->bounds.height) * 16 + uint64_t(p->count + p->snow) * 48;
    }
    if (const auto& p = frame.scene) {
        auto size = [&](float dip) {
            return static_cast<uint64_t>(std::clamp(std::round(dip * dpi / 96.f), 1.f, 2048.f));
        };
        bytes += size(p->bounds.width) * size(p->bounds.height) * 20 + p->scene->bytes;
    }
    uint64_t total = bytes;
    for (const auto& other : service.slots)
        if (!other->closed && other != slot_)
            total += other->estimatedBytes;
    if (bytes > (64u << 20) || total > (256u << 20)) {
        s.failed = true;
        s.result.error = E_OUTOFMEMORY;
        service.Notify(s);
        return;
    }
    s.estimatedBytes = bytes;
    auto& prev = s.latest;
    const bool resized = !prev || prev->width != w || prev->height != h || prev->dpi != dpi;
    const uint64_t generation = prev ? prev->generation + resized : 1;
    if (resized) {
        s.result.accepted = {};
        s.posted = false;
    }
    prev = std::make_shared<Job>(Job{std::move(frame), w, h, dpi, generation});
    s.dirty = true;
    s.due = Clock::now();
    service.Signal();
}
void WidgetGpuPresenter::RefreshRate(unsigned hz) {
    const auto monitor = MonitorFromWindow(slot_->display, MONITOR_DEFAULTTONEAREST);
    auto& service = Service::Get();
    std::lock_guard guard(service.mutex);
    if (monitor != slot_->monitor) {
        slot_->monitor = monitor;
        slot_->dirty = true;
        slot_->due = Clock::now();
    }
    slot_->hz = std::clamp(hz, 24u, 144u);
    service.Signal();
}
void WidgetGpuPresenter::Visible(bool visible) {
    auto& service = Service::Get();
    std::lock_guard guard(service.mutex);
    if (slot_->visible != visible) {
        slot_->visible = visible;
        slot_->last = {};
        slot_->blocked = {};
        slot_->dirty = true;
        slot_->due = Clock::now();
        service.Signal();
    }
}
bool WidgetGpuPresenter::Take(WidgetGpuResult& result) {
    auto& service = Service::Get();
    std::lock_guard guard(service.mutex);
    if (!slot_->posted)
        return false;
    slot_->posted = false;
    result = std::move(slot_->result);
    return true;
}
} // namespace kongdesktop::platform::windows
