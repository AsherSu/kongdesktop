#include "widget_gpu_resources.h"
#include "vendor/nlohmann/json.hpp"
#include <windows.h>
#include <wincrypt.h>
#include <algorithm>
#include <cmath>
#include <set>

namespace kongdesktop::platform::windows {
namespace {
using Json = nlohmann::json;
using Bytes = std::vector<unsigned char>;
void Require(bool ok) {
    if (!ok)
        throw std::invalid_argument("invalid GPU resources");
}
void Fields(const Json& j, std::initializer_list<std::string_view> keys) {
    Require(j.is_object());
    for (const auto& item : j.items())
        Require(std::find(keys.begin(), keys.end(), item.key()) != keys.end());
}
unsigned UInt(const Json& v, unsigned max) {
    Require(v.is_number_unsigned() && v <= max);
    return v.get<unsigned>();
}
float Scalar(const Json& v, float lo = -1e6f, float hi = 1e6f) {
    Require(v.is_number());
    const float x = v.get<float>();
    Require(x >= lo && x <= hi);
    return x;
}
std::string Type(unsigned n) {
    return n == 1 ? "float" : "float" + std::to_string(n);
}
// Operands reference previously emitted locals only. No package strings are used as identifiers.
struct Graph {
    const GpuScene& scene;
    const unsigned stride;
    const bool fragment;
    unsigned frames = 1, vertices = 1;
    std::vector<unsigned> widths;
    std::string code;
    Graph(const GpuScene& s, unsigned step, bool pixel) : scene(s), stride(step), fragment(pixel) {}
    unsigned Index(const Json& j) const {
        const auto n = UInt(j, 511);
        Require(n < widths.size());
        return n;
    }
    std::string Ref(const Json& j, unsigned width = 0) const {
        const auto i = Index(j);
        Require(!width || widths[i] == width);
        return "v" + std::to_string(i);
    }
    void Emit(const Json& n) {
        Require(n.is_array() && !n.empty() && n.size() <= 5);
        const auto op = n.at(0).get<std::string>();
        auto argc = [&](size_t count) { Require(n.size() == count + 1); };
        unsigned w = 1;
        std::string expr;
        if (op == "const") {
            argc(1);
            Scalar(n.at(1));
            expr = Json(n.at(1).get<double>()).dump();
        } else if (op == "time") {
            argc(0);
            expr = "frame.z";
        } else if (op == "viewport") {
            argc(0);
            w = 2;
            expr = "frame.xy";
        } else if (op == "pointer") {
            argc(0);
            w = 4;
            expr = "pointerData";
        } else if (op == "uv" || op == "color") {
            argc(0);
            Require(fragment);
            w = op == "uv" ? 2 : 4;
            expr = "i." + op;
        } else if (op == "attr") {
            argc(1);
            Require(!fragment);
            w = 4;
            expr = "data[id*" + std::to_string(stride) + "+" + std::to_string(UInt(n.at(1), stride - 1)) + "]";
        } else if (op == "sampleAttr") {
            argc(2);
            Require(!fragment);
            w = 4;
            const auto slot = UInt(n.at(1), stride - 1);
            const auto f = Ref(n.at(2), 1);
            const auto clamped = "clamp(" + f + ",0.," + std::to_string(frames - 1) + ".)";
            const auto at = [&](const std::string& frame) {
                return "data[(uint(" + frame + ")*" + std::to_string(vertices) + "+id)*" + std::to_string(stride) +
                       "+" + std::to_string(slot) + "]";
            };
            expr =
                "lerp(" + at("floor(" + clamped + ")") + "," + at("ceil(" + clamped + ")") + ",frac(" + clamped + "))";
        } else if (op == "texture") {
            argc(2);
            Require(fragment);
            w = 4;
            const auto found = scene.textures.find(n.at(1).get<std::string>());
            Require(found != scene.textures.end());
            const auto index = std::distance(scene.textures.begin(), found);
            expr = "images[" + std::to_string(index) + "].Sample(modelSampler," + Ref(n.at(2), 2) + ")";
        } else if (op == "uniform") {
            argc(1);
            const auto found = scene.defaults.find(n.at(1).get<std::string>());
            Require(found != scene.defaults.end());
            const auto i = std::distance(scene.defaults.begin(), found);
            expr = "params[" + std::to_string(i / 4) + "][" + std::to_string(i % 4) + "]";
        } else if (op == "swizzle") {
            argc(2);
            const auto& mask = n.at(2).get_ref<const std::string&>();
            Require(!mask.empty() && mask.size() <= 4 &&
                    mask.find_first_not_of(std::string("xyzw").substr(0, widths[Index(n.at(1))])) == std::string::npos);
            w = static_cast<unsigned>(mask.size());
            expr = Ref(n.at(1)) + "." + mask;
        } else if (op == "vec") {
            Require(n.size() >= 3);
            w = 0;
            for (size_t k = 1; k < n.size(); ++k) {
                w += widths[Index(n.at(k))];
                expr += (k == 1 ? "" : ",") + Ref(n.at(k));
            }
            Require(w <= 4);
            expr = Type(w) + "(" + expr + ")";
        } else {
            static const std::set<std::string> unary = {"sin",  "cos", "abs",      "frac",      "floor",
                                                        "sqrt", "exp", "saturate", "normalize", "length"};
            static const std::map<std::string, std::string> math = {
                {"add", "+"}, {"sub", "-"}, {"mul", "*"}, {"div", "/"}};
            static const std::set<std::string> binary = {"dot", "cross", "min", "max", "pow", "step"};
            Require(unary.count(op) || math.count(op) || binary.count(op) || op == "mix" || op == "clamp" ||
                    op == "smoothstep");
            argc(unary.count(op) ? 1 : math.count(op) || binary.count(op) ? 2 : 3);
            for (size_t k = 1; k < n.size(); ++k) {
                const auto a = widths[Index(n.at(k))];
                Require(a == w || a == 1 || w == 1);
                w = std::max(w, a);
            }
            if (op == "dot" || op == "cross")
                Require(widths[Index(n.at(1))] == w && widths[Index(n.at(2))] == w && (op != "cross" || w == 3));
            if (math.count(op))
                expr = Ref(n.at(1)) + math.at(op) + Ref(n.at(2));
            else {
                expr = (op == "mix" ? "lerp" : op) + "(";
                for (size_t k = 1; k < n.size(); ++k)
                    expr += (k == 1 ? "" : ",") + Ref(n.at(k));
                expr += ")";
            }
            if (op == "dot" || op == "length")
                w = 1;
        }
        code += Type(w) + " v" + std::to_string(widths.size()) + "=" + expr + ";\n";
        widths.push_back(w);
    }
};
std::string Material(const GpuScene& scene, const Json& draw, bool points, unsigned stride, unsigned maxSize,
                     unsigned frames, unsigned vertices) {
    const auto& v = draw.at("vertex");
    const auto& f = draw.at("fragment");
    Require(v.is_array() && f.is_array() && f.size() <= 64 && v.size() + f.size() <= 512);
    Graph vs(scene, stride, false), ps(scene, stride, true);
    vs.frames = frames;
    vs.vertices = vertices;
    for (const auto& op : v)
        vs.Emit(op);
    for (const auto& op : f)
        ps.Emit(op);
    std::string shader = R"(
cbuffer Frame : register(b0) {float4 frame;float4 pointerData;float4 params[64];float4 weights;};
StructuredBuffer<float4> data : register(t0);
Texture2D images[16] : register(t2);
SamplerState modelSampler : register(s0);
struct Varying {float4 pos:SV_Position;float4 color:COLOR0;float2 uv:TEXCOORD0;};
Varying VS(uint vertex:SV_VertexID,uint instance:SV_InstanceID){
Varying o;
)";
    shader += points ? "uint id=instance;\n" : "uint id=vertex;\n";
    shader += vs.code + "o.pos=" + vs.Ref(draw.at("position"), 4) + ";o.color=" + vs.Ref(draw.at("color"), 4) + ";\n";
    if (points) {
        shader += "o.uv=float2(vertex&1,vertex>>1)*2-1;\n";
        shader += "o.pos.xy+=o.uv*clamp(" + vs.Ref(draw.at("size"), 1) + ",0," + std::to_string(maxSize) +
                  ")*o.pos.w/frame.xy;\n";
    } else
        shader += "o.uv=" + (draw.contains("uv") ? vs.Ref(draw.at("uv"), 2) : "float2(0,0)") + ";\n";
    shader +=
        "return o;}\nfloat4 PS(Varying i):SV_Target{\n" + ps.code + "float4 c=" + ps.Ref(draw.at("output"), 4) + ";\n";
    if (draw.contains("alphaCutoff"))
        shader += "clip(c.a-" + Json(Scalar(draw.at("alphaCutoff"), 0, 1)).dump() + ");\n";
    shader += "c.a=saturate(c.a);return float4(clamp(c.rgb,0,16)*c.a,c.a);}\n";
    Require(shader.size() <= 65536);
    return shader;
}
} // namespace
std::shared_ptr<GpuResources> ParseGpuResources(const std::string& json) {
    const auto root = Json::parse(json, [](int depth, Json::parse_event_t, Json&) {
        Require(depth <= 10);
        return true;
    });
    Fields(root, {"version", "buffers", "scenes", "textures", "models"});
    const auto version = UInt(root.at("version"), 2);
    Require(version == 1 || version == 2);
    Require(version == 2 || json.size() <= 8388608);
    Require(version == 2 || (!root.contains("textures") && !root.contains("models")));
    const auto& buffers = root.at("buffers");
    const auto& scenes = root.at("scenes");
    Require(buffers.is_object() && !buffers.empty() && buffers.size() <= 32 && scenes.is_object() && !scenes.empty() &&
            scenes.size() <= 8);
    std::map<std::string, std::shared_ptr<Bytes>> decoded;
    size_t total = 0;
    for (const auto& b : buffers.items()) {
        const auto& key = b.key();
        Require(!key.empty() && key.size() <= 48 && key[0] >= 'a' && key[0] <= 'z' &&
                key.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_-") == std::string::npos);
        const auto& data = b.value().get_ref<const std::string&>();
        DWORD len = 0;
        constexpr DWORD flags = CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT;
        Require(!data.empty() && data.size() % 4 == 0 &&
                data.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=") ==
                    std::string::npos);
        Require(CryptStringToBinaryA(data.data(), static_cast<DWORD>(data.size()), flags, nullptr, &len, nullptr,
                                     nullptr) &&
                len > 0 && (total += len) <= (version == 2 ? 16777216u : 4194304u));
        auto bytes = std::make_shared<Bytes>(len);
        Require(CryptStringToBinaryA(data.data(), static_cast<DWORD>(data.size()), flags, bytes->data(), &len, nullptr,
                                     nullptr) &&
                len == bytes->size());
        decoded.emplace(key, bytes);
    }
    auto result = std::make_shared<GpuResources>();
    result->version = version;
    Json catalog = Json::object();
    std::set<std::string> checked;
    std::map<std::string, GpuTexture> textures;
    if (root.contains("textures")) {
        const auto& ts = root.at("textures");
        Require(ts.is_object() && ts.size() <= 16);
        for (const auto& entry : ts.items()) {
            const auto& name = entry.key();
            Require(!name.empty() && name.size() <= 48 && name[0] >= 'a' && name[0] <= 'z' &&
                    name.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789_-") == std::string::npos);
            const auto& t = entry.value();
            Fields(t, {"width", "height", "rgba"});
            GpuTexture tex;
            tex.width = UInt(t.at("width"), 2048);
            tex.height = UInt(t.at("height"), 2048);
            Require(tex.width && tex.height);
            const auto& data = t.at("rgba").get_ref<const std::string&>();
            DWORD len = 0;
            Require(data.size() == ((size_t(tex.width) * tex.height * 4 + 2) / 3) * 4 &&
                    data.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=") ==
                        std::string::npos);
            Require(CryptStringToBinaryA(data.data(), static_cast<DWORD>(data.size()),
                                         CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT, nullptr, &len, nullptr, nullptr));
            Require(len == uint64_t(tex.width) * tex.height * 4 && (total += len) <= 16777216u);
            tex.rgba.resize(len);
            Require(CryptStringToBinaryA(data.data(), static_cast<DWORD>(data.size()),
                                         CRYPT_STRING_BASE64 | CRYPT_STRING_STRICT, tex.rgba.data(), &len, nullptr,
                                         nullptr));
            textures.emplace(entry.key(), std::move(tex));
        }
    }
    for (const auto& item : scenes.items()) {
        const auto& spec = item.value();
        Fields(spec, {"uniforms", "draws", "post"});
        auto scene = std::make_shared<GpuScene>();
        scene->textures = textures;
        for (const auto& t : textures)
            scene->bytes += t.second.rgba.size() * 4 / 3;
        const auto& uniforms = spec.at("uniforms");
        Require(uniforms.is_object() && uniforms.size() <= (version == 2 ? 256u : 16u));
        catalog[item.key()] = uniforms;
        for (const auto& u : uniforms.items())
            scene->defaults.emplace(u.key(), Scalar(u.value().at("default")));
        if (spec.contains("post")) {
            const auto& post = spec.at("post");
            Fields(post, {"bloom", "exposure"});
            const auto& weights = post.at("bloom");
            Require(weights.is_array() && weights.size() == 4);
            for (unsigned k = 0; k < 4; ++k)
                scene->weights[k] = Scalar(weights.at(k), 0, 2);
            scene->exposure = Scalar(post.at("exposure"), 0, 8);
        }
        const auto& draws = spec.at("draws");
        Require(draws.is_array() && !draws.empty() && draws.size() <= 32);
        unsigned points = 0, triangles = 0;
        uint64_t fragments = 0;
        for (const auto& j : draws) {
            Fields(j, {"kind", "buffer", "stride", "indices", "indexType", "blend", "depth", "vertex", "position",
                       "color", "size", "maxSize", "uv", "fragment", "output", "frames", "alphaCutoff"});
            GpuDraw draw;
            draw.points = j.at("kind") == "points";
            Require(draw.points || j.at("kind") == "triangles");
            const auto key = j.at("buffer").get<std::string>();
            draw.vertices = decoded.at(key);
            const auto stride = UInt(j.at("stride"), 128);
            Require(stride && stride % 16 == 0 && draw.vertices->size() % stride == 0);
            const auto frames = j.contains("frames") ? UInt(j.at("frames"), 4096) : 1u;
            Require(frames && draw.vertices->size() / stride % frames == 0 && (version == 2 || frames == 1));
            const auto count = static_cast<unsigned>(draw.vertices->size() / stride / frames);
            Require(count > 0);
            if (checked.insert(key).second)
                for (size_t i = 0; i < draw.vertices->size(); i += 4) {
                    float value;
                    memcpy(&value, draw.vertices->data() + i, 4);
                    Require(std::isfinite(value) && std::abs(value) <= 1e6f);
                }
            draw.count = count;
            if (j.contains("indices")) {
                Require(!draw.points);
                draw.indices = decoded.at(j.at("indices").get<std::string>());
                draw.indexWidth = j.at("indexType") == "u16" ? 2 : j.at("indexType") == "u32" ? 4 : 0;
                Require(draw.indexWidth && draw.indices->size() % draw.indexWidth == 0);
                draw.count = static_cast<unsigned>(draw.indices->size() / draw.indexWidth);
                Require(draw.count <= 300000);
                for (size_t i = 0; i < draw.indices->size(); i += draw.indexWidth) {
                    unsigned index = 0;
                    memcpy(&index, draw.indices->data() + i, draw.indexWidth);
                    Require(index < count);
                }
            } else
                Require(!j.contains("indexType"));
            if (draw.points) {
                points += count;
                triangles += count * 2;
            } else {
                Require(draw.count % 3 == 0);
                triangles += draw.count / 3;
            }
            Require(points <= 65536 && triangles <= 100000);
            const auto blend = j.at("blend").get<std::string>();
            Require(blend == "add" || blend == "alpha" || blend == "opaque");
            draw.blend = blend == "add" ? 1 : blend == "alpha" ? 2 : 0;
            draw.depth = j.at("depth").get<bool>();
            const auto maxSize = j.contains("maxSize") ? UInt(j.at("maxSize"), 192) : 16u;
            Require(maxSize > 0);
            if (draw.points)
                fragments += uint64_t(maxSize) * maxSize * draw.count;
            Require(fragments <= 32000000);
            if (version == 1) {
                Require(!j.contains("frames") && !j.contains("alphaCutoff"));
                Require(j.at("vertex").size() + j.at("fragment").size() <= 256);
                for (const auto& node : j.at("vertex"))
                    Require(node.at(0) != "sampleAttr");
            }
            const auto source = Material(*scene, j, draw.points, stride / 16, maxSize, frames, count);
            Require(version == 2 || source.size() <= 32768);
            for (const auto& p : result->programs)
                if (p->source == source)
                    draw.program = p;
            if (!draw.program) {
                Require(result->programs.size() < (version == 2 ? 32u : 8u));
                auto p = std::make_shared<GpuProgram>();
                p->source = source;
                result->programs.push_back(p);
                draw.program = p;
            }
            scene->bytes += draw.vertices->size() + (draw.indices ? draw.indices->size() : 0);
            scene->draws.push_back(std::move(draw));
        }
        result->scenes.emplace(item.key(), scene);
    }
    result->catalog = catalog.dump();
    return result;
}
} // namespace kongdesktop::platform::windows
