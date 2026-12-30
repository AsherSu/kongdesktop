// Real session protocols with isolated storage. No installed profile is opened.
#include "apps/shell/desktop_application.h"
#include "core/wallpaper/library.h"
#include <filesystem>

int main() {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    wchar_t exe[32768]{};
    GetModuleFileNameW(nullptr, exe, 32768);
    const auto root = std::filesystem::path(exe).parent_path() / L"hub-test-data" /
                      (std::to_wstring(GetCurrentProcessId()) + L"-" + std::to_wstring(GetTickCount64()));
    if (!std::filesystem::create_directories(root))
        return 2;
    auto file = [&](const char* name) { return (root / name).u8string(); };
    kongdesktop::shell::DesktopApplicationOptions o;
    o.verification = true;
    o.applicationSettings.dataDirectory = root.u8string();
    o.applicationSettings.preferencesPath = file("application.json");
    o.wallpaperOptions.root = file("wallpapers");
    kongdesktop::wallpaper::Library library(o.wallpaperOptions.root);
    const auto sample = root.parent_path().parent_path() / L"ui/assets/island-preview/forest.jpg";
    if (!library.Load().ok || !library.ImportLocal(sample.u8string()).ok)
        return 3;
    o.glassSettingsPath = file("glass.json");
    o.clockPreferencesPath = file("clock.json");
    o.calendarPreferencesPath = file("calendar.json");
    o.performancePreferencesPath = file("performance.json");
    o.pomodoroPreferencesPath = file("pomodoro.json");
    o.countdownPreferencesPath = file("countdown.json");
    o.momentsPreferencesPath = file("moments.json");
    o.spectrumPreferencesPath = file("spectrum.json");
    o.almanacPreferencesPath = file("almanac.json");
    o.todayTodoPreferencesPath = file("todayTodo.json");
    o.weatherPreferencesPath = file("weather.json");
    o.organizerPreferencesPath = file("organizer.json");
    o.radial.preferencesPath = file("radial.json");
    o.dock.preferencesPath = file("dock.json");
    o.dynamicIslandPreferencesPath = file("dynamicIsland.json");
    o.desktopIconsPreferencesPath = file("icons.json");
    o.taskbarPaths.stateFile = file("taskbar.json");
    o.minimizePreferencesPath = file("minimize.json");
    o.musicDesktop.path = file("music.json");
    o.notesPath = file("notes.json");
    o.notesWidgetPath = file("notes-widget.json");
    kongdesktop::shell::DesktopApplication app(GetModuleHandleW(nullptr), std::move(o));
    return app.Run();
}
