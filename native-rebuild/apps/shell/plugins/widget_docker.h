#pragma once
#include <string>
namespace kongdesktop::shell::plugins {
// Nonblocking, shared between visible instances. Only call after permission checks.
std::string DockerReading();
} // namespace kongdesktop::shell::plugins
