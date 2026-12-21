#pragma once

#include <cstdint>
#include <optional>
#include <string_view>

namespace kongdesktop::ui {

enum class StoreCatalogKind {
    Templates,
    Widgets,
    Wallpapers
};

enum class StoreCatalogAction {
    Load,
    Cancel
};

struct StoreCatalogCommand {
    StoreCatalogKind catalog = StoreCatalogKind::Templates;
    StoreCatalogAction action = StoreCatalogAction::Load;
    std::uint64_t requestId = 0;
};

std::optional<StoreCatalogCommand> ParseStoreCatalogCommand(std::wstring_view message) noexcept;

} // namespace kongdesktop::ui
