#include "platform/windows/screenshot/screenshot_image.h"
#include "apps/shell/hub_screenshot.h"
#include <objidl.h>
#include <gdiplus.h>
#include <wincrypt.h>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <limits>
#include <stdexcept>
#include <string>

using namespace kongdesktop::platform::windows::capture;
namespace {
void Expect(bool value, const char* message) {
    if (!value)
        throw std::runtime_error(message);
}
Image Sample() {
    return {3, 2, {0xffff0000u, 0xff00ff00u, 0xff0000ffu, 0xff112233u, 0xff445566u, 0xff778899u}};
}
void Same(const Image& actual, const Image& expected, const char* message) {
    Expect(actual.width == expected.width && actual.height == expected.height && actual.pixels == expected.pixels,
           message);
}
void Crops() {
    const auto source = Sample();
    Same(Crop(source, {0, 0, 3, 2}), source, "full crop preserves dimensions, channel order and row order");
    Same(Crop(source, {1, 0, 3, 2}), {2, 2, {0xff00ff00u, 0xff0000ffu, 0xff445566u, 0xff778899u}},
         "crop copies both rows");
    Same(Crop(source, {-4, -3, 2, 1}), {2, 1, {0xffff0000u, 0xff00ff00u}}, "negative crop clamps to top-left");
    Same(Crop(source, {2, 1, 99, 99}), {1, 1, {0xff778899u}},
         "out-of-range crop clamps to bottom-right, including one pixel");
    Same(Crop(source, {(std::numeric_limits<int>::min)(), (std::numeric_limits<int>::min)(),
                       (std::numeric_limits<int>::max)(), (std::numeric_limits<int>::max)()}),
         source, "extreme bounds clamp before subtraction");
    const kongdesktop::screenshot::Rect emptyRects[] = {
        {-4, -3, -1, -1}, {3, 0, 9, 2}, {0, 2, 3, 9}, {1, 0, 1, 2}, {2, 1, 1, 0}};
    for (const auto rect : emptyRects)
        Same(Crop(source, rect), {}, "outside, empty and reversed crops are empty");
    for (const Image& invalid : std::vector<Image>{
             {}, {0, 2, {}}, {-1, 2, {}}, {3, 2, {1}}, {(std::numeric_limits<int>::max)(), 2, {}}, {1, 1, {1, 2}}})
        Same(Crop(invalid, {0, 0, 3, 2}), {}, "invalid dimensions and buffer lengths are rejected");
    Same(source, Sample(), "crop never changes the input");
    const Image alpha{1, 1, {0x80123456u}};
    Same(Crop(alpha, {0, 0, 1, 1}), alpha, "crop preserves source alpha");
}
void SaveErrors() {
    SetLastError(ERROR_CANCELLED);
    Expect(!SaveImage(nullptr, Sample()), "save rejects missing modal owner without showing a dialog");
    Expect(GetLastError() == ERROR_GEN_FAILURE, "invalid owner reports failure, not stale cancellation");
    SetLastError(ERROR_SUCCESS);
    Expect(!SaveImage(GetDesktopWindow(), {}), "save rejects invalid image without showing a dialog");
    Expect(GetLastError() == ERROR_GEN_FAILURE, "invalid image reports save failure");
}
void ClipboardRoundTrip() {
    const auto expected = Sample();
    Expect(CopyImage(GetDesktopWindow(), expected), "copy publishes a DIB to the clipboard");
    Expect(OpenClipboard(GetDesktopWindow()) != FALSE, "open clipboard after copy");
    const auto handle = GetClipboardData(CF_DIB);
    Expect(handle != nullptr, "clipboard exposes CF_DIB");
    const auto* bytes = static_cast<const BYTE*>(GlobalLock(handle));
    Expect(bytes != nullptr, "lock clipboard DIB");
    const auto* header = reinterpret_cast<const BITMAPINFOHEADER*>(bytes);
    Expect(header->biWidth == expected.width && header->biHeight == expected.height && header->biBitCount == 32,
           "clipboard DIB uses standard bottom-up dimensions");
    const auto* pixels = reinterpret_cast<const std::uint32_t*>(bytes + header->biSize);
    Expect(pixels[0] == expected.pixels[3] && pixels[expected.width] == expected.pixels[0],
           "clipboard DIB preserves row order for standard consumers");
    GlobalUnlock(handle);
    CloseClipboard();
}
struct GdiSession {
    ULONG_PTR token = 0;
    GdiSession() {
        Gdiplus::GdiplusStartupInput input;
        Expect(Gdiplus::GdiplusStartup(&token, &input, nullptr) == Gdiplus::Ok, "GDI+ startup");
    }
    ~GdiSession() {
        Gdiplus::GdiplusShutdown(token);
    }
};
struct TestDirectory {
    std::filesystem::path path;
    TestDirectory() {
        GUID guid{};
        Expect(SUCCEEDED(CoCreateGuid(&guid)), "unique test directory ID");
        wchar_t name[40]{};
        Expect(StringFromGUID2(guid, name, 40) > 0, "format test directory ID");
        path = std::filesystem::temp_directory_path() / (std::wstring(L"kongdesktop-screenshot-image-test-") + name);
        Expect(std::filesystem::create_directory(path), "create exclusively owned test directory");
    }
    ~TestDirectory() {
        // This exact directory was created exclusively by this test; never recurse elsewhere.
        std::error_code error;
        std::filesystem::remove_all(path, error);
    }
};
struct FileLock {
    HANDLE handle = INVALID_HANDLE_VALUE;
    explicit FileLock(const std::filesystem::path& path) {
        handle = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL,
                             nullptr);
        Expect(handle != INVALID_HANDLE_VALUE, "lock test destination against replacement");
    }
    ~FileLock() {
        CloseHandle(handle);
    }
};
std::string Bytes(const std::filesystem::path& path) {
    std::ifstream input(path, std::ios::binary);
    Expect(input.good(), "open test PNG");
    return {std::istreambuf_iterator<char>(input), std::istreambuf_iterator<char>()};
}
void RoundTrip(const std::filesystem::path& path, const Image& expected) {
    Gdiplus::Bitmap decoded(path.c_str());
    Expect(decoded.GetLastStatus() == Gdiplus::Ok, "decode written PNG");
    Expect(decoded.GetWidth() == static_cast<UINT>(expected.width) &&
               decoded.GetHeight() == static_cast<UINT>(expected.height),
           "PNG dimensions");
    for (int y = 0; y < expected.height; ++y)
        for (int x = 0; x < expected.width; ++x) {
            Gdiplus::Color color;
            Expect(decoded.GetPixel(x, y, &color) == Gdiplus::Ok, "read PNG pixel");
            Expect(color.GetValue() ==
                       expected.pixels[static_cast<std::size_t>(y) * static_cast<std::size_t>(expected.width) +
                                       static_cast<std::size_t>(x)],
                   "PNG round-trip preserves BGRA colors and row order");
        }
}
void Pngs() {
    TestDirectory directory;
    const auto file = directory.path / L"roundtrip-\u622a\u56fe.png";
    const auto original = Sample();
    {
        std::ofstream existing(file, std::ios::binary);
        existing << "original";
        Expect(existing.good(), "write test-owned original destination");
    }
    GdiSession gdiplus;
    std::vector<std::uint8_t> encoded;
    Expect(EncodePng(original, encoded), "encode synthetic PNG to memory");
    Expect(encoded.size() > 8 && std::equal(encoded.begin(), encoded.begin() + 8,
                                            reinterpret_cast<const std::uint8_t*>("\x89PNG\r\n\x1a\n")),
           "memory PNG signature");
    const auto previous = encoded;
    Expect(!EncodePng({}, encoded) && encoded == previous, "invalid memory PNG preserves output");
    IStream* stream = nullptr;
    Expect(SUCCEEDED(CreateStreamOnHGlobal(nullptr, TRUE, &stream)), "create memory PNG stream");
    ULONG written = 0;
    Expect(SUCCEEDED(stream->Write(encoded.data(), static_cast<ULONG>(encoded.size()), &written)) &&
               written == encoded.size(),
           "write memory PNG stream");
    LARGE_INTEGER start{};
    Expect(SUCCEEDED(stream->Seek(start, STREAM_SEEK_SET, nullptr)), "rewind memory PNG stream");
    {
        Gdiplus::Bitmap decoded(stream);
        Expect(decoded.GetLastStatus() == Gdiplus::Ok && decoded.GetWidth() == 3 && decoded.GetHeight() == 2,
               "decode memory PNG dimensions");
        Gdiplus::Color pixel;
        Expect(decoded.GetPixel(1, 1, &pixel) == Gdiplus::Ok && pixel.GetValue() == original.pixels[4],
               "memory PNG preserves pixel colors");
    }
    stream->Release();
    Image large{2048, 2048, {}};
    large.pixels.resize(static_cast<std::size_t>(large.width) * large.height);
    std::uint32_t random = 0x12345678u;
    for (auto& pixel : large.pixels) {
        random ^= random << 13;
        random ^= random >> 17;
        random ^= random << 5;
        pixel = 0xff000000u | (random & 0x00ffffffu);
    }
    Expect(!EncodePng(large, encoded) && encoded == previous, "oversized PNG is rejected without replacing output");
    Image untouched = original;
    Expect(!GrabScreenRegion({1, 1, 1, 2}, untouched), "empty screen bounds rejected");
    Same(untouched, original, "invalid screen bounds preserve output");
    Expect(WritePng(original, file.wstring()), "synthetic PNG save succeeds");
    RoundTrip(file, original);
    const auto bytes = Bytes(file);
    Expect(bytes.size() > 8 && bytes.compare(0, 8, "\x89PNG\r\n\x1a\n", 8) == 0, "file has PNG signature");
    Expect(!WritePng({}, file.wstring()) && Bytes(file) == bytes, "invalid image preserves existing file");
    Expect(!WritePng({3, 2, {1}}, file.wstring()) && Bytes(file) == bytes, "malformed buffer preserves existing file");
    Expect(!WritePng(original, L""), "empty path is rejected");
    Expect(!WritePng(original, file.wstring() + std::wstring(1, L'\0') + L"suffix"), "embedded NUL is rejected");
    Expect(!WritePng(original, (directory.path / L"missing" / L"image.png").wstring()),
           "missing parent fails without creating directories");
    Expect(!WritePng(original, directory.path.wstring()), "directory destination cannot be replaced");
    const Image replacement{1, 1, {0xffaabbccu}};
    {
        FileLock lock(file);
        Expect(!WritePng(replacement, file.wstring()), "locked destination replacement fails");
        Expect(Bytes(file) == bytes, "failed replacement preserves original bytes");
    }
    Expect(std::distance(std::filesystem::directory_iterator(directory.path), std::filesystem::directory_iterator{}) ==
               1,
           "failed writes leave no temporary files");
    Expect(WritePng(replacement, file.wstring()), "unlocked destination can be replaced");
    RoundTrip(file, replacement);
    const Image alpha{2, 1, {0x80123456u, 0x40102030u}};
    Expect(WritePng(alpha, file.wstring()), "PNG supports synthetic alpha");
    RoundTrip(file, alpha);
    Expect(std::distance(std::filesystem::directory_iterator(directory.path), std::filesystem::directory_iterator{}) ==
               1,
           "successful replacement leaves only destination");
    Same(original, Sample(), "PNG encoding never changes the source");
}
void ClientVisibility() {
    using kongdesktop::shell::RestoreScreenshotForeground;
    Expect(RestoreScreenshotForeground(1, 1, 2, 2), "restore foreground when hide caused focus change");
    Expect(!RestoreScreenshotForeground(1, 1, 2, 3), "do not steal focus after another window is selected");
    Expect(!RestoreScreenshotForeground(2, 1, 2, 2), "do not activate a previously background window");
    struct Port {
        bool visible = true, hideWorks = true, restoreWorks = true, failCapture = false;
        int captures = 0, restores = 0;
        bool Ready() const {
            return visible;
        }
        void Hide() {
            if (hideWorks)
                visible = false;
        }
        bool Hidden() const {
            return !visible;
        }
        void Restore() {
            ++restores;
            if (restoreWorks)
                visible = true;
        }
        void WaitForComposition() {}
        int Capture() {
            ++captures;
            if (failCapture)
                throw std::runtime_error("capture failed");
            return 42;
        }
    };
    Port success;
    Expect(kongdesktop::shell::CaptureWithoutClient(success) == 42 && success.visible && success.captures == 1,
           "capture hides and restores client");
    Port hiddenFailure;
    hiddenFailure.hideWorks = false;
    bool threw = false;
    try {
        kongdesktop::shell::CaptureWithoutClient(hiddenFailure);
    } catch (const std::runtime_error&) {
        threw = true;
    }
    Expect(threw && hiddenFailure.visible && hiddenFailure.captures == 0, "failed hide never captures");
    Port captureFailure;
    captureFailure.failCapture = true;
    threw = false;
    try {
        kongdesktop::shell::CaptureWithoutClient(captureFailure);
    } catch (const std::runtime_error&) {
        threw = true;
    }
    Expect(threw && captureFailure.visible && captureFailure.restores == 1, "failed capture restores client");
    Port invisible;
    invisible.visible = false;
    threw = false;
    try {
        kongdesktop::shell::CaptureWithoutClient(invisible);
    } catch (const std::runtime_error&) {
        threw = true;
    }
    Expect(threw && invisible.captures == 0 && invisible.restores == 0, "previously hidden client stays hidden");
    Port restoreFailure;
    restoreFailure.restoreWorks = false;
    threw = false;
    try {
        kongdesktop::shell::CaptureWithoutClient(restoreFailure);
    } catch (const std::runtime_error&) {
        threw = true;
    }
    Expect(threw && restoreFailure.restores == 2, "failed restoration is reported and retried");
}
void ScreenshotBase64() {
    constexpr std::size_t limit = 10u * 1024u * 1024u;
    std::string encoded = "unchanged";
    Expect(!EncodeScreenshotBase64({}, encoded) && encoded == "unchanged", "empty screenshot is rejected");
    for (const std::size_t size : std::vector<std::size_t>{1024u * 1024u + 1u, limit}) {
        std::vector<std::uint8_t> bytes(size);
        for (std::size_t i = 0; i < bytes.size(); ++i)
            bytes[i] = static_cast<std::uint8_t>(i % 251);
        Expect(EncodeScreenshotBase64(bytes, encoded), "screenshot base64 accepts images larger than 1 MB");
        Expect(encoded.size() == 4 * ((size + 2) / 3), "screenshot base64 length");
        DWORD length = 0;
        Expect(CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()), CRYPT_STRING_BASE64, nullptr,
                                    &length, nullptr, nullptr) != FALSE,
               "read base64 length");
        std::vector<std::uint8_t> decoded(length);
        Expect(CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()), CRYPT_STRING_BASE64,
                                    decoded.data(), &length, nullptr, nullptr) != FALSE,
               "decode screenshot base64");
        decoded.resize(length);
        Expect(decoded == bytes, "screenshot base64 preserves bytes");
    }
    encoded = "unchanged";
    Expect(!EncodeScreenshotBase64(std::vector<std::uint8_t>(limit + 1), encoded) && encoded == "unchanged",
           "oversized screenshot is rejected");
}
} // namespace
int main(int argc, char** argv) {
    try {
        const std::string group = argc > 1 ? argv[1] : "all";
        if (group != "png") {
            Crops();
            SaveErrors();
            ClipboardRoundTrip();
        }
        if (group != "crop") {
            Pngs();
            ClientVisibility();
            ScreenshotBase64();
        }
        std::cout << "PASS screenshot image " << group << " (synthetic only; no capture, dialog or clipboard)\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << "FAIL " << error.what() << '\n';
        return 1;
    }
}
