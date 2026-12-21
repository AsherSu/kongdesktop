#pragma once

#include "core/ui/store_catalog_protocol.h"
#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace kongdesktop::shell {

struct StoreCatalogResult {
    ui::StoreCatalogKind catalog = ui::StoreCatalogKind::Templates;
    std::uint64_t requestId = 0;
    std::string body;
    std::string error;
};

// Keeps loopback HTTP outside WebView2's restricted browser networking path.
// Requests are serialized, retaining the latest queued request for each catalog.
class StoreCatalogClient final {
public:
    using Wake = std::function<void()>;

    void SetWake(Wake wake);
    bool Request(ui::StoreCatalogKind catalog, std::uint64_t requestId);
    void Cancel(ui::StoreCatalogKind catalog, std::uint64_t requestId);
    std::vector<StoreCatalogResult> Drain();
    void Stop() noexcept;
    ~StoreCatalogClient();

    StoreCatalogClient() = default;
    StoreCatalogClient(const StoreCatalogClient&) = delete;
    StoreCatalogClient& operator=(const StoreCatalogClient&) = delete;

private:
    struct Work {
        ui::StoreCatalogKind catalog;
        std::uint64_t requestId;
        std::shared_ptr<std::atomic_bool> cancelled;
    };

    void Run();
    static StoreCatalogResult Fetch(const Work& work);

    std::mutex mutex_;
    std::condition_variable condition_;
    std::deque<Work> pending_;
    std::optional<Work> active_;
    std::deque<StoreCatalogResult> completed_;
    std::thread worker_;
    Wake wake_;
    bool stopping_ = false;
};

} // namespace kongdesktop::shell
