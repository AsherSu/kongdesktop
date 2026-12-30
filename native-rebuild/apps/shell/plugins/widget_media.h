#pragma once
#include "platform/windows/dynamic_island/system_media_session.h"
#include "platform/windows/widget_ui/widget_canvas.h"
#include <mutex>

namespace kongdesktop::shell::plugins {
struct WidgetMediaReading {
    std::optional<std::string> title, artist;
    std::optional<bool> playing;
    std::shared_ptr<const platform::windows::WidgetBitmap> cover;
};
class WidgetMediaSource {
    std::mutex mutex_;
    platform::windows::SystemMediaSession source_;
    std::string artwork_;
    std::shared_ptr<const platform::windows::WidgetBitmap> cover_;

  public:
    WidgetMediaReading Read();
    bool Toggle();
};
std::shared_ptr<WidgetMediaSource> AcquireWidgetMedia();
} // namespace kongdesktop::shell::plugins
