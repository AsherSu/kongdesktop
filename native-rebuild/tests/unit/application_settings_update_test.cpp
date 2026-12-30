#include "core/application_settings/application_settings.h"
#include <cstdlib>
#include <iostream>
#include <string>
using namespace kongdesktop::application_settings;
namespace {
const std::string backendOrigin = kongdesktop::service_endpoints::Origin;
void Check(bool ok, const char* reason) {
    if (!ok) {
        std::cerr << "FAIL: " << reason << '\n';
        std::exit(1);
    }
}
} // namespace
int main() {
    Check(EvaluateRelease(R"({"code":0,"data":{"available":false,"mandatory":false}})").update.status == "current",
          "new service reports current installation");
    Check(EvaluateRelease(R"({"version":"1.0.0"})").update.status == "error", "reject previous wire format");
    Check(EvaluateRelease(R"({"code":500,"data":{"available":false,"mandatory":false}})").update.status == "error",
          "reject Yudao errors");
    const auto envelope = std::string(R"({"code":0,"data":{"available":true,"mandatory":false,"buildNo":)") +
                          std::to_string(kongdesktop::service_endpoints::BuildNo + 1) +
                          R"(,"versionName":"99.0.0","downloadUrl":")" + backendOrigin +
                          R"(/downloads/latest.exe","sha256":")" + std::string(64, 'b') + R"(","byteCount":1024}})";
    Check(EvaluateRelease(envelope).update.status == "available", "verified release metadata translated");

    Check(CompareVersions(CurrentVersion, "0.9.9.9") == 1, "current release supersedes four-segment 0.9.9.9");
    Check(CompareVersions("1.0.3.2", "1.0.2.1") == 1, "release is newer than the accepted baseline");
    Check(CompareVersions("1.0.3.2", "1.0.3") == 1, "fourth version segment identifies the patch release");
    Check(CompareVersions("1.0.2.2", "1.0.2.1") == 1, "compare the fourth version segment");
    Check(CompareVersions("1.0.2", "1.0.2.1") == -1, "missing fourth segment is zero");
    Check(CompareVersions("1.0", "1.0.0.0") == 0, "zero padding is numerically equivalent");
    Check(CompareVersions("1.10.0", "1.9.99") == 1, "numeric not lexical version comparison");
    for (const auto* bad :
         {"", "1", "1.", "1..2", "1.2.3.4.5", "1.2-beta", "-1.2", " 1.2", "1.2e2", "999999999999999999999.0"})
        Check(!CompareVersions(bad, CurrentVersion), "reject malformed or overflowing versions");
    Check(EvaluateManifest("{\"version\":\"" KONGDESKTOP_VERSION "\"}").update.status == "current",
          "current native version does not require an installer");
    Check(EvaluateManifest(R"({"version":"0.9.9.9"})").update.status == "current",
          "accepted previous native version does not require an installer");
    Check(EvaluateManifest(R"({"version":"0.9.9","downloads":{}})").update.status == "current",
          "older official Electron manifest is current, without requiring irrelevant native download fields");
    Check(EvaluateManifest(R"({"version":"1.2.0","downloadUrl":"https://lumedesktop.com/old-electron.exe"})", "1.0.0")
                  .update.status == "incompatible",
          "new Electron package without explicit native identity is blocked");
    Check(EvaluateManifest(R"({"version":"1.2.0","runtime":"electron","channel":"native-verification"})", "1.0.0")
                  .update.status == "incompatible",
          "wrong runtime blocked");
    Check(
        EvaluateManifest(R"({"version":"1.2.0","runtime":"native-win32","channel":"stable"})", "1.0.0").update.status ==
            "incompatible",
        "wrong native channel blocked");
    for (const auto* body : {R"({"version":"1.2.0","runtime":null,"channel":"native-verification"})",
                             R"({"version":"1.2.0","runtime":["native-win32"],"channel":"native-verification"})",
                             R"({"version":"1.2.0","runtime":"native-win32","channel":1})"})
        Check(EvaluateManifest(body, "1.0.0").update.status == "incompatible",
              "new version requires explicit string identity, never a coerced one");
    const std::string valid =
        R"({"version":"1.0.0","runtime":"native-win32","channel":"native-verification","downloadUrl":")" +
        backendOrigin + R"(/downloads/KongdesktopSetup-1.0.0.exe","sha256":")" + std::string(64, 'a') +
        R"(","size":1024})";
    const auto release = EvaluateManifest(valid, "0.9.9");
    Check(release.update.status == "available" && release.update.version == "1.0.0" && release.error.empty() &&
              release.installer.size == 1024,
          "valid native metadata exposes a verified download descriptor");
    Check(IsOfficialUpdateUrl(backendOrigin + "/downloads/package.exe"), "configured release package URL is trusted");
    const std::string host = kongdesktop::service_endpoints::Host;
    for (const auto& bad : {backendOrigin + ":444/downloads/x.exe", "http://" + host + "/downloads/x.exe",
                            backendOrigin + ".evil.test/downloads/x.exe", "https://user@" + host + "/downloads/x.exe",
                            backendOrigin + "/other/x.exe", backendOrigin + "/downloads/x.exe?sig=x",
                            backendOrigin + "/downloads/x.exe#fragment"})
        Check(!IsOfficialUpdateUrl(bad), "strict official URL policy");
    for (const auto* bad : {R"({"version":"1.0.0","version":"1.0.2.1"})", R"({"version":123})", "{", "[]",
                            R"({"version":"1.0.0","runtime":"native-win32","channel":"native-verification"})"})
        Check(EvaluateManifest(bad, "0.9.9").update.status == "error",
              "invalid native metadata is not current or downloadable");
    const auto sizeField = valid.find("\"size\":1024");
    for (const auto* size : {"true", "1", "1073741825", "1.0", "\"1024\""}) {
        auto invalidSize = valid;
        invalidSize.replace(sizeField, std::string("\"size\":1024").size(), std::string("\"size\":") + size);
        Check(EvaluateManifest(invalidSize, "0.9.9").update.status == "error",
              "installer metadata has strictly bounded integer size");
    }
    Check(EvaluateManifest(std::string(65537, ' ')).update.status == "error", "bounded manifest");
    std::cout << "application settings update policy passed\n";
}
