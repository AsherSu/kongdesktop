#include "apps/shell/plugins/widget_host.h"
#include "platform/windows/local_settings_file_store.h"
#include "vendor/nlohmann/json.hpp"
#include <windows.h>
#include <objbase.h>
#include <psapi.h>
#include <dwmapi.h>
#include <pdh.h>
#include "platform/windows/performance/performance_sampler.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <vector>

namespace {
using namespace kongdesktop::shell::plugins;
using namespace kongdesktop::platform::windows;
using Json=nlohmann::json;
using Clock=std::chrono::steady_clock;
struct Measurements {
    PerformanceSampler sampler;
    PDH_HQUERY query=nullptr;
    PDH_HCOUNTER counter=nullptr;
    DWM_TIMING_INFO initial{};
    Measurements(){
        sampler.Read();
        initial.cbSize=sizeof(initial);
        if(FAILED(DwmGetCompositionTimingInfo(nullptr,&initial)))initial.cbSize=0;
        if(PdhOpenQueryW(nullptr,0,&query)==ERROR_SUCCESS&&
           PdhAddEnglishCounterW(query,L"\\Processor Information(_Total)\\Idle Break Events/sec",0,&counter)==ERROR_SUCCESS)
            PdhCollectQueryData(query);
    }
    ~Measurements(){if(query)PdhCloseQuery(query);}
    Json Finish(){
        Json data={{"systemGpuPercent",nullptr},{"systemIdleBreaksPerSecond",nullptr},{"compositorRefreshHz",nullptr},{"compositorFramesPerSecond",nullptr}};
        const auto gpu=kongdesktop::performance::GpuUsage(sampler.Read().engines);
        if(gpu)data["systemGpuPercent"]=*gpu;
        PDH_FMT_COUNTERVALUE value{};
        if(counter&&PdhCollectQueryData(query)==ERROR_SUCCESS&&PdhGetFormattedCounterValue(counter,PDH_FMT_DOUBLE,nullptr,&value)==ERROR_SUCCESS&&value.CStatus<=1)
            data["systemIdleBreaksPerSecond"]=value.doubleValue;
        DWM_TIMING_INFO end{};end.cbSize=sizeof(end);LARGE_INTEGER freq{};
        if(initial.cbSize&&SUCCEEDED(DwmGetCompositionTimingInfo(nullptr,&end))&&QueryPerformanceFrequency(&freq)){
            if(end.qpcRefreshPeriod)data["compositorRefreshHz"]=static_cast<double>(freq.QuadPart)/end.qpcRefreshPeriod;
            if(end.qpcVBlank>initial.qpcVBlank&&end.cFrame>=initial.cFrame)
                data["compositorFramesPerSecond"]=static_cast<double>(end.cFrame-initial.cFrame)*freq.QuadPart/(end.qpcVBlank-initial.qpcVBlank);
        }
        return data;
    }
};
struct Item {
    HWND window=nullptr;
    WidgetHost host;
    WidgetCanvas canvas;
    WidgetBitmap bitmap;
    float width,height;
    explicit Item(const Package& p,bool live=false):width(static_cast<float>(p.width)),height(static_cast<float>(p.height)){
        window=CreateWindowW(L"STATIC",L"Kong widget benchmark",WS_POPUP,0,0,p.width,p.height,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
        if(!window||!host.Start(window,p))throw std::runtime_error("benchmark host creation failed");
        if(!live)host.ReplaySample({20.,50.,10.},0);
        Paint();Wait(1);Paint();
    }
    ~Item(){host.Stop();if(window)DestroyWindow(window);}
    void Wait(uint64_t samples){
        const auto until=GetTickCount64()+5000;
        while(host.Stats().samples<samples){
            if(host.Failed()||GetTickCount64()>=until)throw std::runtime_error("benchmark frame failed");
            Sleep(1);
        }
        host.TakeUpdate();
    }
    void Paint(){
        if(!canvas.Begin(width,height,96))throw std::runtime_error("benchmark surface failed");
        host.Draw(canvas,width,height);
        if(!canvas.Finish(bitmap))throw std::runtime_error("benchmark paint failed");
    }
};
uint64_t Cpu(HANDLE process){
    FILETIME a{},b{},kernel{},user{};
    if(!GetProcessTimes(process,&a,&b,&kernel,&user))return 0;
    const auto ticks=[](FILETIME t){return (static_cast<uint64_t>(t.dwHighDateTime)<<32)|t.dwLowDateTime;};
    return ticks(kernel)+ticks(user);
}
uint64_t Memory(){
    PROCESS_MEMORY_COUNTERS p{};
    return GetProcessMemoryInfo(GetCurrentProcess(),&p,sizeof(p))?p.WorkingSetSize:0;
}
// Use the live host timer with an offscreen surface. Unlike ReplayTime, this
// measures completed draws per wall-clock second, not displayed monitor frames.
Json RunLive(const Package& package,unsigned frames){
    Item item(package,true);
    Measurements measurements;
    const auto before=item.host.Stats();
    const auto began=Clock::now();
    unsigned painted=0;
    while(painted<frames){
        MSG msg{};
        while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        if(item.host.Failed())throw std::runtime_error("live widget failed");
        if(!item.host.TakeUpdate()){
            if(MsgWaitForMultipleObjectsEx(0,nullptr,3000,QS_ALLINPUT,MWMO_INPUTAVAILABLE)!=WAIT_OBJECT_0)
                throw std::runtime_error("no live animation update");
            continue;
        }
        item.Paint();
        ++painted;
    }
    const auto elapsed=std::chrono::duration<double>(Clock::now()-began).count();
    const auto after=item.host.Stats();
    return Json{{"mode","live"},{"frames",painted},{"elapsedMs",elapsed*1000},
        {"drawsPerSecond",painted/elapsed},{"samplesPerSecond",(after.samples-before.samples)/elapsed},
        {"requestsPerSecond",(after.requests-before.requests)/elapsed},{"system",measurements.Finish()}};
}
Json Run(const Package& package,unsigned count,unsigned frames,const std::string& mode){
    const auto start=Clock::now();
    std::vector<std::unique_ptr<Item>> items;
    for(unsigned i=0;i<count;++i)items.push_back(std::make_unique<Item>(package));
    const auto firstFrame=std::chrono::duration<double,std::milli>(Clock::now()-start).count();
    if(mode=="animation")for(auto& item:items){
        const auto next=item->host.Stats().samples+1;
        item->host.ReplaySample({90.,80.,70.},1);item->Wait(next);item->Paint();
    }
    std::vector<WidgetRuntimeStats> before;
    uint64_t childCpu=0;
    for(auto& item:items){
        before.push_back(item->host.Stats());childCpu+=before.back().cpu100ns;
        if(mode=="hidden")item->host.Visible(false);
    }
    Measurements measurements;
    const auto hostCpu=Cpu(GetCurrentProcess());const auto began=Clock::now();
    std::vector<double> frameMs,paintMs;
    uint64_t peakBytes=0;
    if(mode=="static"||mode=="hidden")Sleep(250);
    else for(unsigned frame=1;frame<=frames;++frame){
        const auto tick=Clock::now();
        std::vector<uint64_t> targets;
        for(auto& item:items){
            targets.push_back(item->host.Stats().samples+1);
            if(mode=="data"){
                const double value=50.+30.*std::sin(frame*.19);
                item->host.ReplaySample({value,50.,10.},frame*16u+1);
            }else item->host.ReplayTime(frame*16u+1,true);
        }
        for(size_t i=0;i<items.size();++i)items[i]->Wait(targets[i]);
        const auto paint=Clock::now();
        for(auto& item:items)item->Paint();
        const auto end=Clock::now();
        paintMs.push_back(std::chrono::duration<double,std::milli>(end-paint).count());
        frameMs.push_back(std::chrono::duration<double,std::milli>(end-tick).count());
        uint64_t bytes=Memory();
        for(const auto& item:items)bytes+=item->host.Stats().workingSetBytes;
        peakBytes=std::max(peakBytes,bytes);
    }
    uint64_t cpu=Cpu(GetCurrentProcess())-hostCpu,requests=0,ipcBytes=0,layouts=0,repaints=0,samples=0,commits=0;
    uint64_t bytes=Memory();
    for(size_t i=0;i<items.size();++i){
        const auto after=items[i]->host.Stats();const auto& old=before[i];
        cpu+=after.cpu100ns;bytes+=after.workingSetBytes;
        requests+=after.requests-old.requests;ipcBytes+=after.ipcBytes-old.ipcBytes;
        layouts+=after.layouts-old.layouts;repaints+=after.repaints-old.repaints;
        samples+=after.samples-old.samples;commits+=after.commits-old.commits;
    }
    cpu-=childCpu;peakBytes=std::max(peakBytes,bytes);
    const auto percentile=[](std::vector<double> v,double p){
        if(v.empty())return 0.;
        std::sort(v.begin(),v.end());return v[static_cast<size_t>(std::ceil(p*v.size()))-1];
    };
    const double elapsed=std::chrono::duration<double,std::milli>(Clock::now()-began).count();
    return Json{{"system",measurements.Finish()},{"instances",count},{"mode",mode},{"frames",frames},{"backend","Direct2D software"},{"dpi",96},
        {"firstFrameBatchMs",firstFrame},{"elapsedMs",elapsed},{"cpuMs",static_cast<double>(cpu)/10000.},
        {"summedWorkingSetBytes",peakBytes},{"requests",requests},{"ipcBytes",ipcBytes},{"layouts",layouts},
        {"commits",commits},{"repaints",repaints},{"samples",samples},
        {"frameP50Ms",percentile(frameMs,.5)},{"frameP95Ms",percentile(frameMs,.95)},
        {"paintP50Ms",percentile(paintMs,.5)},{"paintP95Ms",percentile(paintMs,.95)}};
}
}
int wmain(int argc,wchar_t** argv){
    if(argc!=5||FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 2;
    try{
        const unsigned count=static_cast<unsigned>(_wtoi(argv[2])),frames=static_cast<unsigned>(_wtoi(argv[3]));
        const std::wstring modeArg(argv[4]);
        const std::string mode=modeArg==L"live"?"live":modeArg==L"static"?"static":modeArg==L"data"?"data":modeArg==L"animation"?"animation":modeArg==L"hidden"?"hidden":"";
        if(count<1||count>20||frames<1||frames>600||(mode=="live"&&count!=1)||(mode!="live"&&mode!="static"&&mode!="data"&&mode!="animation"&&mode!="hidden"))throw std::runtime_error("invalid benchmark options");
        std::string bytes;
        if(!LocalSettingsFileStore{}.ReadBounded(std::filesystem::path(argv[1]).u8string(),MaxPackageBytes,bytes))throw std::runtime_error("package read failed");
        auto package=WidgetCatalog::Parse(bytes);
        if(!package||!package->standalone)throw std::runtime_error("benchmark requires a V2 package");
        std::cout<<(mode=="live"?RunLive(*package,frames):Run(*package,count,frames,mode)).dump()<<'\n';
        CoUninitialize();return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<'\n';CoUninitialize();return 1;}
}
