#pragma once
#include <cstdint>
#include <string_view>

namespace kongdesktop::wallpaper {
// The desktop publisher emits WebP with at most 1 MiB of Base64 payload.
inline constexpr std::size_t MaxCoverBytes = 768 * 1024;
inline bool ValidPublicationCover(std::string_view bytes) noexcept {
    if (bytes.size() < 20 || bytes.size() > MaxCoverBytes || bytes.substr(0, 4) != "RIFF" ||
        bytes.substr(8, 7) != "WEBPVP8" || (bytes[15] != ' ' && bytes[15] != 'L' && bytes[15] != 'X'))
        return false;
    std::uint32_t length = 0;
    for (unsigned i = 0; i < 4; ++i)
        length |= static_cast<std::uint32_t>(static_cast<unsigned char>(bytes[4 + i])) << (8 * i);
    return length == bytes.size() - 8;
}
} // namespace kongdesktop::wallpaper
