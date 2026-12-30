#pragma once
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <functional>
#include <map>
#include <string>
#include <vector>

namespace kongdesktop::shell::template_zip {
using Sink = std::function<void(const char*, size_t)>;
using Source = std::function<void(const Sink&)>;
inline constexpr uint64_t MaxBytes = 0xfffffffeULL;
std::string Digest(const Source& source);
std::string StreamFile(const std::filesystem::path& path, uint64_t size, const Sink& sink = {});

enum class Format {
    Template,
    Backup
};
// Callers request only manifest entries; the ZIP reader never resolves filesystem paths.
class Reader {
  public:
    explicit Reader(const std::filesystem::path&, Format = Format::Template);
    void Extract(const std::string& name, uint64_t limit, const Sink& sink);
    size_t Count() const {
        return entries_.size();
    }
    void Close() {
        input_.close();
    }

  private:
    struct Entry {
        uint64_t offset, packed, size;
        uint32_t crc;
        bool deflated;
    };
    std::ifstream input_;
    std::map<std::string, Entry> entries_;
};

class Writer {
  public:
    explicit Writer(const std::filesystem::path&, Format = Format::Template);
    void Add(const std::string& name, const Source& source, uint64_t expectedSize = 0);
    void Finish();

  private:
    struct Entry {
        std::string name;
        uint64_t offset, size;
        uint32_t crc;
    };
    void Header(const Entry&, bool central);
    std::ofstream output_;
    std::vector<Entry> entries_;
    Format format_;
};
} // namespace kongdesktop::shell::template_zip
