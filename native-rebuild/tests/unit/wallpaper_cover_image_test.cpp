#include "platform/windows/wallpaper/cover_image.h"

#include <windows.h>

#include <array>
#include <cstdint>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
namespace fs = std::filesystem;
void Check(bool value, const char* message) {
    if (!value)
        throw std::runtime_error(message);
}
void FourCc(std::vector<unsigned char>& bytes, const char* value) {
    bytes.insert(bytes.end(), value, value + 4);
}
void U16(std::vector<unsigned char>& bytes, unsigned value) {
    bytes.push_back(static_cast<unsigned char>(value));
    bytes.push_back(static_cast<unsigned char>(value >> 8));
}
void U32(std::vector<unsigned char>& bytes, std::uint32_t value) {
    for (unsigned shift = 0; shift < 32; shift += 8)
        bytes.push_back(static_cast<unsigned char>(value >> shift));
}
std::size_t BeginChunk(std::vector<unsigned char>& bytes, const char* type) {
    FourCc(bytes, type);
    const auto sizeOffset = bytes.size();
    U32(bytes, 0);
    return sizeOffset;
}
void EndChunk(std::vector<unsigned char>& bytes, std::size_t sizeOffset) {
    const auto size = bytes.size() - sizeOffset - 4;
    for (unsigned index = 0; index < 4; ++index)
        bytes[sizeOffset + index] = static_cast<unsigned char>(size >> (index * 8));
    if (size & 1)
        bytes.push_back(0);
}
std::vector<unsigned char> OneFrameAvi() {
    std::vector<unsigned char> bytes;
    const auto riff = BeginChunk(bytes, "RIFF");
    FourCc(bytes, "AVI ");
    const auto header = BeginChunk(bytes, "LIST");
    FourCc(bytes, "hdrl");

    const auto mainHeader = BeginChunk(bytes, "avih");
    U32(bytes, 1000000); // one frame per second
    U32(bytes, 32);
    U32(bytes, 0);
    U32(bytes, 0);
    U32(bytes, 1);
    U32(bytes, 0);
    U32(bytes, 1);
    U32(bytes, 16);
    U32(bytes, 2);
    U32(bytes, 2);
    for (unsigned index = 0; index < 4; ++index)
        U32(bytes, 0);
    EndChunk(bytes, mainHeader);

    const auto streamList = BeginChunk(bytes, "LIST");
    FourCc(bytes, "strl");
    const auto streamHeader = BeginChunk(bytes, "strh");
    FourCc(bytes, "vids");
    FourCc(bytes, "DIB ");
    U32(bytes, 0);
    U16(bytes, 0);
    U16(bytes, 0);
    U32(bytes, 0);
    U32(bytes, 1);
    U32(bytes, 1);
    U32(bytes, 0);
    U32(bytes, 1);
    U32(bytes, 16);
    U32(bytes, 0xffffffffu);
    U32(bytes, 0);
    U16(bytes, 0);
    U16(bytes, 0);
    U16(bytes, 2);
    U16(bytes, 2);
    EndChunk(bytes, streamHeader);

    const auto streamFormat = BeginChunk(bytes, "strf");
    U32(bytes, 40); // BITMAPINFOHEADER
    U32(bytes, 2);
    U32(bytes, 2);
    U16(bytes, 1);
    U16(bytes, 24);
    U32(bytes, 0); // BI_RGB
    U32(bytes, 16);
    U32(bytes, 0);
    U32(bytes, 0);
    U32(bytes, 0);
    U32(bytes, 0);
    EndChunk(bytes, streamFormat);
    EndChunk(bytes, streamList);
    EndChunk(bytes, header);

    const auto movie = BeginChunk(bytes, "LIST");
    FourCc(bytes, "movi");
    const auto frame = BeginChunk(bytes, "00db");
    // Bottom-up 24-bit DIB rows, with two padding bytes per row.
    const std::array<unsigned char, 16> pixels{
        0, 255, 0, 255, 0, 0, 0, 0, 0, 0, 255, 0, 255, 255, 0, 0,
    };
    bytes.insert(bytes.end(), pixels.begin(), pixels.end());
    EndChunk(bytes, frame);
    EndChunk(bytes, movie);
    EndChunk(bytes, riff);
    return bytes;
}
} // namespace

int main() {
    const auto root =
        fs::temp_directory_path() /
        ("kongdesktop-wallpaper-cover-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    try {
        fs::create_directories(root);
        const auto source = root / L"首帧.avi";
        const auto destination = root / L"cover.jpg";
        const auto video = OneFrameAvi();
        {
            std::ofstream output(source, std::ios::binary);
            output.write(reinterpret_cast<const char*>(video.data()), static_cast<std::streamsize>(video.size()));
            Check(bool(output), "write a synthetic uncompressed AVI fixture");
        }
        Check(kongdesktop::platform::windows::wallpaper::GenerateVideoCoverJpeg(source.u8string(),
                                                                                destination.u8string(), nullptr),
              "decode and save the first AVI frame as a JPEG");
        std::ifstream cover(destination, std::ios::binary);
        std::array<unsigned char, 3> signature{};
        cover.read(reinterpret_cast<char*>(signature.data()), signature.size());
        Check(cover.gcount() == static_cast<std::streamsize>(signature.size()) && signature[0] == 0xff &&
                  signature[1] == 0xd8 && signature[2] == 0xff,
              "the generated local cover is a JPEG image");
        cover.close();

        std::atomic<bool> cancelled{true};
        Check(!kongdesktop::platform::windows::wallpaper::GenerateVideoCoverJpeg(
                  source.u8string(), (root / L"cancelled.jpg").u8string(), &cancelled),
              "cancelled extraction does not write a cover");
        fs::remove_all(root);
        std::cout << "wallpaper video cover extraction passed\n";
        return 0;
    } catch (const std::exception& error) {
        std::error_code cleanupError;
        fs::remove_all(root, cleanupError);
        std::cerr << "wallpaper video cover extraction failed: " << error.what() << '\n';
        return 1;
    }
}
