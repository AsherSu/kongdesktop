#pragma once
#include <cstdint>
#include <string>
#include <string_view>
#include <stdexcept>
namespace kongdesktop::shell::plugins {
class PatchWire {
    uint32_t sequence_ = 0;
    std::string previous_;
    static uint32_t Field(std::string_view data, size_t i) {
        uint32_t v = 0;
        for (unsigned j = 0; j < 4; ++j)
            v |= uint32_t(static_cast<uint8_t>(data[i + j])) << (8 * j);
        return v;
    }

  public:
    struct MissingBase : std::runtime_error {
        MissingBase() : std::runtime_error("widget patch base mismatch") {}
    };
    static constexpr size_t Header = 20, Limit = 35000;
    static size_t Size(std::string_view data) {
        if (data.size() < Header || data.substr(0, 4) != "KGP1" || !Field(data, 12) || Field(data, 12) > Limit ||
            !Field(data, 16) || Field(data, 16) > Limit)
            throw std::runtime_error("invalid widget patch header");
        return Header + Field(data, 12);
    }
    std::string Decode(std::string_view packet) {
        if (Size(packet) != packet.size() || sequence_ == UINT32_MAX || Field(packet, 4) != sequence_ + 1)
            throw std::runtime_error("widget patch sequence mismatch");
        const auto base = Field(packet, 8), expected = Field(packet, 16);
        if (base && base != sequence_)
            throw MissingBase();
        std::string next;
        next.reserve(expected);
        auto bytes = packet.substr(Header);
        if (!base)
            next.assign(bytes);
        else
            while (!bytes.empty()) {
                const unsigned tag = static_cast<uint8_t>(bytes.front());
                bytes.remove_prefix(1);
                const size_t length = tag < 128 ? tag + 1 : tag - 124;
                if (next.size() + length > expected || bytes.size() < (tag < 128 ? length : 2))
                    throw std::runtime_error("invalid patch run");
                if (tag < 128) {
                    next.append(bytes.substr(0, length));
                    bytes.remove_prefix(length);
                } else {
                    const auto offset = static_cast<uint8_t>(bytes[0]) + 256u * static_cast<uint8_t>(bytes[1]);
                    if (offset + length > previous_.size())
                        throw std::runtime_error("invalid patch reference");
                    next.append(previous_, offset, length);
                    bytes.remove_prefix(2);
                }
            }
        if (next.size() != expected)
            throw std::runtime_error("widget patch length mismatch");
        previous_ = next;
        ++sequence_;
        return next;
    }
};
} // namespace kongdesktop::shell::plugins
