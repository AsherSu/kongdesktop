#pragma once
#include "apps/shell/plugins/widget_host.h"
#include <algorithm>
#include "widget_obstacles.h"

namespace kongdesktop::shell::plugins {
// The native window owns movement. A script cannot initiate a patrol or choose screen coordinates.
class WidgetPatrol {
    static constexpr UINT_PTR Timer = 0x4b4750;
    int direction = 0;
    PatrolObstacles obstacles;
    RECT home{};
    static void Place(HWND hwnd, LONG x, LONG y) {
        SetWindowPos(hwnd, nullptr, x, y, 0, 0, SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOSIZE);
    }
    void Step(WidgetHost& host, HWND hwnd) {
        RECT r{};
        if (!GetWindowRect(hwnd, &r))
            return;
        const auto monitor = MonitorFromRect(&r, MONITOR_DEFAULTTONEAREST);
        MONITORINFO info{sizeof info};
        if (!GetMonitorInfoW(monitor, &info))
            return;
        auto work = info.rcWork;
        const LONG w = r.right - r.left, h = r.bottom - r.top;
        LONG x = r.left + direction * MulDiv(3, GetDpiForWindow(hwnd), 96);
        if (x < work.left || x + w > work.right) {
            const POINT edge{direction > 0 ? info.rcMonitor.right : info.rcMonitor.left - 1, work.bottom - 1};
            const auto adjacent = MonitorFromPoint(edge, MONITOR_DEFAULTTONULL);
            MONITORINFO other{sizeof other};
            if (adjacent && adjacent != monitor && GetMonitorInfoW(adjacent, &other) &&
                other.rcWork.right - other.rcWork.left >= w) {
                work = other.rcWork;
                x = direction > 0 ? work.left : work.right - w;
            } else {
                direction = -direction;
                host.Patrol(direction);
            }
        }
        x = std::clamp(x, work.left, std::max(work.left, work.right - w));
        const auto y = obstacles.Floor(work, x, w, h);
        Place(hwnd, x, y);
        host.PatrolArea(work, x, y, GetDpiForWindow(hwnd));
    }

  public:
    void Stop(WidgetHost& host, HWND hwnd) {
        if (!direction)
            return;
        KillTimer(hwnd, Timer);
        direction = 0;
        host.Patrol(0);
        Place(hwnd, home.left, home.top);
    }
    bool Event(WidgetHost& host, HWND hwnd, UINT message, WPARAM key, LPARAM flags, bool locked, bool visible) {
        if (direction && message == WM_LBUTTONDOWN) {
            Stop(host, hwnd);
            return true;
        }
        if (message == WM_KEYDOWN && GetFocus() == hwnd && !(flags & (1LL << 30))) {
            if (direction && (key == VK_ESCAPE || key == VK_F8)) {
                Stop(host, hwnd);
                return true;
            }
            if (key == VK_F8 && !locked && !host.Failed() && GetKeyState(VK_CONTROL) >= 0 &&
                GetKeyState(VK_MENU) >= 0 && GetWindowRect(hwnd, &home) && SetTimer(hwnd, Timer, 40, nullptr)) {
                direction = 1;
                host.Patrol(direction);
                return true;
            }
        }
        if (message != WM_TIMER || key != Timer)
            return false;
        if (locked || host.Failed())
            Stop(host, hwnd);
        if (direction && visible && GetCapture() != hwnd)
            Step(host, hwnd);
        return true;
    }
};
} // namespace kongdesktop::shell::plugins
