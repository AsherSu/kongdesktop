#include "apps/shell/plugins/widget_media.h"
#include "platform/windows/text_util.h"
#include <windows.h>
#include <wincodec.h>
#include <wincrypt.h>
#include <algorithm>
#include <string_view>

namespace kongdesktop::shell::plugins {
namespace {
template <class T> struct Com {
    T* value = nullptr;
    ~Com() {
        if (value)
            value->Release();
    }
    T** Out() {
        return &value;
    }
    T* operator->() const {
        return value;
    }
};
std::shared_ptr<const platform::windows::WidgetBitmap> Decode(const std::string& uri) {
    const auto comma = uri.find(',');
    if (comma == std::string::npos || uri.size() > 3 * 1024 * 1024 ||
        (uri.substr(0, comma) != "data:image/png;base64" && uri.substr(0, comma) != "data:image/jpeg;base64"))
        return {};
    const auto encoded = uri.substr(comma + 1);
    DWORD bytes = 0;
    if (!CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()), CRYPT_STRING_BASE64, nullptr, &bytes,
                              nullptr, nullptr) ||
        !bytes || bytes > 2 * 1024 * 1024)
        return {};
    std::vector<BYTE> buffer(bytes);
    if (!CryptStringToBinaryA(encoded.data(), static_cast<DWORD>(encoded.size()), CRYPT_STRING_BASE64, buffer.data(),
                              &bytes, nullptr, nullptr))
        return {};
    Com<IWICImagingFactory> factory;
    Com<IWICStream> stream;
    Com<IWICBitmapDecoder> decoder;
    Com<IWICBitmapFrameDecode> frame;
    Com<IWICBitmapScaler> scaler;
    Com<IWICFormatConverter> converter;
    if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(factory.Out()))) ||
        FAILED(factory->CreateStream(stream.Out())) || FAILED(stream->InitializeFromMemory(buffer.data(), bytes)) ||
        FAILED(
            factory->CreateDecoderFromStream(stream.value, nullptr, WICDecodeMetadataCacheOnDemand, decoder.Out())) ||
        FAILED(decoder->GetFrame(0, frame.Out())))
        return {};
    UINT w = 0, h = 0;
    if (FAILED(frame->GetSize(&w, &h)) || !w || !h || w > 4096 || h > 4096)
        return {};
    const auto scale = std::min(1., 256. / std::max(w, h));
    const auto width = std::max(1u, static_cast<unsigned>(w * scale)),
               height = std::max(1u, static_cast<unsigned>(h * scale));
    if (FAILED(factory->CreateBitmapScaler(scaler.Out())) ||
        FAILED(scaler->Initialize(frame.value, width, height, WICBitmapInterpolationModeFant)) ||
        FAILED(factory->CreateFormatConverter(converter.Out())) ||
        FAILED(converter->Initialize(scaler.value, GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone, nullptr, 0,
                                     WICBitmapPaletteTypeCustom)))
        return {};
    auto image = std::make_shared<platform::windows::WidgetBitmap>();
    image->width = width;
    image->height = height;
    image->pixels.resize(static_cast<size_t>(width) * height);
    if (FAILED(converter->CopyPixels(nullptr, width * 4, static_cast<UINT>(image->pixels.size() * 4),
                                     reinterpret_cast<BYTE*>(image->pixels.data()))))
        return {};
    return image;
}
} // namespace
WidgetMediaReading WidgetMediaSource::Read() {
    std::lock_guard lock(mutex_);
    const auto value = source_.Snapshot();
    if (!value || !value->available) {
        artwork_.clear();
        cover_.reset();
        return {};
    }
    if (artwork_ != value->artwork) {
        artwork_ = value->artwork;
        cover_ = Decode(artwork_);
    }
    return {text::Utf8(value->title.substr(0, 96)), text::Utf8(value->artist.substr(0, 96)), value->playing, cover_};
}
bool WidgetMediaSource::Toggle() {
    std::lock_guard lock(mutex_);
    const auto value = source_.Snapshot();
    return value && value->available && source_.SetPlaying(value->session, value->id, !value->playing).has_value();
}
std::shared_ptr<WidgetMediaSource> AcquireWidgetMedia() {
    static std::mutex mutex;
    static std::weak_ptr<WidgetMediaSource> weak;
    std::lock_guard lock(mutex);
    auto source = weak.lock();
    if (!source) {
        source = std::make_shared<WidgetMediaSource>();
        weak = source;
    }
    return source;
}
} // namespace kongdesktop::shell::plugins
