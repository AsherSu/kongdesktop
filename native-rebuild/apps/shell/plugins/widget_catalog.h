#pragma once
#include <cstddef>
#include <memory>
namespace kongdesktop::platform::windows {
struct GpuResources;
}
#include <cstdint>
#include <optional>
#include <string>
#include <vector>
#include <map>

namespace kongdesktop::shell::plugins {
inline constexpr size_t MaxPackageBytes = 24 * 1024 * 1024;
struct Package {
    std::string id, name, version, bytes;
    bool cpu = false, memory = false, gpu = false, network = false;
    bool media = false, mediaControl = false, weather = false, calendar = false, docker = false, app = false,
         storage = false;
    bool extension = false;
    int width = 400, height = 190;
    unsigned denied = 0;
    std::optional<uint32_t> materialFallback = {};
    bool glass = true;
    std::string slot, schema, theme;
    std::shared_ptr<platform::windows::GpuResources> resources = {};
    std::shared_ptr<const std::string> fullPackage = {};
    std::map<std::string, std::string> webAssets;
    bool gameInput = false, roam = false, tone = false, webTransparent = false;
    const std::string& Serialized() const {
        return fullPackage ? *fullPackage : bytes;
    }
    bool Performance() const {
        return extension && slot == "performance.content@1";
    }
    bool Embedded() const {
        return extension && slot != "performance.content@1";
    }
    unsigned Requested() const;
    unsigned Allowed() const {
        return Requested() & ~denied;
    }
};
// Shared by all instances. An installer commit refreshes the catalog on the UI thread.
// Index 0 always means native, so changing directory order cannot change a saved selection.
class WidgetCatalog {
  public:
    explicit WidgetCatalog(const std::string& profile = {});
    static std::optional<Package> Parse(const std::string& bytes, std::string* unsupported = nullptr);
    static unsigned ReadDenied(const std::string& profile, const std::string& id);
    const Package* At(size_t index) const;
    size_t Index(const std::string& id) const;
    std::wstring Describe(const std::string& selected, bool failed) const;

  private:
    std::vector<Package> packages_;
};
} // namespace kongdesktop::shell::plugins
