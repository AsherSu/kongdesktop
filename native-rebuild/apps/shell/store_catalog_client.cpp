#include "apps/shell/store_catalog_client.h"
#include "core/service_endpoints.h"
#include <windows.h>
#include <winhttp.h>
#include <algorithm>
#include <array>
#include <utility>

namespace kongdesktop::shell {
namespace {
constexpr std::size_t MaxResponseBytes = 2 * 1024 * 1024;

class InternetHandle final {
public:
    explicit InternetHandle(HINTERNET value = nullptr) : value_(value) {}
    ~InternetHandle() { if (value_) WinHttpCloseHandle(value_); }
    InternetHandle(const InternetHandle&) = delete;
    InternetHandle& operator=(const InternetHandle&) = delete;
    HINTERNET Get() const { return value_; }
private:
    HINTERNET value_ = nullptr;
};

const wchar_t* CatalogPath(ui::StoreCatalogKind catalog) {
    if (catalog == ui::StoreCatalogKind::Wallpapers) return L"/lume/store/wallpapers/manifest.json";
    return catalog == ui::StoreCatalogKind::Templates
        ? L"/lume/store/templates/manifest.json"
        : L"/lume/store/widgets/manifest.json";
}

}

void StoreCatalogClient::SetWake(Wake wake) {
    std::lock_guard<std::mutex> lock(mutex_);
    if (!worker_.joinable()) wake_ = std::move(wake);
}

bool StoreCatalogClient::Request(ui::StoreCatalogKind catalog, std::uint64_t requestId) {
    if (!requestId) return false;
    std::lock_guard<std::mutex> lock(mutex_);
    if (stopping_) return false;
    completed_.erase(std::remove_if(completed_.begin(), completed_.end(), [catalog](const auto& item) {
        return item.catalog == catalog;
    }), completed_.end());
    if (active_ && active_->catalog == catalog) active_->cancelled->store(true, std::memory_order_relaxed);
    pending_.erase(std::remove_if(pending_.begin(),pending_.end(),[catalog](const auto& item) {
        return item.catalog == catalog;
    }),pending_.end());
    pending_.push_back(Work{catalog, requestId, std::make_shared<std::atomic_bool>(false)});
    if (!worker_.joinable()) {
        try {
            worker_ = std::thread([this] { Run(); });
        } catch (...) {
            pending_.clear();
            return false;
        }
    }
    condition_.notify_one();
    return true;
}

void StoreCatalogClient::Cancel(ui::StoreCatalogKind catalog, std::uint64_t requestId) {
    std::lock_guard<std::mutex> lock(mutex_);
    completed_.erase(std::remove_if(completed_.begin(), completed_.end(), [=](const auto& item) {
        return item.catalog == catalog && item.requestId == requestId;
    }), completed_.end());
    if (active_ && active_->catalog == catalog && active_->requestId == requestId)
        active_->cancelled->store(true, std::memory_order_relaxed);
    pending_.erase(std::remove_if(pending_.begin(),pending_.end(),[=](const auto& item) {
        return item.catalog == catalog && item.requestId == requestId;
    }),pending_.end());
}

std::vector<StoreCatalogResult> StoreCatalogClient::Drain() {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<StoreCatalogResult> result;
    result.reserve(completed_.size());
    while (!completed_.empty()) {
        result.push_back(std::move(completed_.front()));
        completed_.pop_front();
    }
    return result;
}

void StoreCatalogClient::Stop() noexcept {
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!stopping_) {
            stopping_ = true;
            if (active_) active_->cancelled->store(true, std::memory_order_relaxed);
            pending_.clear();
        }
    }
    condition_.notify_all();
    if (worker_.joinable()) {
        try { worker_.join(); } catch (...) {}
    }
}

StoreCatalogClient::~StoreCatalogClient() {
    Stop();
}

