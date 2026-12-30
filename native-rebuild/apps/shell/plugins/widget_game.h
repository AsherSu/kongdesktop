#pragma once
#include <windows.h>
#include <windowsx.h>
#include <mmsystem.h>
#include <array>
#include <atomic>
#include <algorithm>
#include <cmath>
#pragma comment(lib, "winmm.lib")
namespace kongdesktop::shell::plugins {
// Only window-local input. Values are copied under WidgetHost's request mutex.
struct GameControls {
    float x = 0, y = 0;
    unsigned keys = 0, pressed = 0, released = 0;
    bool clicked = false, lifted = false, cancelled = false;
    int wheel = 0;
    std::array<int, 4> work{};
    void Consume() {
        pressed = released = 0;
        clicked = lifted = cancelled = false;
        wheel = 0;
    }
    bool down = false, inside = false, focused = false;
    int direction = 0;
    std::atomic<bool> audible = false;
    void Clear() {
        Consume();
        cancelled = true;
        keys = 0;
        down = inside = focused = false;
        audible = false;
    }
    bool Input(HWND hwnd, UINT message, WPARAM key) {
        if (message == WM_KILLFOCUS || message == WM_CANCELMODE)
            Clear();
        if (message == WM_MOUSEWHEEL && focused && !(GET_KEYSTATE_WPARAM(key) & MK_CONTROL))
            wheel = std::clamp(wheel - GET_WHEEL_DELTA_WPARAM(key), -12000, 12000);
        if (message == WM_SETFOCUS) {
            focused = true;
            audible = true;
        }
        if ((message != WM_KEYDOWN && message != WM_KEYUP) || GetFocus() != hwnd)
            return false;
        constexpr unsigned codes[] = {'A',   'D',     'W',      'S',       VK_LEFT, VK_RIGHT,
                                      VK_UP, VK_DOWN, VK_SPACE, VK_RETURN, 'R',     'P'};
        for (unsigned i = 0; i < std::size(codes); ++i)
            if (codes[i] == key) {
                const unsigned bit = 1u << i;
                if (message == WM_KEYUP) {
                    released |= keys & bit;
                    keys &= ~bit;
                } else if (GetKeyState(VK_CONTROL) < 0 || GetKeyState(VK_MENU) < 0)
                    return false;
                else {
                    pressed |= bit & ~keys;
                    keys |= bit;
                }
                return true;
            }
        return false;
    }
    void Mouse(HWND hwnd, UINT message, LPARAM l, unsigned dpi) {
        if ((message == WM_CAPTURECHANGED || message == WM_CANCELMODE) && down) {
            down = false;
            cancelled = true;
            clicked = false;
        }
        if (message == WM_MOUSELEAVE)
            inside = false;
        if (message != WM_MOUSEMOVE && message != WM_LBUTTONDOWN && message != WM_LBUTTONUP &&
            message != WM_LBUTTONDBLCLK)
            return;
        if (!dpi)
            dpi = GetDpiForWindow(hwnd);
        if (!dpi)
            return;
        RECT client{};
        GetClientRect(hwnd, &client);
        POINT p{GET_X_LPARAM(l), GET_Y_LPARAM(l)};
        x = p.x * 96.f / dpi;
        y = p.y * 96.f / dpi;
        inside = PtInRect(&client, p) != FALSE;
        if (message == WM_LBUTTONDOWN || message == WM_LBUTTONDBLCLK) {
            clicked = true;
            down = true;
        }
        if (message == WM_LBUTTONUP) {
            lifted |= down;
            down = false;
        }
    }
};
// One bounded PCM voice per instance, no filenames or system-wide volume changes.
class GameTone {
    HWAVEOUT device = nullptr;
    WAVEHDR header{};
    std::array<short, 9600> samples{};
    ULONGLONG last = 0;

  public:
    ~GameTone() {
        if (device) {
            waveOutReset(device);
            waveOutUnprepareHeader(device, &header, sizeof header);
            waveOutClose(device);
        }
    }
    void Play(unsigned hz, unsigned ms, unsigned volume) {
        if (!volume || hz < 80 || hz > 4000 || ms < 10 || ms > 400 || volume > 100 || GetTickCount64() - last < 70)
            return;
        last = GetTickCount64();
        if (!device) {
            WAVEFORMATEX format{WAVE_FORMAT_PCM, 1, 24000, 48000, 2, 16, 0};
            if (waveOutOpen(&device, WAVE_MAPPER, &format, 0, 0, CALLBACK_NULL) != MMSYSERR_NOERROR) {
                device = nullptr;
                return;
            }
        }
        if (header.dwFlags & WHDR_PREPARED) {
            if (waveOutUnprepareHeader(device, &header, sizeof header) != MMSYSERR_NOERROR)
                return;
        }
        const auto n = ms * 24u;
        for (unsigned i = 0; i < n; ++i) {
            const double envelope = std::min(1., i / 100.) * (1. - double(i) / n);
            samples[i] = static_cast<short>(std::sin(i * hz * 6.283185307 / 24000.) * volume * 120. * envelope);
        }
        header = {};
        header.lpData = reinterpret_cast<LPSTR>(samples.data());
        header.dwBufferLength = n * 2;
        if (waveOutPrepareHeader(device, &header, sizeof header) == MMSYSERR_NOERROR)
            waveOutWrite(device, &header, sizeof header);
    }
};
} // namespace kongdesktop::shell::plugins
