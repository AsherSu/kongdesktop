#include "apps/shell/desktop_application.h"
#include "apps/shell/desktop_templates.h"
#include "apps/shell/template_zip.h"
#include "core/calendar/calendar_preferences_codec.h"
#include "core/settings/json_settings_codec.h"
#include "core/organizer/organizer_store.h"
#include "core/wallpaper/library.h"
#include "core/wallpaper/playback_preferences.h"
#include "platform/windows/mpv_process_controller.h"
#include "platform/windows/music_provider_http.h"
#include "platform/windows/text_util.h"
#include "vendor/nlohmann/json.hpp"
#include <filesystem>
#include <fstream>
#include <iostream>
#include <set>

namespace {
namespace fs = std::filesystem;
using namespace kongdesktop;
using Json = nlohmann::json;
void Require(bool ok, const char* why) {
    if (!ok)
        throw std::runtime_error(why);
}
void Write(const fs::path& path, const std::string& value) {
    fs::create_directories(path.parent_path());
    std::ofstream stream(path, std::ios::binary);
    Require(bool(stream << value), "fixture write");
}
std::string Read(const fs::path& path) {
    std::ifstream stream(path, std::ios::binary);
    Require(bool(stream), "fixture read");
    return {std::istreambuf_iterator<char>(stream), {}};
}
shell::DesktopApplicationOptions Options(const fs::path& path) {
    shell::DesktopApplicationOptions options;
    options.verification = true;
    options.applicationSettings.dataDirectory = path.u8string();
    options.clockPreferencesPath = (path / "clock.json").u8string();
    options.calendarPreferencesPath = (path / "calendar.json").u8string();
    options.todayTodoPreferencesPath = (path / "today.json").u8string();
    options.dynamicIslandPreferencesPath = (path / "island.json").u8string();
    options.spectrumPreferencesPath = (path / "spectrum.json").u8string();
    options.momentsPreferencesPath = (path / "moments.json").u8string();
    options.wallpaperOptions.root = (path / "wallpapers").u8string();
    return options;
}
void PluginLayouts(const fs::path& root) {
    auto options = Options(root);
    options.performancePreferencesPath = (root / "performance.json").u8string();
    shell::DesktopTemplates library(options);
    const auto plugins = root / "Plugins", instances = plugins / "instances";
    const auto desktop = plugins / "desktop-v2.json", embedded = plugins / "embedded-v2.json";
    const auto activity = root / "DesktopTemplates/activity.json", undo = root / "DesktopTemplates/undo.zip";
    const auto empty = library.Save("No plugins", false);
    auto install = [&](const std::string& id, const std::string& slot) {
        Json manifest{{"apiVersion", 2},
                      {"id", id},
                      {"name", "Test " + id},
                      {"version", "1.0.0"},
                      {"kind", slot.empty() ? "widget" : "extension"},
                      {"entry", "widget.tsx"},
                      {"permissions", Json::array()}};
        if (!slot.empty())
            manifest["slot"] = slot;
        Write(plugins / (id + ".kong"), Json{{"manifest", manifest},
                                             {"size", {320, 152}},
                                             {"license", "test"},
                                             {"source", "fixture"},
                                             {"script", "const widget={render:()=>({type:'text',text:'OK'})}"}}
                                            .dump());
    };
    auto instance = [](int n, const std::string& plugin, const std::string& slot, unsigned number) {
        return Json{{"instanceId", "11111111-2222-3333-4444-55555555555" + std::to_string(n)},
                    {"pluginId", plugin},
                    {"slot", slot},
                    {"name", "Instance " + std::to_string(n)},
                    {"enabled", true},
                    {"number", number}};
    };
    auto first = instance(1, "test.clock", "", 1), second = instance(2, "test.clock", "", 2);
    auto dockA = instance(3, "test.dock", "dock.item@1", 1), dockB = instance(4, "test.dock", "dock.item@1", 2);
    auto island = instance(5, "test.island", "island.compact@1", 1);
    auto disabled = instance(6, "test.disabled", "dock.item@1", 1);
    disabled["enabled"] = false;
    const Json windows{{"version", 2}, {"instances", {first, second}}};
    const Json slots{{"version", 2}, {"instances", {dockB, island, dockA, disabled}}};
    const Json bounds{{"version", 1}, {"enabled", true}, {"locked", true}, {"placed", true},    {"x", 130},
                      {"y", 245},     {"width", 320},    {"height", 152},  {"material", "none"}};
    auto moved = bounds;
    moved["x"] = 856;
    const auto a = instances / (first.at("instanceId").get<std::string>() + ".json");
    const auto b = instances / (second.at("instanceId").get<std::string>() + ".json");
    const auto params = fs::path(a).concat(".settings");
    const Json saved{{"current", "1.0.0"}, {"versions", {{"1.0.0", {{"colour", "private-value"}}}}}};
    install("test.clock", "");
    install("test.dock", "dock.item@1");
    install("test.island", "island.compact@1");
    Write(desktop, windows.dump());
    Write(embedded, slots.dump());
    Write(a, bounds.dump());
    Write(b, moved.dump());
    Write(params, saved.dump());
    Write(fs::path(a).concat(".state"), "private-runtime-data");
    Write(root / "today.json", bounds.dump());
    const auto id = library.Save("Plugin layout", false);
    const auto state = Json::parse(text::Utf8(library.State()));
    const auto& items = state.at("items");
    const auto entry = std::find_if(items.begin(), items.end(), [&](const Json& item) { return item.at("id") == id; });
    Require(entry != items.end() && entry->at("details").at("plugins").size() == 5, "active plugin details");
    const auto& list = entry->at("details").at("plugins");
    Require(list[0].at("x") == 130 && list[1].at("x") == 856 && list[2].at("order") == 1 && list[4].at("order") == 2 &&
                list[0].at("packageName") == "Test test.clock" &&
                state.dump().find("private-value") == std::string::npos,
            "separate instances, positions and per-slot order, no private settings in UI");
    const auto zip = root / "DesktopTemplates" / (id + ".zip");
    Require(Read(zip).find("private-runtime-data") == std::string::npos, "exclude transient plugin data");

    auto altered = slots;
    std::swap(altered["instances"][0], altered["instances"][2]);
    Write(embedded, altered.dump());
    Write(a, moved.dump());
    fs::remove(params);
    Write(root / "today.json", moved.dump());
    const auto previous = library.Save("Before", false);
    const auto status = Read(activity);
    fs::remove(plugins / "test.clock.kong");
    install("test.dock", "island.compact@1");
    const auto command =
        text::Wide(Json{{"version", 1}, {"scope", "desktop-templates"}, {"action", "apply"}, {"id", id}}.dump());
    const auto reply = library.Handle(command, nullptr);
    Require(reply && !reply->empty() && library.pending.empty(), "missing plugins must not schedule a restart");
    const auto notice = Json::parse(text::Utf8(*reply)).at("notice").get<std::string>();
    Require(notice.find("test.clock") != std::string::npos && notice.find("test.dock") != std::string::npos &&
                notice.find("test.disabled") == std::string::npos,
            "report missing and incompatible packages");
    bool blocked = false;
    try {
        library.Apply(id);
    } catch (const std::exception&) {
        blocked = true;
    }
    Require(blocked && Read(a) == moved.dump() && Read(embedded) == altered.dump() && Read(activity) == status &&
                !fs::exists(undo) && Read(root / "today.json") == moved.dump(),
            "preflight must not alter the desktop");
    install("test.clock", "");
    install("test.dock", "dock.item@1");
    const auto lock =
        CreateFileW((root / "today.json").c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    Require(lock != INVALID_HANDLE_VALUE, "lock component after plugin writes");
    blocked = false;
    try {
        library.Apply(id);
    } catch (const std::exception&) {
        blocked = true;
    }
    CloseHandle(lock);
    Require(blocked && Read(a) == moved.dump() && Read(embedded) == altered.dump() && Read(activity) == status &&
                !fs::exists(params) && !fs::exists(undo),
            "failed desktop switch rolls plugin changes back");
    library.Apply(id);
    Require(Json::parse(Read(desktop)) == windows && Json::parse(Read(embedded)) == slots &&
                Json::parse(Read(a)) == bounds && Json::parse(Read(b)) == moved && Json::parse(Read(params)) == saved &&
                Json::parse(Read(root / "today.json")) == bounds,
            "restore components and ordered plugin instances");
    shell::DesktopTemplates reopened(options);
    reopened.Apply("undo");
    Require(Json::parse(Read(activity)).at("id") == previous && Json::parse(Read(a)) == moved &&
                Json::parse(Read(embedded)) == altered && !fs::exists(params),
            "undo restores plugin positions and settings");
    reopened.Apply(empty);
    Require(Json::parse(Read(desktop)).at("instances").empty() && Json::parse(Read(embedded)).at("instances").empty(),
            "empty plugin layout clears active instances");
    reopened.Apply("undo");
    Require(Json::parse(Read(desktop)) == windows && Json::parse(Read(embedded)) == altered,
            "undo empty plugin layout");
    std::string manifest;
    shell::template_zip::Reader(zip).Extract("template.json", 1024 * 1024,
                                             [&](const char* bytes, size_t count) { manifest.append(bytes, count); });
    auto import = [&](const Json& doc) {
        const auto file = root / "fixture.zip";
        shell::template_zip::Writer writer(file);
        const auto data = doc.dump();
        writer.Add("template.json", [&](const auto& sink) { sink(data.data(), data.size()); });
        writer.Finish();
        return reopened.Import(file);
    };
    auto legacy = Json::parse(manifest);
    auto malformed = legacy;
    malformed["plugins"]["desktop"]["instances"][0]["instanceId"] = "../other";
    blocked = false;
    try {
        import(malformed);
    } catch (const std::exception&) {
        blocked = true;
    }
    Require(blocked, "reject untrusted plugin instance paths");
    legacy.erase("plugins");
    reopened.Apply(import(legacy));
    Require(Json::parse(Read(a)) == moved && Json::parse(Read(embedded)) == altered,
            "templates predating plugin layouts keep live instances untouched");
    legacy["components"]["performance"] = bounds;
    legacy["components"]["performance.look"] = {{"version", 1}, {"plugin", "test.renderer"}};
    const auto renderer = import(legacy);
    blocked = false;
    try {
        reopened.Apply(renderer);
    } catch (const std::exception& e) {
        blocked = std::string(e.what()).find("test.renderer") != std::string::npos;
    }
    Require(blocked && !fs::exists(root / "performance.json"), "preflight legacy performance renderer");
    std::cout << "Plugin layout, dependency preflight and undo passed\n";
}
void RoundTrip(const fs::path& root) {
    auto a = root / "source", b = root / "target";
    auto source = Options(a), target = Options(b);
    shell::DesktopTemplates from(source), to(target);
    const fs::path tasks = "todo-data/local/todo-data.json";
    const auto extra = "today.json.instance-1.json";
    const auto widget =
        R"({"version":1,"enabled":true,"locked":true,"material":"acrylic","placed":true,"x":213,"y":195,"width":400,"height":190})";
    const auto todo =
        R"({"version":1,"tasks":[{"id":"a","title":"work","createdAt":0,"updatedAt":0,"revision":9,"reminderAt":0,"recurrence":{"frequency":"monthly","interval":1},"subtasks":[{"id":"s","title":"sub","completed":true}]}],"outbox":[]})";
    const auto previous =
        R"({"version":1,"tasks":[{"id":"b","title":"rest","createdAt":0,"updatedAt":0}],"outbox":[]})";
    const auto empty = from.Save("空桌面", true);
    settings::SettingsSnapshot clock;
    clock.clock.enabled = true;
    clock.clock.Active().x = 310;
    calendar::Preferences calendarSettings;
    calendarSettings.enabled = true;
    calendarSettings.Active()->hasPosition = true;
    calendarSettings.Active()->x = 90;
    std::string encoded;
    Require(settings::JsonSettingsCodec{}.Encode(clock, encoded), "clock fixture");
    Write(a / "clock.json", encoded);
    Require(calendar::CalendarPreferencesCodec{}.Encode(calendarSettings, encoded), "calendar fixture");
    Write(a / "calendar.json", encoded);
    Write(a / extra, widget);
    Write(a / "island.json.tools-settings",
          R"({"version":1,"preferences":{"clipboardEnabled":false,"stashEnabled":true,"clipboardLimit":12}})");
    Write(a / "island.json.tools", "private clipboard history");
    Write(a / "island-display.json", R"({"version":1,"hoverDelayMs":500,"expandedLayout":42})");
    Write(a / tasks, todo);
    Write(a / "photo.jpg", "test-media");
    Write(a / "moments.json.media",
          Json{{"version", 1}, {"items", Json::array({(a / "photo.jpg").u8string()})}}.dump());
    wallpaper::Library library(source.wallpaperOptions.root);
    Require(library.Load().ok, "load source library");
    auto imported = library.ImportLocal((a / "photo.jpg").u8string());
    Require(imported.ok, "import wallpaper");
    Write(a / "wallpapers/preferences.json", Json{{"version", 1},
                                                  {"pauseFullscreen", true},
                                                  {"displays", Json::array({{{"display", "1"},
                                                                             {"wallpaperId", imported.id},
                                                                             {"volume", 42},
                                                                             {"paused", false},
                                                                             {"fit", "cover"}}})}}
                                                 .dump());
    auto package = root / "test.zip";
    from.Export(from.Save("Test A", true), package);
    {
        shell::template_zip::Reader zip(package);
        std::string manifest;
        zip.Extract("template.json", 1024 * 1024, [&](const char* bytes, size_t n) { manifest.append(bytes, n); });
        auto doc = Json::parse(manifest);
        Require(zip.Count() == 2 && doc.at("components").at("clock").is_object(),
                "JSON settings and deduplicated media");
        Require(doc.at("wallpapers").at(imported.id).at("path") ==
                    doc.at("components").at("moments.media").at("items")[0],
                "wallpaper and moments share one ZIP asset");
    }
    auto layout = root / "layout.zip";
    from.Export(from.Save("layout", false), layout);
    Require(Read(layout).find("work") == std::string::npos, "layout must exclude tasks");
    Require(Read(package).find("private clipboard history") == std::string::npos, "exclude clipboard history");
    fs::remove(a / "photo.jpg");
    const auto id = to.Import(package);
    Write(b / tasks, previous);
    Write(b / "today.json.instance-2.json", widget);
    Write(b / "island-display.json", R"({"version":1,"hoverDelayMs":200})");
    const auto item = Json::parse(text::Utf8(to.State())).at("items").at(0);
    Require(item.at("count") == 1, "task count");
    const auto& details = item.at("details");
    Require(details.at("wallpapers").at(0).at("volume") == 42 && details.dump().find("work") == std::string::npos &&
                details.dump().find("assets/") == std::string::npos,
            "display metadata without tasks or asset paths");
    const auto& components = details.at("components");
    Require(std::any_of(components.begin(), components.end(),
                        [](const Json& row) {
                            return row.at("kind") == "today" && row.at("index") == 1 && row.at("x") == 213 &&
                                   row.at("locked") == true;
                        }),
            "instance geometry and parameters");
    {
        Json command{
            {"scope", "desktop-templates"},
            {"version", 1},
            {"action", "customize"},
            {"id", id},
            {"name", "Edited layout"},
            {"apply", false},
            {"papers", Json::array()},
            {"changes",
             Json::array(
                 {{{"kind", "today"}, {"index", 1}, {"values", {{"locked", false}, {"x", 319}, {"material", "none"}}}},
                  {{"kind", "clock"}, {"index", 0}, {"values", {{"color", 0x85a688}, {"alpha", 180}, {"x", 610}}}},
                  {{"kind", "calendar"}, {"index", 0}, {"values", {{"textColor", "#ff7755"}, {"x", 201}}}}})}};
        auto edit = [&] {
            auto response = to.Handle(text::Wide(command.dump()), nullptr);
            Require(response.has_value(), "customize reply");
            return Json::parse(text::Utf8(*response));
        };
        auto saved = edit();
        Require(saved.at("items").size() == 2 && !saved.at("createdId").empty() && to.pending.empty(),
                "customization saves a copy without applying it");
        Require(!fs::exists(b / extra) && Json::parse(Read(b / tasks)) == Json::parse(previous),
                "preview keeps live files");
        auto edited = saved.at("createdId").get<std::string>();
        const auto savedPackage = root / "saved-edit.zip";
        to.Export(edited, savedPackage);
        shell::DesktopTemplates isolated(Options(root / "saved"));
        isolated.Apply(isolated.Import(savedPackage));
        const auto updated = Json::parse(Read(root / "saved" / extra));
        Require(updated.at("x") == 319 && updated.at("locked") == false && updated.at("material") == "none",
                "edited second instance restored");
        const auto time = Json::parse(Read(root / "saved/clock.json")).at("clock");
        const auto face = time.at("profiles").at(time.at("style").get<std::string>());
        Require(face.at("color") == 0x85a688 && face.at("alpha") == 180 && face.at("x") == 610 &&
                    face.at("customColor") == true,
                "clock profile edit");
        const auto cal = Json::parse(Read(root / "saved/calendar.json"));
        Require(cal.at("profiles").at(cal.at("theme").get<std::string>()).at("textColor") == "#ff7755",
                "calendar profile edit");
        Require(Json::parse(Read(root / "saved" / tasks)) == Json::parse(todo), "preserve template tasks");
        command["changes"][0]["values"]["path"] = "invalid";
        Require(edit().at("items").size() == 2, "reject unknown properties");
        command["changes"][0]["values"] = {{"x", 32768}};
        Require(edit().at("items").size() == 2, "reject out-of-bounds coordinates");
        command["changes"][0]["values"] = {{"enabled", true}};
        command["changes"][0]["kind"] = "todo";
        Require(edit().at("items").size() == 2, "reject edits to private todo data");
    }
    to.Apply(id);
    Require(Json::parse(text::Utf8(to.State())).at("activeId") == id, "applied desktop badge");
    fs::remove(b / "DesktopTemplates/activity.json");
    shell::DesktopTemplates legacy(target);
    Require(Json::parse(text::Utf8(legacy.State())).at("activeId") == id,
            "legacy identity matches full settings and relocated wallpaper and moments media");
    Require(Json::parse(Read(b / "clock.json")) == Json::parse(Read(a / "clock.json")), "clock profiles");
    Require(Json::parse(Read(b / "calendar.json")) == Json::parse(Read(a / "calendar.json")), "calendar profiles");
    Require(Json::parse(Read(b / "island.json.tools-settings")) == Json::parse(Read(a / "island.json.tools-settings")),
            "tool preferences");
    Require(Json::parse(Read(b / tasks)) == Json::parse(todo), "tasks, subtasks, recurrence and reminder");
    Require(Json::parse(Read(b / extra)) == Json::parse(widget) && !fs::exists(b / "today.json.instance-2.json"),
            "reconcile widget instances");
    Require(Json::parse(Read(b / "island-display.json")).at("hoverDelayMs") == 500, "island settings");
    auto photo = Json::parse(Read(b / "moments.json.media")).at("items").at(0).get<std::string>();
    Require(Read(fs::u8path(photo)) == "test-media", "asset restored without original");
    to.Apply("undo");
    Require(Json::parse(Read(b / tasks)) == Json::parse(previous) && !fs::exists(b / extra) &&
                fs::exists(b / "today.json.instance-2.json"),
            "undo restores previous state");
    Require(Json::parse(text::Utf8(to.State())).at("undo") == false, "undo is consumed");
    to.Apply(to.Import(layout));
    Require(Json::parse(Read(b / tasks)) == Json::parse(previous), "layout preserves tasks");
    to.Apply(id);
    to.Apply(id);
    wallpaper::Library restored(target.wallpaperOptions.root);
    Require(restored.Load().ok && restored.Items().size() == 1, "repeated apply reuses wallpaper");
    Require(Json::parse(Read(b / tasks)).at("tasks").size() == 1, "no duplicate tasks");
    from.Export(empty, package);
    const auto emptyId = to.Import(package);
    const auto undo = b / "DesktopTemplates/undo.zip";
    const auto priorBackup = Read(undo);
    auto locked = CreateFileW((b / tasks).c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    Require(locked != INVALID_HANDLE_VALUE, "lock target to simulate failed write");
    bool rolledBack = false;
    try {
        to.Apply(emptyId);
    } catch (const std::exception&) {
        rolledBack = true;
    }
    CloseHandle(locked);
    Require(rolledBack && Read(undo) == priorBackup &&
                Json::parse(Read(b / "clock.json")) == Json::parse(Read(a / "clock.json")),
            "partial switch rolls back and retains the previous undo");
    Require(Json::parse(text::Utf8(to.State())).at("activeId") == id, "failed apply retains active desktop");
    to.Apply(emptyId);
    Require(Json::parse(Read(b / tasks)).at("tasks").empty(), "explicit empty task list");
    to.Apply("undo");
    Require(Json::parse(Read(b / tasks)) == Json::parse(todo), "undo empty task list");
    auto corrupt = Read(layout);
    const auto assetOffset = corrupt.find("test-media");
    Require(assetOffset != std::string::npos, "stored ZIP media");
    corrupt[assetOffset] ^= 1;
    Write(package, corrupt);
    bool failed = false;
    try {
        to.Import(package);
    } catch (const std::exception&) {
        failed = true;
    }
    Require(failed && Json::parse(Read(b / tasks)) == Json::parse(todo), "corrupt media rejected");
    std::cout << "Desktop template round trip passed\n";
}

void LocalCovers(const fs::path& root, const fs::path& ui) {
    auto options = Options(root);
    options.dock.preferencesPath = (root / "dock.json").u8string();
    shell::DesktopTemplates library(options);
    const auto image = "data:image/webp;base64," + music::auth::Base64(Read(ui / "assets/black-texture.webp"));
    const auto send = [&](const Json& cmd) {
        auto response = library.Handle(text::Wide(cmd.dump()), nullptr);
        Require(response.has_value(), "local cover reply");
        return Json::parse(text::Utf8(*response));
    };
    const Json save{{"version", 1},     {"scope", "desktop-templates"},
                    {"action", "save"}, {"name", "Local"},
                    {"todos", false},   {"cover", image}};
    Require(save.dump().size() > 8192, "exercise large template save");
    const auto saved = send(save);
    const auto id = saved.at("createdId").get<std::string>();
    const auto& item = saved.at("items").at(0);
    Require(!id.empty() && item.at("id") == id && item.at("cover") == image &&
                item.at("details").at("wallpapers").empty() && item.at("details").at("components").empty(),
            "cover works without wallpaper or widgets");
    const auto file = root / "DesktopTemplates" / (id + ".zip");
    const auto original = Read(file);
    Require(original.find(image) != original.npos, "cover persisted in the template");
    const auto reopened = Json::parse(text::Utf8(shell::DesktopTemplates(options).State()));
    Require(reopened.at("items").at(0) == item && Read(file) == original, "reopening preserves the template");
    for (const auto& invalid : std::vector<Json>{"", "C:/private.png", "https://example.org/image.png", true,
                                                 "data:image/webp;base64,AA==", image.substr(0, image.size() - 4),
                                                 "data:image/svg+xml;base64,AA=="}) {
        auto bad = save;
        bad["cover"] = invalid;
        const auto rejected = send(bad);
        Require(rejected.at("createdId") == "" && rejected.at("items").size() == 1 && rejected.at("activeId") == id,
                "invalid cover cannot create or change a template");
    }
    auto bad = save;
    bad["path"] = "extra";
    Require(send(bad).at("items").size() == 1, "reject extra cover fields");
    auto plain = save;
    plain.erase("cover");
    Write(root / "dock.json",
          R"({"version":1,"enabled":true,"frosted":false,"edge":2,"reflection":true,"reflectionRatio":65,)"
          R"("animationDuration":400,"pinned":["C:\\Private\\Personal.lnk"],"added":[]})");
    const auto noCover = send(plain);
    Require(std::any_of(noCover.at("items").begin(), noCover.at("items").end(),
                        [&](const Json& i) {
                            if (i.at("id") != noCover.at("createdId") || i.contains("cover"))
                                return false;
                            const auto& dock = i.at("details").at("components").at(0);
                            return dock.at("kind") == "dock" && dock.at("edge") == 2 &&
                                   dock.at("reflectionRatio") == 65 && dock.at("animationDuration") == 400 &&
                                   !dock.contains("pinned") && i.dump().find("Personal.lnk") == std::string::npos;
                        }),
            "default cover with Dock appearance and no shortcut paths");
    Require(Read(file) == original, "local snapshot unchanged");
    // Keep a template with unreadable cover metadata visible without repairing
    // or mutating its package while listing the library.
    const std::string damagedId = "28c5ab43-64d9-485c-91fa-1c30b8895310";
    const auto damaged = file.parent_path() / (damagedId + ".zip");
    {
        shell::template_zip::Reader source(file);
        std::string manifest;
        source.Extract("template.json", 2 * 1024 * 1024,
                       [&](const char* bytes, size_t n) { manifest.append(bytes, n); });
        manifest.replace(manifest.find(image), image.size(), "data:image/webp;base64,UklGRg==");
        shell::template_zip::Writer destination(damaged);
        destination.Add("template.json",
                        [&](const shell::template_zip::Sink& sink) { sink(manifest.data(), manifest.size()); });
        destination.Finish();
    }
    const auto before = Read(damaged);
    const auto listing = Json::parse(text::Utf8(library.State()));
    Require(std::any_of(listing.at("items").begin(), listing.at("items").end(),
                        [&](const Json& i) {
                            return i.at("id") == damagedId && !i.contains("cover") &&
                                   i.at("details") == item.at("details");
                        }) &&
                Read(damaged) == before,
            "bad cover falls back without losing or rewriting a template");
    std::cout << "Local template cover, persistence, fallback passed\n";
}

void DesktopLibrary(const fs::path& root) {
    const auto options = Options(root);
    shell::DesktopTemplates library(options);
    const auto state = [&] { return Json::parse(text::Utf8(library.State())); };
    const auto command = [&](const std::string& id, Json extra = Json::object()) {
        Json cmd{{"scope", "desktop-templates"}, {"version", 1}, {"action", "delete"}, {"id", id}};
        cmd.update(extra);
        const auto reply = library.Handle(text::Wide(cmd.dump()), nullptr);
        Require(reply.has_value(), "delete response");
        return Json::parse(text::Utf8(*reply));
    };
    Write(
        root / "today.json",
        R"({"version":1,"enabled":true,"locked":false,"placed":true,"x":84,"y":124,"width":400,"height":190,"material":"acrylic"})");
    const auto a = library.Save("Desktop A", false);
    Require(state().at("activeId") == a, "saving current desktop marks its card");
    const auto b = library.Save("Desktop B", false);
    Require(state().at("activeId") == b, "latest current snapshot replaces the active card");
    library.Apply(a);
    Require(state().at("activeId") == a, "apply replaces active card");
    shell::DesktopTemplates restarted(options);
    Require(Json::parse(text::Utf8(restarted.State())).at("activeId") == a, "active card survives restart");
    restarted.Apply("undo");
    Require(state().at("activeId") == b, "undo restores the previous desktop badge");
    const auto settings = Read(root / "today.json");
    const auto zip = root / "DesktopTemplates" / (a + ".zip");
    auto locked = CreateFileW(zip.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    Require(locked != INVALID_HANDLE_VALUE, "lock deletion fixture");
    auto result = command(a);
    Require(result.at("items").size() == 2 && fs::exists(zip) && result.at("activeId") == b,
            "failed deletion retains both cards and active identity");
    CloseHandle(locked);
    const auto status = root / "DesktopTemplates/activity.json";
    const auto beforeDelete = Read(zip);
    locked = CreateFileW(status.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    Require(locked != INVALID_HANDLE_VALUE, "lock status to simulate metadata failure");
    result = command(a);
    Require(result.at("items").size() == 2 && fs::exists(zip) && Read(zip) == beforeDelete &&
                result.at("activeId") == b,
            "metadata failure restores the selected ZIP and retains active identity");
    CloseHandle(locked);
    result = command(a, {{"path", "extra"}});
    Require(result.at("items").size() == 2 && fs::exists(zip), "delete rejects extra fields");
    result = command("undo");
    Require(result.at("items").size() == 2, "delete cannot target undo backup");
    result = command("../outside");
    Require(result.at("items").size() == 2, "delete cannot escape the template library");
    result = command(a);
    Require(result.at("items").size() == 1 && result.at("activeId") == b && !fs::exists(zip),
            "delete inactive card retains active identity");
    result = command(b);
    Require(result.at("items").empty() && result.at("activeId") == "" && Read(root / "today.json") == settings,
            "delete active card leaves live desktop unchanged");
    Require(command(b).at("items").empty(), "repeat deletion reports a missing template");
    Write(root / "DesktopTemplates/activity.json", "bad status");
    Require(state().at("activeId") == "", "invalid activity does not break an empty library");
    std::cout << "Desktop library badge, persistence, undo and deletion passed\n";
}

void LegacyActivity(const fs::path& root) {
    const auto options = Options(root);
    const auto status = root / "DesktopTemplates/activity.json";
    auto config = Json::parse(
        R"({"version":1,"enabled":true,"locked":false,"placed":true,"x":84,"y":124,"width":400,"height":190,"material":"acrylic"})");
    const auto writeConfig = [&] { Write(root / "today.json", config.dump()); };
    const auto infer = [&] {
        fs::remove(status);
        shell::DesktopTemplates restarted(options);
        return Json::parse(text::Utf8(restarted.State())).at("activeId").get<std::string>();
    };
    writeConfig();
    shell::DesktopTemplates library(options);
    library.Save("Legacy A", false);
    config["x"] = 124;
    writeConfig();
    const auto b = library.Save("Legacy B", false);
    Require(infer() == b && Json::parse(Read(status)).at("id") == b,
            "unique legacy match is persisted without changing live settings");
    config["x"] = 200;
    writeConfig();
    Require(infer().empty(), "different current settings never mark a legacy template");
    config["x"] = 124;
    writeConfig();
    library.Save("Identical snapshot", false);
    Require(infer().empty(), "ambiguous legacy snapshots never select an arbitrary card");
    std::cout << "Legacy desktop identity exact and ambiguous matching passed\n";
}

std::string SaveDesktop(const shell::DesktopApplicationOptions& options, const fs::path& ui) {
    const auto home = fs::u8path(options.applicationSettings.dataDirectory);
    wallpaper::Library library(options.wallpaperOptions.root);
    Require(library.Load().ok, "load local test library");
    auto image = library.ImportLocal((ui / "assets/island-preview/forest.jpg").u8string());
    Require(image.ok, "import test wallpaper");
    std::string primary = "1";
    for (const auto& display : platform::windows::EnumerateMpvDisplays())
        if (display.primary)
            primary = std::to_string(display.id);
    Write(home / "wallpapers/preferences.json", Json{{"version", 1},
                                                     {"pauseFullscreen", true},
                                                     {"displays", Json::array({{{"display", primary},
                                                                                {"wallpaperId", image.id},
                                                                                {"volume", 0},
                                                                                {"paused", false},
                                                                                {"fit", "cover"}}})}}
                                                    .dump());
    Write(
        home / "today.json",
        R"({"version":1,"enabled":true,"locked":false,"placed":true,"x":84,"y":124,"width":400,"height":190,"material":"acrylic"})");
    shell::DesktopTemplates shop(options);
    const auto saved = shop.Handle(
        LR"({"scope":"desktop-templates","version":1,"action":"save","name":"Local desktop","todos":false})", nullptr);
    auto snapshot = Json::parse(text::Utf8(saved.value()));
    const auto source = snapshot.at("createdId").get<std::string>();
    Require(source == snapshot.at("activeId") && !snapshot.contains("published"),
            "save returns the selected template id only");
    return source;
}

void SystemWallpaperTemplates(const fs::path& root, const fs::path& ui) {
    const auto displays = platform::windows::EnumerateMpvDisplays();
    Require(!displays.empty(), "system wallpaper test requires a display");
    const auto& screen = displays.front();
    const auto home = root / "windows-source", target = root / "windows-target";
    const auto path = home / "PrivateWallpaperCache";
    Write(path, Read(ui / "assets/island-preview/forest.jpg") + "private-trailing-data");
    auto image = path;
    int reads = 0;
    auto reader = [&](const RECT& bounds, bool* cover) -> std::optional<std::wstring> {
        if (!EqualRect(&screen.bounds, &bounds))
            return std::nullopt;
        ++reads;
        *cover = false;
        return image.wstring();
    };
    shell::DesktopTemplates source(Options(home), reader), customer(Options(target), reader);
    const auto save = [&](bool optOut) {
        Json cmd{
            {"scope", "desktop-templates"}, {"version", 1}, {"action", "save"}, {"name", "Sample"}, {"todos", false}};
        if (optOut)
            cmd["systemWallpaper"] = false;
        const auto state = Json::parse(text::Utf8(source.Handle(text::Wide(cmd.dump()), nullptr).value()));
        for (const auto& item : state.at("items"))
            if (item.at("id") == state.at("createdId"))
                return Json(item);
        throw std::runtime_error("missing saved template");
    };
    Require(save(true).at("details").at("wallpapers").empty() && reads == 0, "opt-out skips Windows entirely");
    auto saved = save(false);
    const auto& paper = saved.at("details").at("wallpapers").at(0);
    Require(paper.at("display") == std::to_string(screen.id) && paper.at("fit") == "contain" &&
                paper.at("source") == "local" && paper.contains("thumbnail"),
            "Windows wallpaper saved for its display");
    Require(!fs::exists(home / "wallpapers/preferences.json") && !fs::exists(home / "wallpapers/library.json"),
            "saving does not edit playback or import Windows wallpaper");
    for (const auto& entry : fs::directory_iterator(home / "DesktopTemplates"))
        Require(entry.path().extension() != ".jpg", "temporary wallpaper removed");
    fs::remove(path);
    const auto copy = root / "desktop.zip";
    source.Export(saved.at("id").get<std::string>(), copy);
    const auto id = customer.Import(copy);
    customer.Apply(id);
    const auto prefs = target / "wallpapers/preferences.json";
    const auto row = Json::parse(Read(prefs)).at("displays").at(0);
    wallpaper::Library library((target / "wallpapers").u8string());
    Require(library.Load().ok && library.Find(row.at("wallpaperId")).has_value() &&
                row.at("display") == std::to_string(screen.id) && row.at("fit") == "contain" && reads == 1,
            "recipient imports the embedded wallpaper and undo never captures Windows");
    customer.Save("Already applied", false);
    Require(reads == 1, "Kongdesktop wallpaper takes precedence");
    customer.Apply("undo");
    Require(!fs::exists(prefs), "undo restores absence of a playback override");
    Require(save(false).at("details").at("wallpapers").empty(), "missing wallpaper still allows saving");
    image = home / "wallpapers/frames/display-1-123.jpg";
    Write(image, Read(ui / "assets/island-preview/forest.jpg"));
    Require(save(false).at("details").at("wallpapers").empty(), "never share a managed sign-in still");
    std::cout << "Windows wallpaper fallback, privacy, publication, playback preferences and undo passed\n";
}

void EditorFixture(const fs::path& root, const fs::path& ui) {
    auto options = Options(root);
    options.organizerPreferencesPath = (root / "organizer.json").u8string();
    options.desktopIconsPreferencesPath = (root / "icons.json").u8string();
    std::string encoded;
    auto collections = organizer::Defaults();
    Require(organizer::Encode(collections, encoded), "write organizer");
    Write(root / "organizer.json", encoded);
    Write(
        root / "icons.json",
        R"({"version":1,"enabled":true,"enableAutoHide":true,"autoHideDelay":5,"showIconsOnAnyInput":true,"manuallyHidden":false})");
    Write(
        root / "island.json",
        R"({"version":1,"enabled":true,"locked":false,"placed":false,"x":0,"y":0,"width":260,"height":48,"material":"none"})");
    Write(
        root / "island-display.json",
        R"({"version":1,"expandedLayout":1,"hoverDelayMs":300,"screen":-1,"shape":"capsule","size":"standard","material":"none","hoverExpand":true,"autoHide":true})");
    settings::SettingsSnapshot time;
    time.clock.enabled = true;
    time.clock.Active().x = 640;
    Require(settings::JsonSettingsCodec{}.Encode(time, encoded), "write clock");
    Write(root / "clock.json", encoded);
    calendar::Preferences calendar;
    calendar.enabled = true;
    calendar.Active()->hasPosition = true;
    calendar.Active()->x = 100;
    calendar.Active()->y = 420;
    Require(calendar::CalendarPreferencesCodec{}.Encode(calendar, encoded), "write calendar");
    Write(root / "calendar.json", encoded);
    SaveDesktop(options, ui);
    shell::DesktopTemplates shop(options);
    const std::set<std::string> actions{"list", "save", "apply", "customize", "delete", "undo"};
    std::string command;
    while (std::getline(std::cin, command)) {
        const auto cmd = Json::parse(command);
        Require(actions.count(cmd.at("action").get<std::string>()) != 0, "unexpected test command");
        auto reply = shop.Handle(text::Wide(command), nullptr);
        Require(reply.has_value(), "template reply");
        if (!shop.pending.empty()) {
            const auto id = shop.pending;
            shop.pending.clear();
            const auto notice = shop.Apply(id);
            reply = shop.State(notice, true, id == "undo" ? "" : id);
        }
        std::cout << text::Utf8(*reply) << std::endl;
    }
}

} // namespace
int main(int argc, char** argv) {
    try {
        wchar_t path[32768]{};
        GetModuleFileNameW(nullptr, path, 32768);
        auto root = fs::path(path).parent_path() / "verification" / "templates" /
                    (std::to_string(GetCurrentProcessId()) + "-" + std::to_string(GetTickCount64()));
        fs::create_directories(root);
        if (argc == 2 && std::string(argv[1]) == "--editor-fixture")
            EditorFixture(root, fs::path(path).parent_path() / "ui");
        else if (argc == 3 && std::string(argv[1]) == "--import") {
            auto options = Options(root);
            shell::DesktopTemplates library(options);
            auto id = library.Import(fs::absolute(fs::u8path(argv[2])));
            std::cout << library.Apply(id) << std::endl;
        } else {
            PluginLayouts(root / "plugin-layouts");
            RoundTrip(root);
            LocalCovers(root / "covers", fs::path(path).parent_path() / "ui");
            DesktopLibrary(root / "library");
            LegacyActivity(root / "legacy");
            SystemWallpaperTemplates(root, fs::path(path).parent_path() / "ui");
        }
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
