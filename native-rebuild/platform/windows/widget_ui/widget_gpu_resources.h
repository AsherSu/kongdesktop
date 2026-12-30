#pragma once
#include "platform/windows/widget_ui/widget_canvas.h"
#include <array>
#include <map>
#include <mutex>
#include <string>
#include <vector>
#include <memory>
namespace kongdesktop::platform::windows {
struct GpuProgram {
    std::string source;
    std::vector<unsigned char> vs, ps;
};
struct GpuTexture {
    unsigned width = 0, height = 0;
    std::vector<unsigned char> rgba;
};
struct GpuDraw {
    bool points = false, depth = false;
    unsigned blend = 0, count = 0, indexWidth = 0;
    std::shared_ptr<const std::vector<unsigned char>> vertices, indices;
    std::shared_ptr<const GpuProgram> program;
};
struct GpuScene {
    std::vector<GpuDraw> draws;
    std::map<std::string, GpuTexture> textures;
    std::map<std::string, float> defaults;
    std::array<float, 4> weights{};
    float exposure = 1;
    uint64_t bytes = 0;
};
struct GpuResources {
    unsigned version = 1;
    std::string catalog;
    std::map<std::string, std::shared_ptr<const GpuScene>> scenes;
    std::vector<std::shared_ptr<GpuProgram>> programs;
    std::once_flag compiled;
    bool ready = false;
    bool Compile(); // Widget worker only, before publishing a scene snapshot.
};
std::shared_ptr<GpuResources> ParseGpuResources(const std::string& json);
struct WidgetGpuLayer {
    std::shared_ptr<const GpuScene> scene;
    unsigned target = 0, fps = 60;
    WidgetRect bounds{};
    bool pointer = false;
    std::array<float, 4> mouse{};
    std::array<float, 256> values{}, seconds{};
};
} // namespace kongdesktop::platform::windows
