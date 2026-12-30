#include "apps/shell/plugins/widget_catalog.h"
#include "widget_contract.h"
#include "platform/windows/widget_ui/widget_gpu_resources.h"
#include "plugin_settings.h"
#include "widget_scene.h"
#include "platform/windows/local_settings_file_store.h"
#include "platform/windows/text_util.h"
#include "vendor/nlohmann/json.hpp"
#include "bundled_widget_fixture.h"
#include <algorithm>
#include <filesystem>
#include <regex>
#include <map>
#include <windows.h>
#include <bcrypt.h>
#include <wincrypt.h>
namespace kongdesktop::shell::plugins {
using Json = nlohmann::json;
namespace fs = std::filesystem;
namespace {
std::string Digest(const std::string& bytes) {
    BCRYPT_ALG_HANDLE algorithm = nullptr;
    if (BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0) < 0)
        throw std::runtime_error("SHA-256 unavailable");
    unsigned char digest[32]{};
    const auto status = BCryptHash(algorithm, nullptr, 0, reinterpret_cast<PUCHAR>(const_cast<char*>(bytes.data())),
                                   static_cast<ULONG>(bytes.size()), digest, sizeof(digest));
    BCryptCloseAlgorithmProvider(algorithm, 0);
    if (status < 0)
        throw std::runtime_error("SHA-256 failed");
    constexpr char hex[] = "0123456789abcdef";
    std::string result;
    for (const auto byte : digest) {
        result += hex[byte >> 4];
        result += hex[byte & 15];
    }
    return result;
}
bool Integrity(const Json& doc, std::map<std::string, std::string>* web = nullptr) {
    const bool required = doc.at("manifest").contains("requires") &&
                          std::find(doc["manifest"]["requires"].begin(), doc["manifest"]["requires"].end(),
                                    "package.integrity") != doc["manifest"]["requires"].end();
    if (!doc.contains("integrity"))
        return !required && !web;
    const auto& info = doc["integrity"];
    if (!info.is_object() || info.size() != 1 || !info.at("sha256").is_object())
        return false;
    const auto& hashes = info["sha256"];
    if (doc.at("manifest").value("kind", "") == "theme") {
        return hashes.size() == 3 && hashes.at("manifest.json") == Digest(doc.at("manifest").dump()) &&
               hashes.at("theme.json") == Digest(doc.at("theme").dump()) &&
               hashes.at("LICENSE") == Digest(doc.at("license").get<std::string>());
    }
    Json config = {{"size", doc.at("size")}};
    if (doc.contains("material"))
        config["material"] = doc["material"];
    std::map<std::string, std::string> files{{"manifest.json", doc.at("manifest").dump()},
                                             {"widget.tsx", doc.at("source").get<std::string>()},
                                             {"widget.js", doc.at("script").get<std::string>()},
                                             {"LICENSE", doc.at("license").get<std::string>()},
                                             {"widget-config.json", config.dump()}};
    if (doc.contains("gpu"))
        files["gpu.json"] = doc.at("gpu").get<std::string>();
    if (doc.contains("settings"))
        files["settings.json"] = doc.at("settings").dump();
    if (doc.contains("sourceInfo"))
        files["source-info.json"] = doc["sourceInfo"].dump();
    if (doc.contains("modules"))
        for (const auto& module : doc["modules"].items())
            files[module.key()] = module.value().get<std::string>();
    if (doc.contains("assets"))
        for (const auto& asset : doc["assets"].items()) {
            const auto& encoded = asset.value().get_ref<const std::string&>();
            DWORD size = 0;
            constexpr DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT;
            if (!CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()), flags, nullptr, &size,
                                      nullptr, nullptr))
                return false;
            std::string bytes(size, '\0');
            if (!CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()), flags,
                                      reinterpret_cast<BYTE*>(bytes.data()), &size, nullptr, nullptr))
                return false;
            bytes.resize(size);
            files[asset.key()] = std::move(bytes);
        }
    if (doc.contains("web")) {
        if (!doc["web"].is_object() || doc["web"].size() > 128)
            return false;
        static const std::regex pathPattern(
            R"(web/[a-z0-9_-]+(/[a-z0-9_-]+)*\.(html|js|mjs|css|json|glb|gltf|bin|png|jpg|jpeg|webp|svg|woff2?))");
        size_t total = 0;
        for (const auto& asset : doc["web"].items()) {
            if (asset.key().size() > 192 || !std::regex_match(asset.key(), pathPattern) || !asset.value().is_string())
                return false;
            const auto& encoded = asset.value().get_ref<const std::string&>();
            DWORD decodedSize = 0;
            if (encoded.size() > 12 * 1024 * 1024 ||
                !CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()),
                                      CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT, nullptr, &decodedSize, nullptr,
                                      nullptr) ||
                decodedSize > 8 * 1024 * 1024)
                return false;
            std::string decoded(decodedSize, '\0');
            if (!CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()),
                                      CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT,
                                      reinterpret_cast<BYTE*>(decoded.data()), &decodedSize, nullptr, nullptr))
                return false;
            decoded.resize(decodedSize);
            total += decoded.size();
            if (total > 16 * 1024 * 1024)
                return false;
            if (asset.key().size() >= 5 && asset.key().compare(asset.key().size() - 5, 5, ".html") == 0) {
                const std::string html = decoded;
                if (std::regex_search(html, std::regex(R"(<\s*(iframe|object|embed)\b|https?://)", std::regex::icase)))
                    return false;
            }
            files[asset.key()] = std::move(decoded);
        }
        if (std::none_of(files.begin(), files.end(), [](const auto& item) {
                return item.first.size() > 5 && item.first.compare(0, 4, "web/") == 0 &&
                       item.first.compare(item.first.size() - 5, 5, ".html") == 0;
            }))
            return false;
    }
    if (hashes.size() != files.size())
        return false;
    for (const auto& file : files)
        if (!hashes.contains(file.first) || hashes[file.first] != Digest(file.second))
            return false;
    if (web)
        for (const auto& asset : doc.at("web").items())
            web->emplace(asset.key(), std::move(files.at(asset.key())));
    return true;
}
} // namespace
unsigned Package::Requested() const {
    unsigned mask = 0;
#define KONG_FIELD(id, group, key, fixture)                                                                            \
    if (group)                                                                                                         \
        mask |= 1u << (id - 1);
#include "widget_fields.inc"
#undef KONG_FIELD
#define KONG_ACTION(id, member, permission, name)                                                                      \
    if (member)                                                                                                        \
        mask |= 1u << (id - 1);
#include "widget_actions.inc"
#undef KONG_ACTION
    return mask;
}
unsigned WidgetCatalog::ReadDenied(const std::string& profile, const std::string& id) {
    const auto file = fs::u8path(profile) / "Plugins" / fs::u8path(id + ".access.json");
    const auto attrs = GetFileAttributesW(file.c_str());
    constexpr unsigned denyAll = 0x3fffffffu;
    if (attrs == INVALID_FILE_ATTRIBUTES)
        return GetLastError() == ERROR_FILE_NOT_FOUND ? 0 : denyAll;
    if (attrs & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_DEVICE))
        return denyAll;
    std::string text;
    if (!platform::windows::LocalSettingsFileStore{}.ReadBounded(file.u8string(), 512, text))
        return denyAll;
    const auto access = Json::parse(text, nullptr, false);
    if (!access.is_object() || !access.contains("id") || access["id"] != id || !access.contains("denied") ||
        !access["denied"].is_number_unsigned() || access["denied"] > denyAll)
        return denyAll;
    return access["denied"].get<unsigned>();
}
static std::optional<Package> ParsePackage(const std::string& bytes, std::string* unsupported, bool bundled) {
    if (unsupported)
        unsupported->clear();
    if (bytes.empty() || bytes.size() > MaxPackageBytes)
        return {};
    try {
        auto doc = Json::parse(bytes, [](int depth, Json::parse_event_t, Json&) {
            if (depth > 10)
                throw std::invalid_argument("package depth");
            return true;
        });
        const bool hasWebAssets = doc.is_object() && doc.contains("web");
        if (!doc.is_object() || (!doc.contains("gpu") && !doc.contains("web") && bytes.size() > 1048576))
            return {};
        const auto& m = doc.at("manifest");
        if (!m.is_object() || !m.at("apiVersion").is_number_integer())
            return {};
        if (m.at("apiVersion") != 2) {
            if (unsupported)
                *unsupported = "apiVersion " + m.at("apiVersion").dump();
            return {};
        }
        const bool requiresFeatures = m.contains("requires");
        const bool isTheme = m.value("kind", "") == "theme";
        const bool extension = isTheme || m.value("kind", std::string{}) == "extension";
        if (!isTheme && (!doc.at("script").is_string() || doc.at("script") == ""))
            return {};
        const auto slot = extension ? m.at("slot").get<std::string>() : std::string{};
        static const auto slots = Json::parse(WidgetContract).at("slots");
        const auto spec = std::find_if(slots.begin(), slots.end(), [&](const Json& s) {
            return s.at("id").get<std::string>() + "@" + s.at("version").dump() == slot;
        });
        if (extension && (spec == slots.end() || isTheme != (spec->value("kind", "") == "theme")))
            return {};
        if (m.size() != (requiresFeatures ? 8u : 7u) + (extension ? 1u : 0u))
            return {};
        if (requiresFeatures) {
            static const auto features = Json::parse(WidgetContract).at("features");
            const auto& required = m.at("requires");
            if (!required.is_array() || required.size() > features.size())
                return {};
            for (const auto& name : required) {
                if (!name.is_string() || std::count(required.begin(), required.end(), name) != 1)
                    return {};
                if (std::find(features.begin(), features.end(), name) == features.end()) {
                    const auto& key = name.get_ref<const std::string&>();
                    if (unsupported && key.size() <= 64 && std::regex_match(key, std::regex("[A-Za-z0-9._-]+")))
                        *unsupported = key;
                    return {};
                }
            }
        }
        Package p{m.at("id").get<std::string>(), m.at("name").get<std::string>(), m.at("version").get<std::string>(),
                  doc.dump()};
        if (bundled) {
            if (p.id != "kong.widget-fixture" || !doc.contains("integrity"))
                return {};
        } else if (p.id.rfind("kong.", 0) == 0)
            return {};
        if (requiresFeatures) {
            const auto& list = m.at("requires");
            auto has = [&](const char* key) { return std::find(list.begin(), list.end(), key) != list.end(); };
            p.gameInput = has("input.game");
            p.roam = has("desktop.roam");
            p.tone = has("audio.tone");
            p.webTransparent = has("paint.webSceneTransparent");
            if ((p.gameInput || p.roam || p.tone) && extension)
                return {};
            if (p.roam && !p.gameInput)
                return {};
            if (p.webTransparent && (!hasWebAssets || extension))
                return {};
        }
        if (isTheme) {
            if (doc.size() != 4 || !doc.contains("integrity") || bytes.size() > 65536 || !Integrity(doc) ||
                m.at("entry") != "theme.json" || requiresFeatures || !m.at("permissions").empty())
                return {};
            const auto& v = doc.at("theme");
            const auto color = [](const Json& j) {
                return j.is_string() && std::regex_match(j.get<std::string>(), std::regex("#[A-Fa-f0-9]{6}"));
            };
            if (v.size() != (slot == "island.theme@1" ? 7u : 4u) || !color(v.at("background")) ||
                !color(v.at("accent")) || !v.at("opacity").is_number_unsigned() || v.at("opacity") > 100)
                return {};
            if (slot == "dock.theme@1") {
                if (!v.at("radius").is_number_unsigned() || v.at("radius") > 50)
                    return {};
            } else if ((v.at("speed") != "slow" && v.at("speed") != "normal" && v.at("speed") != "fast") ||
                       (v.at("shape") != "capsule" && v.at("shape") != "rounded" && v.at("shape") != "square" &&
                        v.at("shape") != "attached") ||
                       (v.at("bounce") != "subtle" && v.at("bounce") != "normal" && v.at("bounce") != "bouncy") ||
                       (v.at("motion") != "spring" && v.at("motion") != "smooth" && v.at("motion") != "snappy"))
                return {};
            p.slot = slot;
            p.extension = true;
            p.theme = v.dump();
        } else {
            p.slot = slot;
            if (doc.contains("settings")) {
                if (!requiresFeatures || !doc.contains("integrity") || !ValidSettings(doc.at("settings")) ||
                    std::find(m.at("requires").begin(), m.at("requires").end(), "settings.schema") ==
                        m.at("requires").end())
                    return {};
                p.schema = doc.at("settings").dump();
            }
            if (doc.size() != 5u + doc.count("gpu") + doc.count("settings") + doc.count("assets") + doc.count("web") +
                                  doc.count("material") + doc.count("sourceInfo") + doc.count("integrity") +
                                  doc.count("modules") ||
                (!extension && m.at("kind") != "widget") || m.at("entry") != "widget.tsx" ||
                !doc.at("source").is_string() || doc.at("source").get_ref<const std::string&>().size() > 32768 ||
                !doc.at("license").is_string() || !doc.at("size").is_array() || doc.at("size").size() != 2)
                return {};
            for (const auto& n : doc.at("size"))
                if (!n.is_number_integer() || n < 80 || n > 1024)
                    return {};
            if (doc.contains("material")) {
                const auto& material = doc.at("material");
                if (!material.is_object() || material.size() != 2 ||
                    (material.at("type") != "glass" && material.at("type") != "none") ||
                    !material.at("fallback").is_string())
                    return {};
                const auto color = material.at("fallback").get<std::string>();
                if (!std::regex_match(color, std::regex("#[0-9a-fA-F]{8}")))
                    return {};
                p.materialFallback = static_cast<uint32_t>(std::stoul(color.substr(1), nullptr, 16));
                p.glass = material.at("type") == "glass";
            }
            if (doc.contains("sourceInfo")) {
                const auto& info = doc.at("sourceInfo");
                if (!info.is_object() || info.size() != 1 || !info.at("origins").is_array() ||
                    info.at("origins").size() > 8)
                    return {};
                for (const auto& origin : info.at("origins")) {
                    if (!origin.is_object() || origin.size() != 3 || !origin.at("id").is_string() ||
                        !origin.at("name").is_string() || !origin.at("version").is_string())
                        return {};
                    if (!std::regex_match(origin.at("id").get<std::string>(),
                                          std::regex(R"([a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+)")) ||
                        origin.at("id").get_ref<const std::string&>().size() > 64 ||
                        !std::regex_match(origin.at("version").get<std::string>(),
                                          std::regex(R"([0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5})")) ||
                        text::Wide(origin.at("name").get<std::string>()).size() > 48)
                        return {};
                }
            }
            if (doc.contains("assets")) {
                const auto assets = doc.at("assets").dump();
                if (!scene::kong_scene_assets(nullptr, assets.data(), assets.size(), 0, nullptr, nullptr))
                    return {};
            }
            if (doc.contains("web")) {
                if (doc.contains("gpu"))
                    return {};
                if (!requiresFeatures || !m.contains("requires") ||
                    std::find(m["requires"].begin(), m["requires"].end(), "paint.webScene") == m["requires"].end() ||
                    std::find(m["requires"].begin(), m["requires"].end(), "package.webAssets") == m["requires"].end() ||
                    extension || !Integrity(doc, &p.webAssets))
                    return {};
                p.fullPackage = std::make_shared<const std::string>(std::move(p.bytes));
                doc.erase("web");
                p.bytes = doc.dump();
                if (p.bytes.size() > 1048576)
                    return {};
            }
            if (doc.contains("modules")) {
                const auto& modules = doc["modules"];
                if (!modules.is_object() || modules.size() > 16)
                    return {};
                size_t sourceBytes = doc["source"].get_ref<const std::string&>().size();
                for (const auto& module : modules.items()) {
                    if (module.key().size() > 128 ||
                        !std::regex_match(module.key(), std::regex(R"(src/([a-z0-9_-]+/)*[a-z0-9_-]+\.tsx?)")) ||
                        std::regex_search(module.key(),
                                          std::regex(R"((/|^)(con|prn|aux|nul|com[0-9]|lpt[0-9])(/|\.))")) ||
                        !module.value().is_string() || module.value().get_ref<const std::string&>().size() > 16384)
                        return {};
                    sourceBytes += module.value().get_ref<const std::string&>().size();
                }
                if (sourceBytes > 65536)
                    return {};
            }
            // The full web package was integrity-checked before extracting its
            // resources above. p.bytes intentionally omits the large web map,
            // so checking its original digest against this reduced envelope
            // would reject every valid webScene package.
            if (!hasWebAssets && !Integrity(doc))
                return {};
            if (doc.contains("gpu")) {
                if (extension || !requiresFeatures || !doc.contains("integrity") || p.bytes.size() > MaxPackageBytes)
                    return {};
                const auto& features = m.at("requires");
                for (auto key : {"paint.gpuScene", "package.gpuResources", "gpu.materialGraph", "gpu.postprocess"})
                    if (std::find(features.begin(), features.end(), key) == features.end())
                        return {};
                p.resources = platform::windows::ParseGpuResources(doc.at("gpu").get_ref<const std::string&>());
                if (p.resources->version == 1 && p.bytes.size() > 8388608)
                    return {};
                if (p.resources->version == 2 &&
                    std::find(features.begin(), features.end(), "gpu.modelScene") == features.end())
                    return {};
                const auto& catalog = p.resources->catalog;
                if (!scene::kong_scene_gpu(nullptr, catalog.data(), catalog.size()))
                    return {};
                p.fullPackage = std::make_shared<const std::string>(std::move(p.bytes));
                doc.erase("gpu");
                doc["gpuCatalog"] = Json::parse(catalog);
                p.bytes = doc.dump();
                if (p.bytes.size() > 1048576)
                    return {};
            }
            p.extension = extension || bundled;
            p.width = doc["size"][0].get<int>();
            p.height = doc["size"][1].get<int>();
        }
        static const std::regex id(R"([a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+)");
        static const std::regex version(R"([0-9]{1,5}\.[0-9]{1,5}\.[0-9]{1,5})");
        if (p.id.size() > 64 || !std::regex_match(p.id, id) ||
            std::regex_match(p.id, std::regex(R"((con|prn|aux|nul|com[0-9]|lpt[0-9])\..*)")) || p.version.size() > 17 ||
            !std::regex_match(p.version, version) || p.name.empty() || text::Wide(p.name).size() > 48 ||
            p.bytes.size() > MaxPackageBytes ||
            std::any_of(p.name.begin(), p.name.end(), [](unsigned char c) { return c < 32; }))
            return {};
        if (!m.at("permissions").is_array())
            return {};
        for (const auto& permission : m.at("permissions")) {
            if (extension) {
                const auto& allowed = spec->at("permissions");
                if (std::find(allowed.begin(), allowed.end(), permission) == allowed.end())
                    return {};
            }
#define KONG_FIELD(id, group, key, fixture)                                                                            \
    if (permission == key && !p.group) {                                                                               \
        p.group = true;                                                                                                \
        continue;                                                                                                      \
    }
#include "widget_fields.inc"
#undef KONG_FIELD
#define KONG_ACTION(id, member, key, name)                                                                             \
    if (permission == key && !p.member) {                                                                              \
        p.member = true;                                                                                               \
        continue;                                                                                                      \
    }
#include "widget_actions.inc"
#undef KONG_ACTION
            return {};
        }
        return p;
    } catch (const std::exception&) {
        return {};
    }
}
std::optional<Package> WidgetCatalog::Parse(const std::string& bytes, std::string* unsupported) {
    return ParsePackage(bytes, unsupported, false);
}
WidgetCatalog::WidgetCatalog(const std::string& profile) {
    if (profile.empty()) {
        static const auto bundled = ParsePackage(reinterpret_cast<const char*>(BundledWidgetFixture), nullptr, true);
        if (bundled)
            packages_.push_back(*bundled);
        return;
    }
    std::error_code ec;
    const auto dir = fs::u8path(profile) / L"Plugins";
    if (GetFileAttributesW(dir.c_str()) & FILE_ATTRIBUTE_REPARSE_POINT)
        return;
    platform::windows::LocalSettingsFileStore files;
    size_t scanned = 0;
    // Each package can also have four instance files, backups and access settings.
    for (fs::directory_iterator it(dir, ec), end; !ec && it != end && scanned++ < 512 && packages_.size() < 16;
         it.increment(ec)) {
        const auto file = it->path();
        if (file.extension() != L".kong" || !fs::is_regular_file(it->symlink_status(ec)))
            continue;
        std::string bytes;
        if (!files.ReadBounded(file.u8string(), MaxPackageBytes, bytes))
            continue;
        auto p = Parse(bytes);
        if (!p || p->id.rfind("kong.", 0) == 0 || file.stem() != fs::u8path(p->id) || Index(p->id))
            continue;
        p->denied = ReadDenied(profile, p->id);
        packages_.push_back(std::move(*p));
    }
    if (packages_.size() > 1)
        std::sort(packages_.begin() + 1, packages_.end(), [](const auto& a, const auto& b) { return a.id < b.id; });
}
const Package* WidgetCatalog::At(size_t index) const {
    return index && index <= packages_.size() ? &packages_[index - 1] : nullptr;
}
size_t WidgetCatalog::Index(const std::string& id) const {
    for (size_t i = 0; i < packages_.size(); ++i)
        if (packages_[i].id == id)
            return i + 1;
    return 0;
}
std::wstring WidgetCatalog::Describe(const std::string& selected, bool failed) const {
    auto list = Json::array();
    for (const auto& p : packages_)
        list.push_back({{"id", p.id},
                        {"name", p.name},
                        {"version", p.version},
                        {"cpu", p.cpu},
                        {"memory", p.memory},
                        {"gpu", p.gpu},
                        {"network", p.network},
                        {"media", p.media},
                        {"weather", p.weather},
                        {"calendar", p.calendar},
                        {"docker", p.docker},
                        {"app", p.app},
                        {"storage", p.storage},
                        {"mediaControl", p.mediaControl},
                        {"standalone", !p.extension},
                        {"extension", p.extension},
                        {"slot", p.slot},
                        {"configurable", !p.schema.empty()},
                        {"denied", p.denied & p.Requested()}});
    const auto index = Index(selected);
    return text::Wide(
        Json{{"items", list}, {"selected", index}, {"failed", failed || (!selected.empty() && !index)}}.dump());
}
} // namespace kongdesktop::shell::plugins
