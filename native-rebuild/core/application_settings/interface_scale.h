#pragma once

namespace kongdesktop::interface_scale {
inline constexpr int Minimum = 50;
inline constexpr int Default = 75;
inline constexpr int Maximum = 100;

constexpr bool IsValid(int percent) noexcept {
    return percent >= Minimum && percent <= Maximum;
}
}  // namespace kongdesktop::interface_scale
