#include "platform/windows/account/http.h"
#include <winhttp.h>
#include <algorithm>
#include <array>
#include <chrono>
#include <condition_variable>
#include <fstream>
#include <mutex>

namespace kongdesktop::platform::windows::account {
using namespace kongdesktop::account;
namespace {
struct Internet {
    HINTERNET h = nullptr;
    ~Internet() { if (h) WinHttpCloseHandle(h); }
};
struct NativeFailure { DWORD code; };
void WinCheck(BOOL ok) { if (!ok) throw NativeFailure{GetLastError()}; }
struct Exchange {
    std::mutex mutex;
    std::condition_variable cv;
    DWORD event = 0, error = 0, count = 0;
    std::array<char, 16384> read{};
    std::string body;
};
using Context = std::shared_ptr<Exchange>;
void CALLBACK Status(HINTERNET, DWORD_PTR context, DWORD status, LPVOID info, DWORD bytes) {
    if (!context) return;
    auto* holder = reinterpret_cast<Context*>(context);
    auto shared = *holder;
    if (status == WINHTTP_CALLBACK_STATUS_HANDLE_CLOSING) { delete holder; return; }
    {
        std::lock_guard lock(shared->mutex);
        if (status == WINHTTP_CALLBACK_STATUS_REQUEST_ERROR && bytes >= sizeof(WINHTTP_ASYNC_RESULT))
            shared->error = static_cast<WINHTTP_ASYNC_RESULT*>(info)->dwError;
        else if (status == WINHTTP_CALLBACK_STATUS_SENDREQUEST_COMPLETE ||
                 status == WINHTTP_CALLBACK_STATUS_HEADERS_AVAILABLE ||
                 status == WINHTTP_CALLBACK_STATUS_READ_COMPLETE ||
                 status == WINHTTP_CALLBACK_STATUS_WRITE_COMPLETE) {
            shared->event = status;
            if (status == WINHTTP_CALLBACK_STATUS_READ_COMPLETE) shared->count = bytes;
            if (status == WINHTTP_CALLBACK_STATUS_WRITE_COMPLETE)
                shared->count = info && bytes >= sizeof(DWORD) ? *static_cast<DWORD*>(info) : 0;
        } else return;
    }
    shared->cv.notify_all();
}
DWORD Await(const Context& state, DWORD expected, const Cancellation& cancel,
            std::chrono::steady_clock::time_point deadline) {
    std::unique_lock lock(state->mutex);
    for (;;) {
        cancel.Check();
        if (state->error) throw NativeFailure{state->error};
        if (state->event == expected) { state->event = 0; return state->count; }
        if (std::chrono::steady_clock::now() >= deadline) throw NativeFailure{ERROR_WINHTTP_TIMEOUT};
        state->cv.wait_for(lock, std::chrono::milliseconds(25));
    }
}
std::string Header(HINTERNET request, DWORD query) {
    wchar_t buffer[512]{}; DWORD size = sizeof(buffer);
    if (!WinHttpQueryHeaders(request, query, WINHTTP_HEADER_NAME_BY_INDEX, buffer, &size, WINHTTP_NO_HEADER_INDEX)) return {};
    return Utf8(std::wstring_view(buffer, size / sizeof(wchar_t)));
}
HttpResponse Attempt(const HttpRequest& request, const Cancellation& cancel, bool direct) {
    cancel.Check();
    const bool transfer = request.target == Target::StoreUpload || request.target == Target::StoreDownload;
    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(transfer ? 3600 : 15);
    std::ifstream fileInput;
    if (!request.uploadFile.empty()) {
        fileInput.open(request.uploadFile, std::ios::binary | std::ios::ate);
        if (!fileInput || fileInput.tellg() != static_cast<std::streamoff>(request.uploadBytes))
            throw Failure(Error::StoreSourceInvalid);
        fileInput.seekg(0);
    }
    Internet session{WinHttpOpen(L"KongdesktopNativeAccount/1", direct ? WINHTTP_ACCESS_TYPE_NO_PROXY : WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, WINHTTP_FLAG_ASYNC)};
    if (!session.h) throw NativeFailure{GetLastError()};
    WinCheck(WinHttpSetTimeouts(session.h, 3000, 3000, transfer ? 30000 : 3000, transfer ? 30000 : 3000));
    DWORD protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
#ifdef WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3
    protocols |= WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3;
#endif
    // Windows 10 before 20H1 rejects the TLS 1.3 flag (ERROR_INVALID_PARAMETER);
    // there TLS 1.2 alone must still work, or no account request ever would.
    if (!WinHttpSetOption(session.h, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols, sizeof(protocols))) {
        protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
        WinCheck(WinHttpSetOption(session.h, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols, sizeof(protocols)));
    }
    DWORD retries = 0; WinCheck(WinHttpSetOption(session.h, WINHTTP_OPTION_CONNECT_RETRIES, &retries, sizeof(retries)));
    auto url = Wide(request.url);
    URL_COMPONENTS components{}; components.dwStructSize = sizeof(components);
    components.dwHostNameLength = components.dwUrlPathLength = components.dwExtraInfoLength = static_cast<DWORD>(-1);
    WinCheck(WinHttpCrackUrl(url.c_str(), static_cast<DWORD>(url.size()), 0, &components));
    std::wstring host(components.lpszHostName, components.dwHostNameLength);
    std::wstring path(components.lpszUrlPath, components.dwUrlPathLength);
    if (components.dwExtraInfoLength) path.append(components.lpszExtraInfo, components.dwExtraInfoLength);
    if (components.nScheme != INTERNET_SCHEME_HTTPS) throw Failure(Error::InvalidTarget);
    Internet connection{WinHttpConnect(session.h, host.c_str(), components.nPort, 0)};
    if (!connection.h) throw NativeFailure{GetLastError()};
    auto method = Wide(request.method);
    Internet handle{WinHttpOpenRequest(connection.h, method.c_str(), path.c_str(), nullptr, WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE)};
    if (!handle.h) throw NativeFailure{GetLastError()};
    DWORD disable = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
    WinCheck(WinHttpSetOption(handle.h, WINHTTP_OPTION_DISABLE_FEATURE, &disable, sizeof(disable)));
    DWORD redirects = WINHTTP_OPTION_REDIRECT_POLICY_NEVER;
    WinCheck(WinHttpSetOption(handle.h, WINHTTP_OPTION_REDIRECT_POLICY, &redirects, sizeof(redirects)));
    auto state = std::make_shared<Exchange>(); state->body = request.body;
    if (WinHttpSetStatusCallback(handle.h, Status, WINHTTP_CALLBACK_FLAG_ALL_COMPLETIONS | WINHTTP_CALLBACK_FLAG_HANDLES, 0)
        == WINHTTP_INVALID_STATUS_CALLBACK) throw NativeFailure{GetLastError()};
    auto* holder = new Context(state);
    DWORD_PTR context = reinterpret_cast<DWORD_PTR>(holder);
    if (!WinHttpSetOption(handle.h, WINHTTP_OPTION_CONTEXT_VALUE, &context, sizeof(context))) {
        delete holder; throw NativeFailure{GetLastError()};
    }
    std::wstring headers = request.receive || request.target == Target::StoreCover
        ? L"Accept: */*\r\nAccept-Encoding: identity\r\n" : L"Accept: application/json\r\n";
    if (!request.bearer.empty()) headers += L"Authorization: Bearer " + Wide(request.bearer) + L"\r\n";
    for (const auto& [key, value] : request.headers) headers += Wide(key) + L": " + Wide(value) + L"\r\n";
    cancel.Check();
    const auto total = state->body.size() + request.uploadBytes + request.uploadEnd.size();
    WinCheck(WinHttpSendRequest(handle.h, headers.c_str(), static_cast<DWORD>(headers.size()),
        state->body.empty() ? WINHTTP_NO_REQUEST_DATA : state->body.data(),
        static_cast<DWORD>(state->body.size()), static_cast<DWORD>(total), context));
    Await(state, WINHTTP_CALLBACK_STATUS_SENDREQUEST_COMPLETE, cancel, deadline);
    if (fileInput.is_open()) {
        // The shared exchange owns the buffer until WinHTTP closes the async handle, even on cancellation.
        const auto write = [&](DWORD size) {
            for (DWORD offset = 0; offset < size;) {
                cancel.Check();
                WinCheck(WinHttpWriteData(handle.h, state->read.data() + offset, size - offset, nullptr));
                auto sent = Await(state, WINHTTP_CALLBACK_STATUS_WRITE_COMPLETE, cancel, deadline);
                if (!sent || sent > size - offset) throw Failure(Error::StoreUploadFailed);
                offset += sent;
            }
        };
        for (auto left = request.uploadBytes; left;) {
            auto size = static_cast<DWORD>(std::min<std::uint64_t>(left, state->read.size()));
            cancel.Check();
            if (!fileInput.read(state->read.data(), size)) throw Failure(Error::StoreSourceInvalid);
            write(size);
            left -= size;
        }
        if (fileInput.peek() != std::char_traits<char>::eof()) throw Failure(Error::StoreSourceInvalid);
        request.uploadEnd.copy(state->read.data(), request.uploadEnd.size());
        write(static_cast<DWORD>(request.uploadEnd.size()));
    }
    WinCheck(WinHttpReceiveResponse(handle.h, nullptr));
    Await(state, WINHTTP_CALLBACK_STATUS_HEADERS_AVAILABLE, cancel, deadline);
    DWORD status = 0, size = sizeof(status);
    WinCheck(WinHttpQueryHeaders(handle.h, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
        WINHTTP_HEADER_NAME_BY_INDEX, &status, &size, WINHTTP_NO_HEADER_INDEX));
    if (status >= 300 && status < 400) {
        if (status == 302 && request.target == Target::WallpaperTicket && request.bearer.empty()) {
            cancel.Check(); return {status, "", ""};
        }
        throw Failure(Error::InvalidTarget);
    }
    HttpResponse response{status, {}, Header(handle.h, WINHTTP_QUERY_CONTENT_TYPE)};
    if(request.receive && status!=200)throw Failure(Error::Service);
    SYSTEMTIME date{};
    DWORD dateSize = sizeof(date);
    FILETIME file{};
    if (WinHttpQueryHeaders(handle.h, WINHTTP_QUERY_DATE | WINHTTP_QUERY_FLAG_SYSTEMTIME, WINHTTP_HEADER_NAME_BY_INDEX,
            &date, &dateSize, WINHTTP_NO_HEADER_INDEX) && SystemTimeToFileTime(&date, &file)) {
        const auto ticks = (static_cast<std::uint64_t>(file.dwHighDateTime) << 32) | file.dwLowDateTime;
        if (ticks > 116444736000000000ULL) response.date = static_cast<std::int64_t>((ticks - 116444736000000000ULL) / 10000000);
    }
    std::size_t received=0;
    for (;;) {
        cancel.Check();
        WinCheck(WinHttpReadData(handle.h, state->read.data(), static_cast<DWORD>(state->read.size()), nullptr));
        const auto count = Await(state, WINHTTP_CALLBACK_STATUS_READ_COMPLETE, cancel, deadline);
        if (!count) break;
        if (received + count > request.maxResponse) throw Failure(Error::InvalidResponse);
        received+=count;
        if(request.receive)request.receive(state->read.data(),count);
        else response.body.append(state->read.data(), count);
    }
    if(request.receive && received!=request.maxResponse)throw Failure(Error::InvalidResponse);
    cancel.Check(); return response;
}
}
bool MayRetryDirect(DWORD error) noexcept {
    return error == ERROR_WINHTTP_CANNOT_CONNECT || error == ERROR_WINHTTP_NAME_NOT_RESOLVED ||
        error == ERROR_WINHTTP_AUTODETECTION_FAILED || error == ERROR_WINHTTP_UNABLE_TO_DOWNLOAD_SCRIPT ||
        error == ERROR_WINHTTP_BAD_AUTO_PROXY_SCRIPT;
}
HttpResponse WinHttpTransport::Send(const HttpRequest& request, const Cancellation& cancel) {
    cancel.Check();
    const bool download=request.target==Target::StoreDownload;
    if (download!=static_cast<bool>(request.receive) ||
        ((download || request.target==Target::StoreCover) && (!request.body.empty()||!request.headers.empty())))
        throw Failure(Error::InvalidTarget);
    if (request.uploadFile.empty()) {
        if (request.uploadBytes || !request.uploadEnd.empty()) throw Failure(Error::InvalidTarget);
    } else if (request.target != Target::StoreUpload || !request.uploadFile.is_absolute() || !request.uploadBytes ||
               request.uploadBytes > (1ULL << 30) || request.uploadEnd.empty() || request.uploadEnd.size() > 256)
        throw Failure(Error::InvalidTarget);
    if (!ValidTarget(request.target, request.method, request.url, !request.bearer.empty()) ||
        request.body.size() > MaxAvatarBytes || request.maxResponse > (download?(1ULL<<30):MaxAvatarBytes) || !request.maxResponse ||
        request.bearer.size() > 16384 || request.bearer.find_first_of("\r\n") != request.bearer.npos ||
        request.bearer.find('\0') != request.bearer.npos) throw Failure(Error::InvalidTarget);
    for (const auto& [key, value] : request.headers) {
        if ((key != "content-type" && (key != "x-lume-device-id" || request.target == Target::StoreUpload)) || value.size() > 256 ||
            value.find_first_of("\r\n") != value.npos || value.find('\0') != value.npos) throw Failure(Error::InvalidTarget);
    }
    try { return Attempt(request, cancel, false); }
    catch (const NativeFailure& failure) {
        cancel.Check();
        if (download || !MayRetryDirect(failure.code)) throw Failure(Error::Network);
        try { return Attempt(request, cancel, true); }
        catch (const NativeFailure&) { cancel.Check(); throw Failure(Error::Network); }
    }
}
}
