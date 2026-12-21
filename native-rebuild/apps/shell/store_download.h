#pragma once
#include "core/account/ports.h"
#include <thread>

namespace kongdesktop::shell {
class DesktopTemplates;

struct StoreDownloadFile {
    std::filesystem::path path;
    std::string title, coverWebp;
    ~StoreDownloadFile();
};

// Only the native catalog can supply an asset URL. The page chooses a product ID.
class StoreDownload final {
  public:
    struct Result {
        bool wallpaper = false;
        std::shared_ptr<StoreDownloadFile> file;
        std::string notice;
    };
    void Catalog(bool wallpaper,const account::Json &products);
    bool Request(const std::string &id, bool wallpaper, const DesktopTemplates &templates,
                 std::function<void()> wake);
    std::optional<Result> Drain();
    void Stop();
    ~StoreDownload() { Stop(); }
    static std::string FileEtag(const std::filesystem::path &path, const account::Cancellation &cancel);
  private:
    std::map<std::string,account::Json> papers_,templates_;
    std::thread worker_;
    account::Cancellation cancel_;
    std::atomic<bool> ready_{false};
    Result result_;
};
}
