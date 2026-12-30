#include "platform/windows/wallpaper/cover_image.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <wincodec.h>
#include <wrl/client.h>

#include <algorithm>
#include <climits>
#include <cstring>
#include <filesystem>
#include <limits>
#include <vector>

namespace kongdesktop::platform::windows::wallpaper {
namespace {
using Microsoft::WRL::ComPtr;

template <class T> T Resolve(HMODULE module, const char* name) noexcept {
    T result = nullptr;
    const auto address = module ? GetProcAddress(module, name) : nullptr;
    static_assert(sizeof(result) == sizeof(address));
    std::memcpy(&result, &address, sizeof(result));
    return result;
}

struct MediaFoundation final {
    HMODULE platform = LoadLibraryExW(L"mfplat.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    HMODULE reader = LoadLibraryExW(L"mfreadwrite.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    decltype(&MFStartup) startup = Resolve<decltype(&MFStartup)>(platform, "MFStartup");
    decltype(&MFShutdown) shutdown = Resolve<decltype(&MFShutdown)>(platform, "MFShutdown");
    decltype(&MFCreateMediaType) createMediaType = Resolve<decltype(&MFCreateMediaType)>(platform, "MFCreateMediaType");
    decltype(&MFCreateAttributes) createAttributes =
        Resolve<decltype(&MFCreateAttributes)>(platform, "MFCreateAttributes");
    decltype(&MFCreateSourceReaderFromURL) createReader =
        Resolve<decltype(&MFCreateSourceReaderFromURL)>(reader, "MFCreateSourceReaderFromURL");
    bool started = false;

    ~MediaFoundation() {
        if (started && shutdown)
            shutdown();
        if (reader)
            FreeLibrary(reader);
        if (platform)
            FreeLibrary(platform);
    }

    bool Start() noexcept {
        if (!startup || !shutdown || !createMediaType || !createAttributes || !createReader)
            return false;
        started = SUCCEEDED(startup(MF_VERSION, MFSTARTUP_LITE));
        return started;
    }
};

bool Cancelled(const std::atomic<bool>* cancel) noexcept {
    return cancel && cancel->load();
}

constexpr DWORD AllStreams = static_cast<DWORD>(MF_SOURCE_READER_ALL_STREAMS);
constexpr DWORD FirstVideoStream = static_cast<DWORD>(MF_SOURCE_READER_FIRST_VIDEO_STREAM);

bool FirstFrame(IMFSourceReader* reader, decltype(&MFCreateMediaType) createMediaType, const std::atomic<bool>* cancel,
                UINT& width, UINT& height, std::vector<BYTE>& pixels) {
    if (!reader || FAILED(reader->SetStreamSelection(AllStreams, FALSE)) ||
        FAILED(reader->SetStreamSelection(FirstVideoStream, TRUE)))
        return false;

    ComPtr<IMFMediaType> outputType;
    if (FAILED(createMediaType(&outputType)) || FAILED(outputType->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video)) ||
        FAILED(outputType->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_RGB32)) ||
        FAILED(reader->SetCurrentMediaType(FirstVideoStream, nullptr, outputType.Get())))
        return false;

