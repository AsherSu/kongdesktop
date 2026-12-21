#pragma once
#include "platform/windows/widget_ui/widget_canvas.h"
#include <functional>
#include <string>
namespace kongdesktop::platform::windows {
struct ContainerTheme {
    unsigned background=0,accent=0xffffff;
    float opacity=0,radius=34;
    int speed=0;
};
struct PluginView {
    std::string id,name,slot;
    std::shared_ptr<const WidgetBitmap> bitmap;
    std::function<void(float,float)> press;
    std::function<void(bool)> hover;
    ContainerTheme theme;
};
using PluginViews=std::vector<PluginView>;
}
