#include "apps/shell/desktop_backup.h"
#include "apps/shell/template_zip.h"
#include "vendor/nlohmann/json.hpp"
#include <fstream>
#include <iostream>
#include <stdexcept>

namespace {
namespace fs = std::filesystem;
using namespace kongdesktop::shell;
void Check(bool value) {
    if (!value)
        throw std::runtime_error("Unexpected desktop backup result");
}
void Write(const fs::path& file, const std::string& text) {
    fs::create_directories(file.parent_path());
    Check(bool(std::ofstream(file, std::ios::binary) << text));
}
std::string Read(const fs::path& file) {
    std::ifstream in(file, std::ios::binary);
    Check(bool(in));
    return {std::istreambuf_iterator<char>(in), {}};
}
void Exercise(const fs::path& root) {
    const auto data = root / L"用户数据", walls = root / L"壁纸";
    const auto prefs = data / "calendar-preferences.json.instance-2.json";
    const auto plugin = data / "Plugins/example.clock.kong";
    const auto widget = data / "Plugins/instances/89fd8f2d-1ec6-4928-8c45-a3c4295ba499.json.settings";
    const auto layout = data / "DesktopTemplates/89fd8f2d-1ec6-4928-8c45-a3c4295ba499.zip";
    const auto movie = walls / "media/custom-video.mp4";
    const auto moments = data / "moments-preferences.json.instance-2.json.media";
    const auto photo = root / L"照片/假期.JPG";
    Write(photo, "original");
    Write(moments, nlohmann::json{{"version", 1}, {"items", {photo.u8string(), photo.u8string()}}}.dump());
    const auto notes = data / "notes.json";
    const auto extra = data / "weather-preferences.json";
    const auto account = data / "Account/session.json";
    const auto unrelated = walls / "media/private.jpg";
    Write(prefs, "calendar");
    Write(plugin, "plugin");
    Write(widget, "widget");
    Write(layout, "layout");
    Write(notes, "notes");
    Write(account, "private");
    Write(unrelated, "not wallpaper");
    Write(walls / "library.json", R"({"version":1,"items":[{"file":"custom-video.mp4"}]})");
    Write(movie, std::string(220000, '\0'));
    DesktopBackup job{root / L"我的备份.zip", false, R"({"language":3,"theme":"dark","scale":80})"};
    job.Run(data, walls);
    const auto bytes = Read(job.archive);
    Check(bytes.find("private") == bytes.npos && bytes.find("Account") == bytes.npos);
    Write(prefs, "changed");
    Write(extra, "new");
    Write(account, "other");
    fs::remove(movie);
    fs::remove(widget);
    Write(photo, "edited");
    bool incomplete = false;
    try {
        job.Run(data, walls);
    } catch (const std::exception&) {
        incomplete = true;
    }
    Check(incomplete && Read(job.archive) == bytes);
    job.restore = true;
    job.settings = "{}";
    job.Run(data, walls);
    Check(Read(prefs) == "calendar" && Read(plugin) == "plugin" && Read(widget) == "widget" &&
          Read(layout) == "layout");
    Check(Read(movie) == std::string(220000, '\0') && Read(account) == "other" && Read(unrelated) == "not wallpaper");
    Check(!fs::exists(extra) && nlohmann::json::parse(job.settings).at("language") == 3);
    const auto restored = nlohmann::json::parse(Read(moments)).at("items");
    const auto copy = fs::u8path(restored.at(0).get<std::string>());
    Check(restored.at(0) == restored.at(1) && copy.parent_path() == data / "DesktopTemplates/media");
    Check(Read(copy) == "original" && Read(photo) == "edited");
    const auto moved = root / L"新目录";
    job.Run(moved, root / L"新壁纸");
    const auto movedCopy =
        fs::u8path(nlohmann::json::parse(Read(moved / moments.filename())).at("items").at(0).get<std::string>());
    Check(movedCopy.parent_path() == moved / "DesktopTemplates/media" && Read(movedCopy) == "original");
    Write(notes, "keep");
    auto reject = [&] {
        bool failed = false;
        try {
            job.Run(data, walls);
        } catch (const std::exception&) {
            failed = true;
        }
        Check(failed && Read(notes) == "keep" && Read(widget) == "widget" && Read(prefs) == "calendar");
    };
    const auto lock = CreateFileW(movie.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    Check(lock != INVALID_HANDLE_VALUE);
    reject();
    CloseHandle(lock);
    auto damaged = bytes;
    damaged.at(damaged.find("calendar", damaged.find("calendar-preferences.json.instance-2.json") + 1)) ^= 1;
    Write(job.archive, damaged);
    reject();
    Write(job.archive, bytes.substr(0, bytes.size() / 2));
    reject();
    for (const std::string path : {"Data/../notes.json", "Data/Account/session.json", "Wallpapers/media/evil.exe",
                                   "Data/notes.json:stream", "Wallpapers/library.json"}) {
        const auto content = path == "Wallpapers/library.json" ? Read(walls / "library.json") : std::string("x");
        template_zip::Writer writer(job.archive, template_zip::Format::Backup);
        const auto manifest =
            nlohmann::json{{"format", "Kongdesktop"},
                           {"version", 1},
                           {"dataRoot", data.u8string()},
                           {"settings", {{"language", 3}, {"theme", "dark"}, {"scale", 80}}},
                           {"files", nlohmann::json::array({{{"path", path}, {"size", content.size()}}})}}
                .dump();
        writer.Add(path, [&](const auto& sink) { sink(content.data(), content.size()); }, content.size());
        writer.Add("backup.json", [&](const auto& sink) { sink(manifest.data(), manifest.size()); }, manifest.size());
        writer.Finish();
        reject();
        Check(!fs::exists(root / "notes.json") && Read(account) == "other");
    }
    const auto small = root / "template.zip";
    template_zip::Writer writer(small);
    writer.Add("template.json", [](const auto& sink) { sink("{}", 2); });
    writer.Finish();
    template_zip::Reader reader(small);
    std::string result;
    reader.Extract("template.json", 2, [&](const char* p, size_t n) { result.append(p, n); });
    Check(result == "{}");
}
} // namespace
int main() {
    const auto root = fs::temp_directory_path() / (L"kong-backup-test-" + std::to_wstring(GetCurrentProcessId()));
    if (!fs::create_directory(root))
        return 1;
    try {
        Exercise(root);
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
    fs::remove_all(root);
    std::cout << "Desktop backup tests passed\n";
}
