#include "apps/shell/store_download.h"
#include "apps/shell/desktop_templates.h"
#include "core/wallpaper/publication_cover.h"
#include "platform/windows/account/http.h"
#include <bcrypt.h>
#include <algorithm>
#include <fstream>
#include <set>

namespace kongdesktop::shell {
namespace fs = std::filesystem;
namespace {
using account::Bytes;
void Require(bool ok) {
    if (!ok) throw account::Failure(account::Error::StoreVerificationFailed);
}
Bytes Sha1(const Bytes &block) {
    Bytes digest(20);
    Require(BCryptHash(BCRYPT_SHA1_ALG_HANDLE,nullptr,0,const_cast<PUCHAR>(block.data()),
                       static_cast<ULONG>(block.size()),digest.data(),static_cast<ULONG>(digest.size()))>=0);
    return digest;
}
fs::path TemporaryPath(const account::Json &product,bool wallpaper) {
    const auto url=product.at("assetUrl").get<std::string>();
    auto ext=url.substr(url.rfind('.'));
    static const std::set<std::string> media{".jpg",".jpeg",".png",".webp",".bmp",".gif",".avif",".mp4",".mov",
                                             ".avi",".mkv",".m4v",".webm"};
    Require(wallpaper ? media.count(ext)!=0 && url.find("/wallpaper/")!=url.npos :
                        ext==".zip" && url.find("/template/")!=url.npos);
    const auto directory=fs::temp_directory_path()/("KongStore-"+account::Base64(account::RandomBytes(18)));
    Require(fs::create_directory(directory));
    return directory / ((wallpaper?"wallpaper":"template")+ext);
}
std::string DownloadCover(const account::Json &product,const std::string &assetUrl,
                          const account::Cancellation &cancel) {
    // Only fetch the sibling cover from this publication. An unavailable
    // thumbnail must not discard a verified ZIP or wallpaper.
    if (!product.contains("coverUrl")) return {};
    try {
        account::HttpRequest request;
        request.target=account::Target::StoreCover;
        request.url=assetUrl.substr(0,assetUrl.rfind('/')+1)+"cover.webp";
        if (product.at("coverUrl")!=request.url) return {};
        request.maxResponse=wallpaper::MaxCoverBytes;
        auto response=platform::windows::account::WinHttpTransport{}.Send(request,cancel);
        if (response.status==200 && wallpaper::ValidPublicationCover(response.body))
            return std::move(response.body);
    } catch (const account::Failure &) {
        cancel.Check();
    }
    return {};
}
}
StoreDownloadFile::~StoreDownloadFile() {
    if (path.empty())return;
    std::error_code ec;
    fs::remove(path,ec);
    fs::remove(path.parent_path(),ec);
}
// Kodo Etag v1, used by the form upload API. Single block and multi-block
// files use different binary prefixes and digest the uncompressed bytes.
std::string StoreDownload::FileEtag(const fs::path &path,const account::Cancellation &cancel) {
    constexpr std::size_t chunk=4*1024*1024;
    const auto total=fs::file_size(path);
    Require(total && total<=(1ULL<<30));
    std::ifstream input(path,std::ios::binary);
    Bytes block,hashes;
    for (auto left=total;left;) {
        cancel.Check();
        block.resize(static_cast<size_t>(std::min<std::uint64_t>(left,chunk)));
        Require(bool(input.read(reinterpret_cast<char*>(block.data()),static_cast<std::streamsize>(block.size()))));
        auto digest=Sha1(block);
        hashes.insert(hashes.end(),digest.begin(),digest.end());
        left-=block.size();
    }
    Require(input.peek()==std::char_traits<char>::eof());
    if(total>chunk)hashes=Sha1(hashes);
    hashes.insert(hashes.begin(),static_cast<unsigned char>(total>chunk?0x96:0x16));
    return account::Base64(hashes);
}
void StoreDownload::Catalog(bool wallpaper,const account::Json &products) {
    auto &store=wallpaper?papers_:templates_;
    store.clear();
    for (const auto &p:products) {
        if (!p.is_object() || !p.contains("status") || p.at("status")!="APPROVED" ||
            !p.contains("id") || !p.at("id").is_string() || !p.contains("source") ||
            (wallpaper?(!p.contains("kind")||p.at("kind")!="wallpaper"):p.contains("kind"))) continue;
        store.emplace(p.at("id").get<std::string>(),p);
    }
}
bool StoreDownload::Request(const std::string &id,bool wallpaper,const DesktopTemplates &templates,
                            std::function<void()> wake) {
    const auto &store=wallpaper?papers_:templates_;
    const auto found=store.find(id);
    if(found==store.end())return false;
    if(worker_.joinable()||cancel_.Cancelled())throw std::runtime_error("已有作品正在下载，请稍后重试");
    result_={wallpaper,{},{}};
    worker_=std::thread([this,product=found->second,id,wallpaper,&templates,wake=std::move(wake)] {
        try {
            account::HttpRequest request;
            request.target=account::Target::StoreDownload;
            request.url=product.at("assetUrl").get<std::string>();
            Require(account::ValidTarget(request.target,"GET",request.url,false));
            Require(product.at("assetBytes").is_number_unsigned());
            request.maxResponse=product.at("assetBytes").get<std::size_t>();
            Require(request.maxResponse>0 && request.maxResponse<=(1ULL<<30));
            auto file=std::make_shared<StoreDownloadFile>();
            if (wallpaper) file->title=product.at("name").get<std::string>();
            file->path=TemporaryPath(product,wallpaper);
            std::ofstream output(file->path,std::ios::binary);
            Require(bool(output));
            request.receive=[&output](const char *p,std::size_t n) {
                Require(bool(output.write(p,static_cast<std::streamsize>(n))));
            };
            platform::windows::account::WinHttpTransport{}.Send(request,cancel_);
            output.close();
            Require(bool(output) && FileEtag(file->path,cancel_)==product.at("assetHash"));
            file->coverWebp=DownloadCover(product,request.url,cancel_);
            cancel_.Check();
            if(wallpaper) {
                result_.file=std::move(file);
                result_.notice="下载完成，正在导入壁纸库";
            } else {
                templates.InstallPublication(id,file->path,file->coverWebp);
                result_.notice=product.contains("coverUrl") && file->coverWebp.empty()
                    ? "模板已保存，封面下载失败，可在商城详情中补全封面"
                    : "已添加到「我的桌面」中的本地桌面模板";
            }
        } catch(...) {
            result_.notice="作品下载或校验失败，请检查资源域名和网络后重试";
        }
        ready_.store(true);
        wake();
    });
    return true;
}
std::optional<StoreDownload::Result> StoreDownload::Drain() {
    if(!ready_.exchange(false))return {};
    worker_.join();
    return std::move(result_);
}
void StoreDownload::Stop() {
    cancel_.Cancel();
    if(worker_.joinable())worker_.join();
    ready_=false;
}
}
