#include "core/gpu/compiler_protocol.h"
#include <windows.h>
#include <d3dcompiler.h>
#include <wrl/client.h>
#include <cwchar>
#include <cstdio>
using namespace kongdesktop::gpu;
static bool Compile(Program& p, bool vertex) {
    Microsoft::WRL::ComPtr<ID3DBlob> code, errors;
    if (!p.length || p.length > sizeof p.source)
        return false;
    if (FAILED(D3DCompile(p.source, p.length, nullptr, nullptr, nullptr, vertex ? "VS" : "PS",
                          vertex ? "vs_5_0" : "ps_5_0", D3DCOMPILE_ENABLE_STRICTNESS | D3DCOMPILE_OPTIMIZATION_LEVEL2,
                          0, &code, &errors))) {
        if (errors)
            OutputDebugStringA(static_cast<const char*>(errors->GetBufferPointer()));
        return false;
    }
    if (code->GetBufferSize() > sizeof p.vs)
        return false;
    (vertex ? p.vsBytes : p.psBytes) = static_cast<uint32_t>(code->GetBufferSize());
    memcpy(vertex ? p.vs : p.ps, code->GetBufferPointer(), code->GetBufferSize());
    return true;
}
int wmain(int argc, wchar_t** argv) {
    if (argc != 2)
        return 2;
    const auto handle = reinterpret_cast<HANDLE>(std::wcstoull(argv[1], nullptr, 10));
    auto* batch = static_cast<Batch*>(MapViewOfFile(handle, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(Batch)));
    if (!batch || !batch->count || batch->count > 8)
        return 3;
    for (unsigned i = 0; i < batch->count; ++i) {
        auto& p = batch->programs[i];
        if (!Compile(p, true) || !Compile(p, false))
            return 4;
    }
    return 0;
}
