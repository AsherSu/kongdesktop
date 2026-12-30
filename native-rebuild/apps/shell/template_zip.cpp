#include "apps/shell/template_zip.h"
#include <algorithm>
#include <array>
#include <stdexcept>
#include <windows.h>
#include <bcrypt.h>

#define MINIZ_NO_ARCHIVE_APIS
#define MINIZ_NO_DEFLATE_APIS
#define MINIZ_NO_ZLIB_APIS
#define MINIZ_NO_MALLOC
#include "vendor/miniz/miniz_tinfl.h"

namespace kongdesktop::shell::template_zip {
namespace {
constexpr uint32_t Local = 0x04034b50, Central = 0x02014b50, End = 0x06054b50;
void Require(bool ok) {
    if (!ok)
        throw std::runtime_error("ZIP 模板无效、已损坏或使用了不支持的压缩方式");
}
uint32_t Crc(uint32_t current, const char* data, size_t count) {
    static const auto table = [] {
        std::array<uint32_t, 256> values{};
        for (uint32_t i = 0; i < 256; ++i) {
            uint32_t v = i;
            for (int j = 0; j < 8; ++j)
                v = (v >> 1) ^ ((v & 1) ? 0xedb88320u : 0u);
            values[i] = v;
        }
        return values;
    }();
    for (size_t i = 0; i < count; ++i)
        current = (current >> 8) ^ table[(current ^ static_cast<unsigned char>(data[i])) & 255];
    return current;
}
uint32_t U16(const std::string& data, size_t pos) {
    return static_cast<uint8_t>(data.at(pos)) | (uint32_t(static_cast<uint8_t>(data.at(pos + 1))) << 8);
}
uint32_t U32(const std::string& data, size_t pos) {
    return U16(data, pos) | (U16(data, pos + 2) << 16);
}
uint64_t U64(const std::string& data, size_t pos) {
    return U32(data, pos) | (uint64_t(U32(data, pos + 4)) << 32);
}
void Put(std::ostream& out, uint64_t value, unsigned bytes = 4) {
    for (unsigned i = 0; i < bytes; ++i)
        out.put(static_cast<char>((value >> (8 * i)) & 255));
}
uint64_t Position(std::ostream& out, Format format) {
    const auto position = static_cast<std::streamoff>(out.tellp());
    if (position < 0 || !out)
        throw std::runtime_error("写入 ZIP 失败");
    if (format == Format::Template && static_cast<uint64_t>(position) > MaxBytes)
        throw std::runtime_error("模板超过 ZIP 的 4 GiB 限制");
    return static_cast<uint64_t>(position);
}
constexpr uint64_t MaxBackupFiles = 100000;
} // namespace

std::string Digest(const Source& source) {
    struct Hash {
        BCRYPT_HASH_HANDLE value{};
        ~Hash() {
            if (value)
                BCryptDestroyHash(value);
        }
    } hash;
    Require(BCryptCreateHash(BCRYPT_SHA256_ALG_HANDLE, &hash.value, nullptr, 0, nullptr, 0, 0) >= 0);
    source([&](const char* data, size_t n) {
        Require(n <= MAXDWORD && BCryptHashData(hash.value, reinterpret_cast<PUCHAR>(const_cast<char*>(data)),
                                                static_cast<ULONG>(n), 0) >= 0);
    });
    unsigned char digest[32];
    Require(BCryptFinishHash(hash.value, digest, sizeof(digest), 0) >= 0);
    std::string hex;
    for (auto b : digest) {
        hex += "0123456789abcdef"[b >> 4];
        hex += "0123456789abcdef"[b & 15];
    }
    return hex;
}
std::string StreamFile(const std::filesystem::path& path, uint64_t size, const Sink& sink) {
    std::ifstream input(path, std::ios::binary);
    Require(bool(input));
    return Digest([&](const Sink& hash) {
        std::array<char, 65536> buffer;
        while (size) {
            auto n = static_cast<size_t>(std::min<uint64_t>(size, buffer.size()));
            if (!input.read(buffer.data(), n))
                throw std::runtime_error("模板资源读取失败");
            hash(buffer.data(), n);
            if (sink)
                sink(buffer.data(), n);
            size -= n;
        }
        Require(input.peek() == std::char_traits<char>::eof() && !input.bad());
    });
}

Reader::Reader(const std::filesystem::path& path, Format format) : input_(path, std::ios::binary) {
    const bool backup = format == Format::Backup;
    const auto size = std::filesystem::file_size(path);
    Require(size >= 22 && (backup || size <= MaxBytes));
    auto read = [&](uint64_t offset, size_t n) {
        Require(offset <= size && n <= size - offset);
        std::string result(n, '\0');
        Require(bool(input_.seekg(offset).read(result.data(), n)));
        return result;
    };
    const auto tail = read(size - std::min<uint64_t>(size, 65557), std::min<uint64_t>(size, 65557));
    auto end = tail.size() - 22;
    while (U32(tail, end) != End || end + 22 + U16(tail, end + 20) != tail.size()) {
        Require(end != 0);
        --end;
    }
    uint64_t count = U16(tail, end + 10), central = U32(tail, end + 16), bytes = U32(tail, end + 12);
    uint64_t stop = size - tail.size() + end;
    Require(U32(tail, end + 4) == 0 && U16(tail, end + 8) == count);
    if (backup && (count == 0xffff || central > MaxBytes || bytes > MaxBytes)) {
        Require(stop >= 76);
        stop -= 76;
        const auto record = read(stop, 76);
        Require(U32(record, 0) == 0x06064b50 && U64(record, 4) == 44 && U64(record, 16) == 0 &&
                U32(record, 56) == 0x07064b50 && U32(record, 60) == 0 && U64(record, 64) == stop &&
                U32(record, 72) == 1);
        count = U64(record, 32);
        Require(count == U64(record, 24));
        bytes = U64(record, 40);
        central = U64(record, 48);
    }
    Require(count > 0 && count <= (backup ? MaxBackupFiles : 2050) && central <= stop && bytes == stop - central);
    uint64_t cursor = central, total = 0, nextLocal = 0;
    bool hasFolder = false;
    for (unsigned i = 0; i < count; ++i) {
        const auto h = read(cursor, 46);
        const auto flags = U16(h, 8), method = U16(h, 10), length = U16(h, 28);
        const auto mode = U16(h, 40) & 0170000;
        Require(U32(h, 0) == Central && U16(h, 34) == 0 && !(flags & ~0x80eu) && (method == 0 || method == 8) &&
                length > 0 && length <= (backup ? 1024u : 160u) && (mode == 0 || mode == 0100000 || mode == 0040000));
        auto name = read(cursor + 46, length);
        uint64_t local = U32(h, 42), packed = U32(h, 20), plain = U32(h, 24);
        if (backup) {
            Require(method == 0 && flags == 0x800 && packed == plain && !mode);
            const unsigned extra = (plain > MaxBytes ? 16u : 0u) + (local > MaxBytes ? 8u : 0u);
            Require(U16(h, 30) == (extra ? extra + 4 : 0));
            if (extra) {
                const auto field = read(cursor + 46 + length, extra + 4);
                Require(U16(field, 0) == 1 && U16(field, 2) == extra);
                if (plain > MaxBytes) {
                    plain = U64(field, 4);
                    packed = U64(field, 12);
                }
                if (local > MaxBytes)
                    local = U64(field, extra - 4);
            }
            Require(local == nextLocal);
        }
        cursor += 46ULL + length + U16(h, 30) + U16(h, 32);
        const auto header = read(local, 30);
        Require(U32(header, 0) == Local && U16(header, 6) == flags && U16(header, 8) == method &&
                U16(header, 26) == length && read(local + 30, length) == name);
        Entry entry{local + 30 + length + U16(header, 28), packed, plain, U32(h, 16), method == 8};
        Require(entry.offset <= central && packed <= central - entry.offset && (entry.deflated || plain == packed));
        if (!(flags & 8)) {
            Require(U32(header, 14) == entry.crc);
            if (plain > MaxBytes) {
                Require(backup && U16(header, 28) == 20 && U32(header, 18) == UINT32_MAX &&
                        U32(header, 22) == UINT32_MAX);
                const auto field = read(entry.offset - 20, 20);
                Require(U32(field, 0) == 0x00100001 && U64(field, 4) == plain && U64(field, 12) == packed);
            } else
                Require(U32(header, 18) == packed && U32(header, 22) == plain);
        }
        if (backup) {
            nextLocal = entry.offset + packed;
            Require(entries_.emplace(name, entry).second);
            continue;
        }
        total += entry.size;
        Require(total <= MaxBytes);
        std::replace(name.begin(), name.end(), '\\', '/');
        if (name == "assets/") {
            Require(!hasFolder && entry.size == 0);
            hasFolder = true;
            continue;
        }
        Require(mode != 0040000 && (name == "template.json" || name.rfind("assets/", 0) == 0) &&
                entries_.emplace(name, entry).second);
    }
    Require(cursor == stop &&
            (backup ? nextLocal == central && entries_.count("backup.json") : entries_.count("template.json") != 0));
}

void Reader::Extract(const std::string& name, uint64_t limit, const Sink& sink) {
    auto found = entries_.find(name);
    if (found == entries_.end())
        throw std::runtime_error("ZIP 中缺少模板资源");
    const auto& e = found->second;
    Require(e.size <= limit && bool(input_.seekg(e.offset)));
    uint32_t crc = ~0u;
    uint64_t remaining = e.packed, written = 0;
    auto emit = [&](const char* data, size_t n) {
        Require(n <= e.size - written);
        crc = Crc(crc, data, n);
        written += n;
        sink(data, n);
    };
    std::array<mz_uint8, 65536> buffer;
    auto refill = [&]() {
        auto n = static_cast<size_t>(std::min<uint64_t>(remaining, buffer.size()));
        Require(bool(input_.read(reinterpret_cast<char*>(buffer.data()), n)));
        remaining -= n;
        return n;
    };
    if (!e.deflated) {
        while (remaining) {
            const auto n = refill();
            emit(reinterpret_cast<const char*>(buffer.data()), n);
        }
    } else {
        tinfl_decompressor decoder{};
        tinfl_init(&decoder);
        std::array<mz_uint8, TINFL_LZ_DICT_SIZE> output{};
        size_t pos = 0, available = 0, at = 0;
        for (;;) {
            if (pos == available && remaining) {
                available = refill();
                pos = 0;
            }
            size_t used = available - pos, n = output.size() - at;
            const auto status = tinfl_decompress(&decoder, buffer.data() + pos, &used, output.data(),
                                                 output.data() + at, &n, remaining ? TINFL_FLAG_HAS_MORE_INPUT : 0);
            pos += used;
            emit(reinterpret_cast<const char*>(output.data() + at), n);
            at = (at + n) % output.size();
            if (status == TINFL_STATUS_DONE) {
                Require(pos == available && remaining == 0);
                break;
            }
            Require((used || n) && (status == TINFL_STATUS_HAS_MORE_OUTPUT ||
                                    (status == TINFL_STATUS_NEEDS_MORE_INPUT && remaining && pos == available)));
        }
    }
    Require(written == e.size && ~crc == e.crc);
}

// Media is already compressed. Store entries verbatim and backfill the CRC
// so ordinary ZIP tools can read the archive without a data descriptor.
Writer::Writer(const std::filesystem::path& path, Format format) : output_(path, std::ios::binary), format_(format) {}
void Writer::Header(const Entry& e, bool central) {
    auto& out = output_;
    const bool big = e.size > MaxBytes, farOffset = central && e.offset > MaxBytes;
    const unsigned extra = (big ? 16u : 0u) + (farOffset ? 8u : 0u);
    Put(out, central ? Central : Local);
    if (central)
        Put(out, extra ? 45 : 20, 2);
    Put(out, extra ? 45 : 20, 2);
    Put(out, 0x800, 2);
    Put(out, 0, 2);
    Put(out, 0x00210000); // DOS epoch
    Put(out, e.crc);
    Put(out, big ? UINT32_MAX : e.size);
    Put(out, big ? UINT32_MAX : e.size);
    Put(out, e.name.size(), 2);
    Put(out, extra ? extra + 4 : 0, 2);
    if (central) {
        Put(out, 0);
        Put(out, 0, 2);
        Put(out, 0);
        Put(out, farOffset ? UINT32_MAX : e.offset);
    }
    out << e.name;
    if (extra) {
        Put(out, 1, 2);
        Put(out, extra, 2);
        if (big) {
            Put(out, e.size, 8);
            Put(out, e.size, 8);
        }
        if (farOffset)
            Put(out, e.offset, 8);
    }
}
void Writer::Add(const std::string& name, const Source& source, uint64_t expectedSize) {
    const bool backup = format_ == Format::Backup;
    Require(!name.empty() && name.size() <= (backup ? 1024u : 160u) &&
            entries_.size() < (backup ? MaxBackupFiles : 2049));
    Entry e{name, Position(output_, format_), expectedSize, ~0u};
    Header(e, false);
    e.size = 0;
    source([&](const char* data, size_t n) {
        if (!backup && n > MaxBytes - e.size)
            throw std::runtime_error("模板资源过大");
        e.size += n;
        e.crc = Crc(e.crc, data, n);
        if (!output_.write(data, n))
            throw std::runtime_error("写入 ZIP 失败");
    });
    if (backup)
        Require(e.size == expectedSize);
    e.crc = ~e.crc;
    const auto end = Position(output_, format_);
    output_.seekp(e.offset);
    Header(e, false);
    output_.seekp(end);
    entries_.push_back(e);
}
void Writer::Finish() {
    const auto start = Position(output_, format_);
    for (const auto& e : entries_)
        Header(e, true);
    const auto finish = Position(output_, format_), size = finish - start;
    const auto count = entries_.size();
    if (start > MaxBytes || size > MaxBytes || count >= 0xffff) {
        Put(output_, 0x06064b50);
        Put(output_, 44, 8);
        Put(output_, 45, 2);
        Put(output_, 45, 2);
        Put(output_, 0, 8);
        Put(output_, count, 8);
        Put(output_, count, 8);
        Put(output_, size, 8);
        Put(output_, start, 8);
        Put(output_, 0x07064b50);
        Put(output_, 0);
        Put(output_, finish, 8);
        Put(output_, 1);
    }
    Put(output_, End);
    Put(output_, 0);
    Put(output_, std::min<size_t>(count, 0xffff), 2);
    Put(output_, std::min<size_t>(count, 0xffff), 2);
    Put(output_, std::min<uint64_t>(size, UINT32_MAX));
    Put(output_, std::min<uint64_t>(start, UINT32_MAX));
    Put(output_, 0, 2);
    Position(output_, format_);
    output_.close();
    if (!output_)
        throw std::runtime_error("保存 ZIP 失败");
}
} // namespace kongdesktop::shell::template_zip
