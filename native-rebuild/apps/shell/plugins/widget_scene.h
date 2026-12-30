#pragma once
#include <cstddef>
#include <cstdint>

// Mirrors kong-render/src/ffi.rs. The worker copies these borrowed slices
// before the next call. No script-controlled address crosses the pipe.
namespace kongdesktop::shell::plugins::scene {
struct Worker;
struct GradientStop {
    float offset;
    uint32_t rgba;
};
struct Gradient {
    float startX, startY, endX, endY;
    uint32_t count, linear;
    GradientStop stops[8];
};
struct Polygon {
    uint32_t count;
    float points[288][2];
};
struct Visual {
    float matrix[6], opacity;
    Polygon clip;
};
struct Command {
    uint32_t kind, color;
    float x, y, w, h, size, fraction;
    const char* label;
    size_t bytes;
    uint32_t align, weight, truncate, wrap, clamp, clipped;
    float clipX, clipY, clipW, clipH;
    Gradient gradient;
    Visual visual;
};
enum Event : uint32_t {
    Press = 1,
    DoublePress = 2,
    Hover = 4,
    Wheel = 8,
    Focus = 16,
    Navigation = 32,
    PointerDown = 64,
    PointerUp = 128
};
struct Hit {
    uint32_t target, events;
    float x, y, w, h;
    Polygon shape;
};
struct Frame {
    const Command* ops;
    size_t count;
    const Hit* hits;
    size_t hitCount;
    uint32_t dependencies, active, legacy, frameRate;
    uint64_t commits, layouts, repaints, samples;
};
extern "C" {
Worker* kong_scene_create();
void kong_scene_destroy(Worker*);
using AssetCallback = int (*)(void*, const char*, size_t, uint32_t, uint32_t, const uint32_t*, size_t);
int kong_scene_gpu(Worker*, const char*, size_t);
int kong_scene_assets(Worker*, const char*, size_t, uint32_t, AssetCallback, void*);
int kong_scene_external_image(Worker*, uint32_t);
int kong_scene_frame(Worker*, const char*, size_t, float, float, uint64_t, Frame*);
}
} // namespace kongdesktop::shell::plugins::scene
