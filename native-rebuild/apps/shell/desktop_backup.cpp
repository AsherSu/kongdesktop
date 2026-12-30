#include "apps/shell/desktop_backup.h"
#include "apps/shell/template_zip.h"
#include "platform/windows/user_data_files.h"
#include "vendor/nlohmann/json.hpp"
#include <commdlg.h>
#include <objbase.h>
#include <array>
#include <fstream>
#include <map>
#include <set>
#include <stdexcept>

namespace kongdesktop::shell {
namespace {
namespace fs = std::filesystem;
namespace stores = platform::windows::user_data;
using Json = nlohmann::json;
using Roots = std::array<fs::path, 2>;
constexpr size_t MaxManifest = 32 * 1024 * 1024;
constexpr const char* Prefixes[] = {"Data/", "Wallpapers/"};

void Check(bool ok) {
    if (!ok)
        throw std::runtime_error("Invalid or inaccessible desktop backup");
}

struct TemporaryDirectory {
    fs::path path;
    bool keep = false;
    explicit TemporaryDirectory(const fs::path& root) {
        GUID id{};
        wchar_t name[40]{};
        Check(SUCCEEDED(CoCreateGuid(&id)) && StringFromGUID2(id, name, 40) != 0);
        path = root / (std::wstring(L".kong-backup-") + name);
        Check(fs::create_directory(path));
    }
    ~TemporaryDirectory() {
        std::error_code ignored;
        if (!keep)
            fs::remove_all(path, ignored);
    }
};

Json Parse(const std::string& text) {
    return Json::parse(text, [](int depth, Json::parse_event_t, Json&) {
        Check(depth <= 32);
        return true;
    });
}
Json ReadJson(const fs::path& path) {
    const auto size = fs::file_size(path);
    Check(size <= MaxManifest);
    std::string bytes(static_cast<size_t>(size), '\0');
    Check(bool(std::ifstream(path, std::ios::binary).read(bytes.data(), bytes.size())));
    return Parse(bytes);
}
void WriteJson(const fs::path& path, const Json& value) {
    std::ofstream out(path, std::ios::binary);
    out << value.dump();
    out.close();
    Check(bool(out));
}

bool Directory(const fs::path& root, const fs::path& relative) {
    auto path = root;
    for (const auto& part : relative) {
        path /= part;
        const auto attributes = GetFileAttributesW(path.c_str());
        if (attributes == INVALID_FILE_ATTRIBUTES) {
            const auto error = GetLastError();
            Check(error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND);
            return false;
        }
        Check((attributes & FILE_ATTRIBUTE_DIRECTORY) && !(attributes & FILE_ATTRIBUTE_REPARSE_POINT));
    }
    return true;
}

bool SafeLeaf(const std::string& leaf) {
    if (leaf.empty() || leaf.size() > 255 || leaf.back() == '.' || leaf.back() == ' ' ||
        leaf.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._- ") != leaf.npos)
        return false;
    const auto stem = leaf.substr(0, leaf.find('.'));
    static const std::set<std::string> devices{"con", "prn", "aux", "nul"};
    return !stem.empty() && stem.back() != ' ' && !devices.count(stem) &&
           !(stem.size() == 4 && (stem.substr(0, 3) == "com" || stem.substr(0, 3) == "lpt") && isdigit(stem[3]));
}

const std::vector<fs::path> Folders[] = {{"", "Plugins", "Plugins/instances", "todo-data/local",
                                          "dynamic-island-preferences.json.tools.images", "DesktopTemplates",
                                          "DesktopTemplates/media", "MusicBackground", "MusicBackground/media",
                                          "MusicBackground/protected", "MusicBackground/protected/media"},
                                         {"", "media", "frames", "posters"}};

std::string Lower(std::string name) {
    for (auto& c : name)
        if (c >= 'A' && c <= 'Z')
            c = static_cast<char>(c + 'a' - 'A');
    return name;
}

const std::set<std::string> mediaTypes{".mp4",  ".webm", ".mov", ".m4v",  ".mkv",  ".avi", ".jpg", ".jpeg", ".png",
                                       ".webp", ".gif",  ".bmp", ".avif", ".tiff", ".tif", ".wmv", ".heic", ".heif"};

bool Owned(size_t root, const fs::path& folder, const std::string& leaf) {
    const auto name = Lower(leaf);
    if (!SafeLeaf(name))
        return false;
    const auto ext = fs::u8path(name).extension().u8string();
    if (root == 1) {
        if (folder == "media")
            return mediaTypes.count(ext) || ext == ".apk";
        if (folder == "frames")
            return name == "frames.json" || (name.rfind("display-", 0) == 0 && ext == ".jpg");
        if (folder == "posters")
            return name.size() > 11 && name.compare(name.size() - 11, 11, "-poster.png") == 0;
        static const std::set<std::string> files{"library.json",         "library.json.bak", "preferences.json",
                                                 "preferences.json.bak", "favorites.json",   "favorites.json.bak",
                                                 "cache-key.bin"};
        return folder.empty() && files.count(name);
    }
    if (folder == "DesktopTemplates")
        return name == "activity.json" || name == "undo.zip" ||
               (name.size() == 40 && ext == ".zip" &&
                name.substr(0, 36).find_first_not_of("0123456789abcdef-") == name.npos);
    if (folder == "DesktopTemplates/media")
        return mediaTypes.count(ext) && name.find_first_not_of("0123456789abcdef") == 64;
    if (folder == "MusicBackground")
        return name == "music-background.json" || name == "music-background.json.bak";
    if (folder == "MusicBackground/media")
        return mediaTypes.count(ext) != 0;
    if (folder == "MusicBackground/protected")
        return name == "cache-key.bin";
    if (folder == "MusicBackground/protected/media")
        return ext == ".apk";
    return stores::OwnedFile(fs::u8path(name).wstring(), fs::path(folder).make_preferred().wstring());
}

struct File {
    size_t root;
    fs::path path;
    std::string Name() const {
        return Prefixes[root] + path.generic_u8string();
    }
    bool IsMoments() const {
        return root == 0 && Lower(path.extension().u8string()) == ".media" &&
               Lower(path.u8string()).rfind("moments-preferences.json", 0) == 0;
    }
};

std::vector<File> Inventory(const Roots& roots, bool requireMedia) {
    std::vector<File> files;
    std::set<std::string> wallMedia, missing;
    for (size_t i = 0; i < roots.size(); ++i) {
        for (const auto& folder : Folders[i]) {
            if (!Directory(roots[i], folder))
                continue;
            for (const auto& entry : fs::directory_iterator(roots[i] / folder)) {
                const auto leaf = Lower(entry.path().filename().u8string());
                if (!Owned(i, folder, leaf))
                    continue;
                if (i == 1 && folder == "media") {
                    if (!wallMedia.count(leaf))
                        continue;
                    missing.erase(leaf);
                }
                const auto attributes = GetFileAttributesW(entry.path().c_str());
                Check(attributes != INVALID_FILE_ATTRIBUTES &&
                      !(attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)));
                if (i == 1 && folder.empty() && (leaf == "library.json" || leaf == "library.json.bak")) {
                    const auto library = ReadJson(entry.path());
                    Check(library.at("items").is_array());
                    for (const auto& item : library.at("items")) {
                        const auto media = Lower(item.at("file").get<std::string>());
                        wallMedia.insert(media);
                        if (requireMedia && leaf == "library.json")
                            missing.insert(media);
                        if (item.contains("coverFile"))
                            wallMedia.insert(Lower(item.at("coverFile").get<std::string>()));
                    }
                }
                files.push_back({i, folder / entry.path().filename()});
            }
        }
    }
    Check(missing.empty());
    return files;
}

void Export(const Roots& roots, const DesktopBackup& job) {
    TemporaryDirectory staging(job.archive.parent_path());
    const auto file = staging.path / "backup.zip";
    template_zip::Writer zip(file, template_zip::Format::Backup);
    Json manifest{{"format", "Kongdesktop"},
                  {"version", 1},
                  {"settings", Parse(job.settings)},
                  {"files", Json::array()},
                  {"dataRoot", roots[0].u8string()}};
    const auto files = Inventory(roots, true);
    std::set<std::string> assets;
    for (const auto& item : files)
        assets.insert(Lower(item.Name()));
    std::map<fs::path, fs::path> photos;
    auto includePhoto = [&](const fs::path& source) {
        const auto found = photos.find(source);
        if (found != photos.end())
            return found->second;
        const auto ext = Lower(source.extension().u8string());
        Check(source.is_absolute() && source.root_name().wstring().size() == 2 &&
              source.wstring().find(L':', 2) == std::wstring::npos && mediaTypes.count(ext));
        const auto drive = GetDriveTypeW(source.root_path().c_str());
        Check(drive == DRIVE_FIXED || drive == DRIVE_REMOVABLE);
        Check(Directory(source.root_path(), source.relative_path().parent_path()));
        const auto attributes = GetFileAttributesW(source.c_str());
        Check(attributes != INVALID_FILE_ATTRIBUTES &&
              !(attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)));
        if (fs::exists(job.archive))
            Check(!fs::equivalent(source, job.archive));
        const auto size = fs::file_size(source);
        const auto hash = template_zip::StreamFile(source, size);
        const File target{0, fs::path("DesktopTemplates/media") / (hash + ext)};
        if (assets.insert(Lower(target.Name())).second) {
            zip.Add(
                target.Name(),
                [&](const template_zip::Sink& sink) { Check(template_zip::StreamFile(source, size, sink) == hash); },
                size);
            manifest["files"].push_back({{"path", target.Name()}, {"size", size}});
        }
        return photos.emplace(source, roots[0] / target.path).first->second;
    };
    for (const auto& item : files) {
        const auto path = roots[item.root] / item.path;
        if (item.IsMoments()) {
            auto prefs = ReadJson(path);
            Check(prefs.at("items").is_array());
            for (auto& value : prefs.at("items"))
                value = includePhoto(fs::u8path(value.get<std::string>())).u8string();
            const auto bytes = prefs.dump();
            zip.Add(item.Name(), [&](const auto& sink) { sink(bytes.data(), bytes.size()); }, bytes.size());
            manifest["files"].push_back({{"path", item.Name()}, {"size", bytes.size()}});
            continue;
        }
        if (fs::exists(job.archive))
            Check(!fs::equivalent(path, job.archive));
        const auto size = fs::file_size(path);
        zip.Add(
            item.Name(),
            [&](const template_zip::Sink& sink) {
                std::ifstream input(path, std::ios::binary);
                std::array<char, 65536> buffer;
                while (input) {
                    input.read(buffer.data(), buffer.size());
                    if (input.gcount())
                        sink(buffer.data(), static_cast<size_t>(input.gcount()));
                }
                Check(input.eof() && !input.bad());
            },
            size);
        manifest["files"].push_back({{"path", item.Name()}, {"size", size}});
    }
    const auto bytes = manifest.dump();
    Check(bytes.size() <= MaxManifest);
    zip.Add("backup.json", [&](const template_zip::Sink& sink) { sink(bytes.data(), bytes.size()); }, bytes.size());
    zip.Finish();
    Check(MoveFileExW(file.c_str(), job.archive.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != FALSE);
}

File ParseFile(const std::string& name) {
    for (size_t i = 0; i < std::size(Prefixes); ++i) {
        if (name.rfind(Prefixes[i], 0) != 0)
            continue;
        const auto path = fs::u8path(name.substr(std::char_traits<char>::length(Prefixes[i])));
        const auto folder = path.parent_path();
        Check(std::find(Folders[i].begin(), Folders[i].end(), folder) != Folders[i].end());
        Check(Owned(i, folder, path.filename().u8string()));
        File file{i, path};
        Check(file.Name() == name && name.find('\\') == name.npos);
        return file;
    }
    throw std::runtime_error("Invalid backup path");
}

void Relocate(const Roots& staged, const Roots& roots, const fs::path& previous, const File& file) {
    if (file.root != 0)
        return;
    const auto path = staged[0] / file.path;
    if (file.path == "application-settings.json" || file.path == "application-settings.json.bak") {
        auto prefs = ReadJson(path);
        if (prefs.contains("wallpaperDirectory")) {
            prefs["wallpaperDirectory"] = roots[1].u8string();
            WriteJson(path, prefs);
        }
    } else if (file.IsMoments()) {
        auto prefs = ReadJson(path);
        Check(prefs.at("items").is_array());
        for (auto& value : prefs.at("items")) {
            const auto ref = fs::u8path(value.get<std::string>());
            Check(ref.parent_path() == previous / "DesktopTemplates/media" &&
                  Owned(0, "DesktopTemplates/media", ref.filename().u8string()));
            const auto asset = fs::path("DesktopTemplates/media") / ref.filename();
            Check(fs::is_regular_file(staged[0] / asset));
            value = (roots[0] / asset).u8string();
        }
        WriteJson(path, prefs);
    }
}

void Restore(const Roots& roots, DesktopBackup& job) {
    template_zip::Reader zip(job.archive, template_zip::Format::Backup);
    std::string bytes;
    zip.Extract("backup.json", MaxManifest, [&](const char* data, size_t n) { bytes.append(data, n); });
    const auto manifest = Parse(bytes);
    const auto& files = manifest.at("files");
    Check(manifest.at("format") == "Kongdesktop" && manifest.at("version") == 1 && files.is_array() &&
          files.size() + 1 == zip.Count());
    const auto settings = manifest.at("settings").dump();
    Check(manifest.at("settings").is_object() && settings.size() <= 4096);
    const auto previous = fs::u8path(manifest.at("dataRoot").get<std::string>());
    TemporaryDirectory data(roots[0]), walls(roots[1]);
    const Roots staged{data.path / "new", walls.path / "new"}, old{data.path / "old", walls.path / "old"};
    for (const auto& dir : staged)
        Check(fs::create_directory(dir));
    std::set<std::string> names;
    for (const auto& row : files) {
        const auto item = ParseFile(row.at("path").get<std::string>());
        const auto path = staged[item.root] / item.path;
        Check(names.insert(item.Name()).second && !fs::exists(path) && row.at("size").is_number_unsigned());
        const auto size = row.at("size").get<uint64_t>();
        fs::create_directories(path.parent_path());
        std::ofstream out(path, std::ios::binary);
        zip.Extract(item.Name(), size, [&](const char* p, size_t n) { Check(bool(out.write(p, n))); });
        out.close();
        Check(bool(out) && fs::file_size(path) == size);
    }
    zip.Close();
    const auto incoming = Inventory(staged, true), current = Inventory(roots, false);
    Check(incoming.size() == names.size());
    for (const auto& item : incoming) {
        Check(names.count(item.Name()) != 0);
        Relocate(staged, roots, previous, item);
    }
    for (const auto& item : current)
        Check(!fs::equivalent(roots[item.root] / item.path, job.archive));
    // Keep the old files on their own volumes until both stores have been published.
    size_t moved = 0, installed = 0;
    try {
        for (const auto& item : current) {
            const auto saved = old[item.root] / item.path;
            fs::create_directories(saved.parent_path());
            Check(MoveFileExW((roots[item.root] / item.path).c_str(), saved.c_str(), MOVEFILE_WRITE_THROUGH) != FALSE);
            ++moved;
        }
        for (const auto& item : incoming) {
            const auto target = roots[item.root] / item.path;
            fs::create_directories(target.parent_path());
            Check(Directory(roots[item.root], item.path.parent_path()));
            Check(MoveFileExW((staged[item.root] / item.path).c_str(), target.c_str(), MOVEFILE_WRITE_THROUGH) !=
                  FALSE);
            ++installed;
        }
    } catch (...) {
        while (installed) {
            const auto& item = incoming[--installed];
            DeleteFileW((roots[item.root] / item.path).c_str());
        }
        while (moved) {
            const auto& item = current[--moved];
            if (!MoveFileExW((old[item.root] / item.path).c_str(), (roots[item.root] / item.path).c_str(),
                             MOVEFILE_WRITE_THROUGH))
                data.keep = walls.keep = true;
        }
        throw;
    }
    job.settings = settings;
}
} // namespace

bool DesktopBackup::Pick(HWND owner) {
    wchar_t filename[32768]{};
    if (!restore) {
        SYSTEMTIME now{};
        GetLocalTime(&now);
        swprintf_s(filename, L"Kongdesktop-%04d%02d%02d-%02d%02d%02d.zip", now.wYear, now.wMonth, now.wDay, now.wHour,
                   now.wMinute, now.wSecond);
    }
    OPENFILENAMEW dialog{};
    dialog.lStructSize = sizeof(dialog);
    dialog.hwndOwner = owner;
    dialog.lpstrFile = filename;
    dialog.nMaxFile = static_cast<DWORD>(std::size(filename));
    dialog.lpstrFilter = L"Kongdesktop (*.zip)\0*.zip\0";
    dialog.lpstrDefExt = L"zip";
    dialog.Flags =
        OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST | OFN_EXPLORER | (restore ? OFN_FILEMUSTEXIST : OFN_OVERWRITEPROMPT);
    if (!(restore ? GetOpenFileNameW(&dialog) : GetSaveFileNameW(&dialog))) {
        Check(CommDlgExtendedError() == 0);
        return false;
    }
    archive = filename;
    Check(_wcsicmp(archive.extension().c_str(), L".zip") == 0);
    return true;
}

void DesktopBackup::Run(const fs::path& data, const fs::path& wallpapers) {
    Check(data.is_absolute() && wallpapers.is_absolute() && archive.is_absolute());
    fs::create_directories(data);
    fs::create_directories(wallpapers);
    const Roots roots{fs::canonical(data), fs::canonical(wallpapers)};
    if (restore)
        Restore(roots, *this);
    else
        Export(roots, *this);
}
} // namespace kongdesktop::shell
