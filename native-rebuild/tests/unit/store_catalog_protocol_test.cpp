#include "core/ui/store_catalog_protocol.h"
#include <cstdlib>
#include <string>

using namespace kongdesktop::ui;

void Require(bool condition) {
    if (!condition) std::abort();
}

int main() {
    const auto templates = ParseStoreCatalogCommand(
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":7}");
    Require(templates && templates->action == StoreCatalogAction::Load);
    Require(templates->catalog == StoreCatalogKind::Templates);
    Require(templates->requestId == 7);

    const auto cancel = ParseStoreCatalogCommand(
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"cancel\",\"catalog\":\"widgets\",\"requestId\":12}");
    Require(cancel && cancel->action == StoreCatalogAction::Cancel);
    Require(cancel->catalog == StoreCatalogKind::Widgets);
    Require(cancel->requestId == 12);
    const auto papers = ParseStoreCatalogCommand(
        LR"({"version":1,"scope":"store-catalog","action":"load","catalog":"wallpapers","requestId":1})");
    Require(papers && papers->catalog==StoreCatalogKind::Wallpapers);

    for (const auto* input : {
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"other\",\"requestId\":1}",
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"delete\",\"catalog\":\"templates\",\"requestId\":1}",
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":0}",
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":1.5}",
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":9007199254740992}",
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":1,\"extra\":true}",
        L"{\"version\":1,\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":1}",
        L"{\"version\":1,\"scope\":\"store-catalog\",\"action\":\"load\",\"catalog\":\"templates\",\"requestId\":1,\"nested\":{}}"
    }) {
        Require(!ParseStoreCatalogCommand(input));
    }
}
