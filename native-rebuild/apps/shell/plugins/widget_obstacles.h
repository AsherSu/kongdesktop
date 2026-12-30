#pragma once
#include <windows.h>
#include <oleacc.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <mutex>
#include <thread>
#include <vector>
#pragma comment(lib, "oleacc.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "oleaut32.lib")
namespace kongdesktop::shell::plugins {
// Anonymous screen rectangles only. A stalled Explorer must never block a widget or its shutdown.
class PatrolObstacles {
    struct Snapshot {
        std::mutex mutex;
        std::vector<RECT> boxes;
        ULONGLONG sampled = 0;
        std::atomic<bool> busy = false;
    };
    std::shared_ptr<Snapshot> cache;
    ULONGLONG next = 0;
    static HWND DesktopList() {
        struct Search {
            DWORD process;
            HWND list;
        } search{};
        if (!GetShellWindow() || !GetWindowThreadProcessId(GetShellWindow(), &search.process))
            return nullptr;
        EnumWindows(
            [](HWND hwnd, LPARAM arg) -> BOOL {
                auto& s = *reinterpret_cast<Search*>(arg);
                DWORD pid = 0;
                GetWindowThreadProcessId(hwnd, &pid);
                if (pid != s.process)
                    return TRUE;
                const auto view = FindWindowExW(hwnd, nullptr, L"SHELLDLL_DefView", nullptr);
                if (!view)
                    return TRUE;
                const auto list = FindWindowExW(view, nullptr, L"SysListView32", nullptr);
                if (list && IsWindowVisible(list) && GetWindowThreadProcessId(list, &pid) && pid == s.process) {
                    s.list = list;
                    return FALSE;
                }
                return TRUE;
            },
            reinterpret_cast<LPARAM>(&search));
        return search.list;
    }
    static void Read(std::shared_ptr<Snapshot> state) {
        const auto start = GetTickCount64();
        std::vector<RECT> boxes;
        const auto result = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
        if (SUCCEEDED(result)) {
            const auto list = DesktopList();
            IAccessible* items = nullptr;
            if (list &&
                SUCCEEDED(AccessibleObjectFromWindow(list, static_cast<DWORD>(OBJID_CLIENT), IID_IAccessible,
                                                     reinterpret_cast<void**>(&items))) &&
                items) {
                LONG n = 0;
                if (SUCCEEDED(items->get_accChildCount(&n))) {
                    for (LONG i = 1; i <= std::min(256L, n) && GetTickCount64() - start < 250; ++i) {
                        VARIANT child{};
                        child.vt = VT_I4;
                        child.lVal = i;
                        LONG x = 0, y = 0, w = 0, h = 0;
                        if (items->accLocation(&x, &y, &w, &h, child) == S_OK && w > 0 && h > 0 && w <= 512 &&
                            h <= 512 && x >= -1000000 && x <= 1000000 && y >= -1000000 && y <= 1000000)
                            boxes.push_back({x, y, x + w, y + h});
                    }
                }
                items->Release();
            }
            CoUninitialize();
        }
        {
            std::lock_guard lock(state->mutex);
            state->boxes = std::move(boxes);
            state->sampled = start;
        }
        state->busy = false;
    }

  public:
    static LONG Height(const RECT& work, LONG x, LONG width, LONG height, const std::vector<RECT>& boxes) {
        LONG y = std::max(work.top, work.bottom - height);
        // Walk up overlapping rows. A full column has no clear route, so stay on the normal path.
        for (size_t pass = 0; pass < boxes.size(); ++pass) {
            const LONG old = y;
            for (const auto& box : boxes)
                if (box.left < x + width + 6 && box.right > x - 6 && box.bottom > y - 6 && box.top < y + height + 6) {
                    if (box.top - height - 6 < work.top)
                        return std::max(work.top, work.bottom - height);
                    y = box.top - height - 6;
                }
            if (y == old)
                break;
        }
        return y;
    }
    LONG Floor(const RECT& work, LONG x, LONG width, LONG height) {
        static const auto shared = std::make_shared<Snapshot>();
        if (!cache)
            cache = shared;
        const auto now = GetTickCount64();
        if (now >= next) {
            next = now + 3000;
            if (!cache->busy.exchange(true)) {
                try {
                    std::thread(Read, cache).detach();
                } catch (...) {
                    cache->busy = false;
                }
            }
        }
        std::lock_guard lock(cache->mutex);
        if (now - cache->sampled > 6500)
            return std::max(work.top, work.bottom - height);
        return Height(work, x, width, height, cache->boxes);
    }
};
} // namespace kongdesktop::shell::plugins