    for (unsigned attempt = 0; attempt < 64 && !Cancelled(cancel); ++attempt) {
        ComPtr<IMFSample> sample;
        DWORD flags = 0;
        const auto result = reader->ReadSample(FirstVideoStream, 0, nullptr, &flags, nullptr, &sample);
        if (FAILED(result) || (flags & MF_SOURCE_READERF_ERROR))
            return false;
        if (flags & MF_SOURCE_READERF_ENDOFSTREAM)
            return false;
        if (!sample)
            continue;

        ComPtr<IMFMediaType> currentType;
        UINT64 frameSize = 0;
        if (FAILED(reader->GetCurrentMediaType(FirstVideoStream, &currentType)) ||
            FAILED(currentType->GetUINT64(MF_MT_FRAME_SIZE, &frameSize)))
            return false;
        width = static_cast<UINT>(frameSize >> 32);
        height = static_cast<UINT>(frameSize);
        if (!width || !height || width > 8192 || height > 8192 || static_cast<std::uint64_t>(width) * height > 16000000)
            return false;

        UINT32 encodedStride = 0;
        LONG stride = static_cast<LONG>(width * 4u);
        if (SUCCEEDED(currentType->GetUINT32(MF_MT_DEFAULT_STRIDE, &encodedStride)))
            stride = static_cast<LONG>(encodedStride);
        if (!stride || stride == LONG_MIN)
            return false;
        const auto rowBytes = static_cast<std::size_t>(width) * 4u;
        const auto strideBytes = static_cast<std::size_t>(stride < 0 ? -stride : stride);
        if (strideBytes < rowBytes || height > std::numeric_limits<std::size_t>::max() / strideBytes)
            return false;
        const auto required = strideBytes * height;

        ComPtr<IMFMediaBuffer> buffer;
        if (FAILED(sample->ConvertToContiguousBuffer(&buffer)))
            return false;
        BYTE* source = nullptr;
        DWORD capacity = 0;
        if (FAILED(buffer->Lock(&source, nullptr, &capacity)))
            return false;
        const auto enough = capacity >= required && !Cancelled(cancel);
        if (enough) {
            pixels.resize(rowBytes * height);
            for (UINT row = 0; row < height; ++row) {
                const auto sourceRow = stride < 0 ? height - row - 1 : row;
                std::memcpy(pixels.data() + rowBytes * row, source + strideBytes * sourceRow, rowBytes);
            }
        }
        buffer->Unlock();
        return enough;
    }
    return false;
}

bool WriteJpeg(const std::wstring& destination, UINT sourceWidth, UINT sourceHeight, const std::vector<BYTE>& pixels) {
    const auto scale = std::min({1.0, 640.0 / sourceWidth, 360.0 / sourceHeight});
    const auto width = std::max<UINT>(1, static_cast<UINT>(sourceWidth * scale + 0.5));
    const auto height = std::max<UINT>(1, static_cast<UINT>(sourceHeight * scale + 0.5));
    if (pixels.size() > std::numeric_limits<UINT>::max())
        return false;

    ComPtr<IWICImagingFactory> factory;
    ComPtr<IWICBitmap> bitmap;
    ComPtr<IWICBitmapScaler> scaler;
    ComPtr<IWICFormatConverter> converter;
    ComPtr<IWICStream> stream;
    ComPtr<IWICBitmapEncoder> encoder;
    ComPtr<IWICBitmapFrameEncode> frame;
    ComPtr<IPropertyBag2> options;
    if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factory))) ||
        FAILED(factory->CreateBitmapFromMemory(sourceWidth, sourceHeight, GUID_WICPixelFormat32bppBGR, sourceWidth * 4u,
                                               static_cast<UINT>(pixels.size()), const_cast<BYTE*>(pixels.data()),
                                               &bitmap)) ||
        FAILED(factory->CreateBitmapScaler(&scaler)) ||
        FAILED(scaler->Initialize(bitmap.Get(), width, height, WICBitmapInterpolationModeFant)) ||
        FAILED(factory->CreateFormatConverter(&converter)) ||
        FAILED(converter->Initialize(scaler.Get(), GUID_WICPixelFormat24bppBGR, WICBitmapDitherTypeNone, nullptr, 0,
                                     WICBitmapPaletteTypeCustom)) ||
        FAILED(factory->CreateStream(&stream)) ||
        FAILED(stream->InitializeFromFilename(destination.c_str(), GENERIC_WRITE)) ||
        FAILED(factory->CreateEncoder(GUID_ContainerFormatJpeg, nullptr, &encoder)) ||
        FAILED(encoder->Initialize(stream.Get(), WICBitmapEncoderNoCache)) ||
        FAILED(encoder->CreateNewFrame(&frame, &options)))
        return false;

    PROPBAG2 quality{};
    quality.pstrName = const_cast<LPOLESTR>(L"ImageQuality");
    VARIANT qualityValue{};
    qualityValue.vt = VT_R4;
    qualityValue.fltVal = 0.86f;
    if (options)
        options->Write(1, &quality, &qualityValue);
    WICPixelFormatGUID format = GUID_WICPixelFormat24bppBGR;
    return SUCCEEDED(frame->Initialize(options.Get())) && SUCCEEDED(frame->SetSize(width, height)) &&
           SUCCEEDED(frame->SetPixelFormat(&format)) && format == GUID_WICPixelFormat24bppBGR &&
           SUCCEEDED(frame->WriteSource(converter.Get(), nullptr)) && SUCCEEDED(frame->Commit()) &&
           SUCCEEDED(encoder->Commit());
}
} // namespace

bool GenerateVideoCoverJpeg(const std::string& sourcePath, const std::string& destinationPath,
                            const std::atomic<bool>* cancel) noexcept {
    std::wstring source, destination;
    try {
        source = std::filesystem::u8path(sourcePath).wstring();
        destination = std::filesystem::u8path(destinationPath).wstring();
    } catch (...) {
        return false;
    }
    if (source.empty() || destination.empty() || Cancelled(cancel))
        return false;

    const auto apartment = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(apartment) && apartment != RPC_E_CHANGED_MODE)
        return false;
    const bool ownsApartment = SUCCEEDED(apartment);
    const auto cleanupApartment = [&] {
        if (ownsApartment)
            CoUninitialize();
    };

    bool result = false;
    try {
        {
            MediaFoundation mf;
            if (mf.Start() && !Cancelled(cancel)) {
                ComPtr<IMFAttributes> attributes;
                ComPtr<IMFSourceReader> reader;
                UINT width = 0, height = 0;
                std::vector<BYTE> pixels;
                const bool configured =
                    SUCCEEDED(mf.createAttributes(&attributes, 2)) &&
                    SUCCEEDED(attributes->SetUINT32(MF_SOURCE_READER_ENABLE_VIDEO_PROCESSING, TRUE)) &&
                    SUCCEEDED(attributes->SetUINT32(MF_READWRITE_DISABLE_CONVERTERS, FALSE));
                if (configured && SUCCEEDED(mf.createReader(source.c_str(), attributes.Get(), &reader)) &&
                    FirstFrame(reader.Get(), mf.createMediaType, cancel, width, height, pixels) && !Cancelled(cancel))
                    result = WriteJpeg(destination, width, height, pixels);
            }
        }
    } catch (...) {
        result = false;
    }
    cleanupApartment();
    return result;
}
} // namespace kongdesktop::platform::windows::wallpaper
