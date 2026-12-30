// Explicit developer probe. Uses the same backend and SDK mapping as the client.
// Never reads or writes the user's profile. Network use is opt-in via this executable.
#include "platform/windows/weather/weather_backend.h"
#include "platform/windows/weather/weather_http.h"
#include "apps/shell/plugins/widget_host.h"
#include "vendor/nlohmann/json.hpp"
#include <objbase.h>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
namespace {
using namespace kongdesktop;
using namespace platform::windows;
using Json = nlohmann::json;
void Save(const std::filesystem::path& path, const Json& value) {
    std::ofstream file(path, std::ios::binary | std::ios::trunc);
    if (!file || !(file << value.dump(2) << '\n'))
        throw std::runtime_error("Cannot write probe output");
}
} // namespace
int wmain(int argc, wchar_t** argv) {
    if (argc != 3) {
        std::cerr << "Usage: KongWeatherFetch <city-id|auto> <samples.json>\n";
        return 2;
    }
    std::string city;
    for (const wchar_t* c = argv[1]; *c; ++c) {
        if (*c > 127)
            return 2;
        city.push_back(static_cast<char>(*c));
    }
    if (!weather::ValidCity(city)) {
        std::cerr << "Unknown city id\n";
        return 2;
    }
    const auto initialized = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(initialized))
        return 1;
    int exitCode = 0;
    try {
        const auto output = std::filesystem::absolute(argv[2]);
        std::filesystem::create_directories(output.parent_path());
        WeatherHttp http;
        auto requests = Json::array();
        WeatherBackendOptions options;
        options.cache = LocalWeatherCache(output.parent_path() / "weather-cache");
        options.systemLocation = city == "auto";
        options.transport = [&](const weather::HttpRequest& request, const weather::Cancellation& cancel) {
            const auto result = http.Get(request, cancel);
            requests.push_back({{"url", request.url}, {"status", result.status}, {"bytes", result.body.size()}});
            return result;
        };
        auto backend = CreateWeatherBackend(options);
        weather::Cancellation cancel;
        const auto first = backend->Fetch(city, cancel);
        if (!first.result.snapshot) {
            std::cerr << Json({{"ok", false}, {"error", static_cast<int>(first.result.error)}, {"requests", requests}})
                             .dump(2)
                      << '\n';
            throw std::runtime_error("Real weather fetch failed");
        }
        const auto count = requests.size();
        const auto second = backend->Fetch(city, cancel);
        const bool memoryHit = second.result.snapshot.has_value() && requests.size() == count;
        backend.reset();
        backend = CreateWeatherBackend(options);
        const auto third = backend->Fetch(city, cancel);
        const bool diskHit = third.result.snapshot.has_value() && requests.size() == count;
        shell::plugins::Metrics metrics;
        metrics.ApplyWeather(*first.result.snapshot);
        Json data = {{"weather", *metrics.weather},
                     {"weatherHumidity", *metrics.weatherHumidity},
                     {"weatherCondition", *metrics.weatherCondition},
                     {"weatherCity", *metrics.weatherCity},
                     {"weatherSource", *metrics.weatherSource},
                     {"weatherUpdatedAt", *metrics.weatherUpdatedAt},
                     {"weatherIsDay", *metrics.weatherIsDay},
                     {"weatherStale", *metrics.weatherStale}};
        Save(output, Json::array({{{"time", 0}, {"data", data}}}));
        const auto& snapshot = *first.result.snapshot;
        Json proof = {{"ok", memoryHit && diskHit && !first.cacheWriteFailed},
                      {"capturedAt", WeatherNow()},
                      {"cityId", city},
                      {"dataKind", "forecast"},
                      {"data", data},
                      {"sourceUpdatedAt", snapshot.sourceUpdatedAt},
                      {"validAt", snapshot.validAt},
                      {"networkRequests", count},
                      {"cacheHitSecondFetch", memoryHit},
                      {"diskCacheHit", diskHit},
                      {"cacheWriteFailed", first.cacheWriteFailed},
                      {"requests", requests}};
        Save(output.parent_path() / (output.stem().wstring() + L"-proof.json"), proof);
        std::cout << proof.dump(2) << '\n';
        if (!proof["ok"].get<bool>())
            exitCode = 1;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        exitCode = 1;
    }
    CoUninitialize();
    return exitCode;
}
