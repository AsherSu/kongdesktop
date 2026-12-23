#pragma once
#include "platform/windows/widget_ui/widget_canvas.h"
#include <functional>
#include <string>
namespace kongdesktop::platform::windows {
struct ContainerTheme {
    unsigned background=0,accent=0xffffff;
    float opacity=0,radius=34;
    int speed=0;
    int shape=-1,bounce=-2,motion=-1;
};
struct WidgetGpuFrame;
struct PluginView {
    std::string id,name,slot;
    std::shared_ptr<const WidgetBitmap> bitmap;
    std::function<void(float,float)> press;
    std::function<void(bool)> hover;
    ContainerTheme theme;
    std::shared_ptr<const WidgetGpuFrame> scene={};
    float width=0,height=0;
    std::function<std::shared_ptr<const WidgetBitmap>()> raster={};
    std::function<void(const char*)> report={};
    std::shared_ptr<const WidgetBitmap> Bitmap() const {return bitmap?bitmap:raster?raster():nullptr;}
};
using PluginViews=std::vector<PluginView>;
}
