#pragma once

#include <atomic>
#include <string>

namespace kongdesktop::platform::windows::wallpaper {

// Decode the first video frame and persist a small JPEG cover. This function
// owns its COM and Media Foundation initialization for import-worker use.
bool GenerateVideoCoverJpeg(const std::string& sourcePath, const std::string& destinationPath,
                            const std::atomic<bool>* cancel) noexcept;

} // namespace kongdesktop::platform::windows::wallpaper
