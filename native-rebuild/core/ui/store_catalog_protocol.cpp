#include "core/ui/store_catalog_protocol.h"
#include "vendor/nlohmann/json.hpp"
#include <set>
#include <string>

namespace kongdesktop::ui {

std::optional<StoreCatalogCommand> ParseStoreCatalogCommand(std::wstring_view message) noexcept {
    try {
        if (message.empty() || message.size() > 512) return {};
        bool invalid = false;
        std::set<std::string> keys;
        const auto json = nlohmann::json::parse(message.begin(), message.end(),
            [&](int depth, nlohmann::json::parse_event_t event, nlohmann::json& value) {
                if (depth > 1) invalid = true;
                if (event == nlohmann::json::parse_event_t::key &&
                    !keys.insert(value.get<std::string>()).second) invalid = true;
                return true;
            }, false);
        if (invalid || !json.is_object() || json.size() != 5 ||
            !json.contains("version") || !json.at("version").is_number_integer() || json.at("version") != 1 ||
            !json.contains("scope") || !json.at("scope").is_string() || json.at("scope") != "store-catalog" ||
            !json.contains("action") || !json.at("action").is_string() ||
            !json.contains("catalog") || !json.at("catalog").is_string() ||
            !json.contains("requestId") || !json.at("requestId").is_number_integer()) return {};

        StoreCatalogCommand command;
        const auto catalog = json.at("catalog").get<std::string>();
        if (catalog == "templates") command.catalog = StoreCatalogKind::Templates;
        else if (catalog == "widgets") command.catalog = StoreCatalogKind::Widgets;
        else if (catalog == "wallpapers") command.catalog = StoreCatalogKind::Wallpapers;
        else return {};

        const auto action = json.at("action").get<std::string>();
        if (action == "load") command.action = StoreCatalogAction::Load;
        else if (action == "cancel") command.action = StoreCatalogAction::Cancel;
        else return {};

        const auto requestId = json.at("requestId").get<std::int64_t>();
        constexpr std::int64_t maxSafeInteger = 9007199254740991LL;
        if (requestId < 1 || requestId > maxSafeInteger) return {};
        command.requestId = static_cast<std::uint64_t>(requestId);
        return command;
    } catch (...) {
        return {};
    }
}

} // namespace kongdesktop::ui
