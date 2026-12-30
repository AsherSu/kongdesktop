#pragma once
#include <cstdint>
namespace kongdesktop::gpu {
// Anonymous bounded IPC. Only the host emits source. No includes, macros or file paths.
struct Program {
    uint32_t length, vsBytes, psBytes;
    char source[32768];
    unsigned char vs[65536], ps[65536];
};
struct Batch {
    uint32_t count;
    Program programs[8];
};
} // namespace kongdesktop::gpu