void StoreCatalogClient::Run() {
    for (;;) {
        Work work;
        {
            std::unique_lock<std::mutex> lock(mutex_);
            condition_.wait(lock, [this] { return stopping_ || !pending_.empty(); });
            if (stopping_) return;
            work = std::move(pending_.front());
            pending_.pop_front();
            active_ = work;
        }

        auto result = Fetch(work);
        Wake wake;
        {
            std::lock_guard<std::mutex> lock(mutex_);
            const bool cancelled = stopping_ || work.cancelled->load(std::memory_order_relaxed);
            if (active_ && active_->cancelled == work.cancelled) active_.reset();
            if (!cancelled) {
                completed_.push_back(std::move(result));
                wake = wake_;
            }
        }
        if (wake) {
            try { wake(); } catch (...) {}
        }
    }
}

StoreCatalogResult StoreCatalogClient::Fetch(const Work& work) {
    StoreCatalogResult result{work.catalog, work.requestId, {}, {}};
    if (work.cancelled->load(std::memory_order_relaxed)) return result;

    InternetHandle session(WinHttpOpen(L"KongdesktopStoreCatalog/1.0.0", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0));
    if (!session.Get() || !WinHttpSetTimeouts(session.Get(), 2000, 2000, 2000, 2000)) {
        result.error = "unavailable";
        return result;
    }
    InternetHandle connection(WinHttpConnect(session.Get(), service_endpoints::HostWide,
        service_endpoints::Port, 0));
    if (!connection.Get()) {
        result.error = "unavailable";
        return result;
    }
    InternetHandle request(WinHttpOpenRequest(connection.Get(), L"GET", CatalogPath(work.catalog), nullptr,
        WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE));
    if (!request.Get()) {
        result.error = "unavailable";
        return result;
    }
    DWORD redirects = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
    DWORD disabled = WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
    DWORD autologon = WINHTTP_AUTOLOGON_SECURITY_LEVEL_HIGH;
    if (!WinHttpSetOption(request.Get(), WINHTTP_OPTION_REDIRECT_POLICY, &redirects, sizeof(redirects)) ||
        !WinHttpSetOption(request.Get(), WINHTTP_OPTION_DISABLE_FEATURE, &disabled, sizeof(disabled)) ||
        !WinHttpSetOption(request.Get(), WINHTTP_OPTION_AUTOLOGON_POLICY, &autologon, sizeof(autologon))) {
        result.error = "unavailable";
        return result;
    }
    if (work.cancelled->load(std::memory_order_relaxed)) return result;

    constexpr wchar_t headers[] =
        L"Accept: application/json\r\nAccept-Encoding: identity\r\nCache-Control: no-cache\r\n";
    if (!WinHttpSendRequest(request.Get(), headers, static_cast<DWORD>(-1L),
            WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
        !WinHttpReceiveResponse(request.Get(), nullptr)) {
        result.error = "unavailable";
        return result;
    }

    DWORD status = 0, headerSize = sizeof(status);
    if (!WinHttpQueryHeaders(request.Get(), WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX, &status, &headerSize, WINHTTP_NO_HEADER_INDEX)) {
        result.error = "invalid-response";
        return result;
    }
    if (status >= 300 && status < 400) {
        result.error = "invalid-response";
        return result;
    }
    if (status != 200) {
        result.error = "unavailable";
        return result;
    }

    DWORD expected = 0;
    headerSize = sizeof(expected);
    const bool hasLength = WinHttpQueryHeaders(request.Get(),
        WINHTTP_QUERY_CONTENT_LENGTH | WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_HEADER_NAME_BY_INDEX,
        &expected, &headerSize, WINHTTP_NO_HEADER_INDEX) != FALSE;
    if (hasLength && expected > MaxResponseBytes) {
        result.error = "too-large";
        return result;
    }

    std::array<char, 16384> buffer{};
    for (;;) {
        if (work.cancelled->load(std::memory_order_relaxed)) return result;
        DWORD received = 0;
        if (!WinHttpReadData(request.Get(), buffer.data(), static_cast<DWORD>(buffer.size()), &received)) {
            result.error = "unavailable";
            return result;
        }
        if (!received) break;
        if (received > buffer.size() || received > MaxResponseBytes - result.body.size()) {
            result.body.clear();
            result.error = "too-large";
            return result;
        }
        result.body.append(buffer.data(), received);
    }
    if (hasLength && expected != result.body.size()) {
        result.body.clear();
        result.error = "invalid-response";
    }
    return result;
}

} // namespace kongdesktop::shell
