#include "platform/windows/webview_page_window.h"
#include "vendor/nlohmann/json.hpp"
#include <windows.h>
#include <dwmapi.h>
#include <iostream>

namespace {
kongdesktop::platform::windows::WebViewPageWindow* active = nullptr;
void CALLBACK Timeout(HWND, UINT, UINT_PTR, DWORD) { active->RequestClose(); }
}

int main() {
    kongdesktop::platform::windows::WebViewPageWindow window;
#ifdef KONGDESKTOP_HUB_MOCK
    window.UseBrowserZoom();
#endif
    active = &window;
    bool passed = false;
    window.ConfigureApplicationCommands([&](std::wstring_view text) {
        const auto m = nlohmann::json::parse(text, nullptr, false);
        if (!m.is_object() || m.value("scope", "") != "hub-probe") return;
        passed = m.value("ok", false);
#ifdef KONGDESKTOP_HUB_MOCK
        HRGN region=CreateRectRgn(0,0,0,0);
        RECT client{};
        GetClientRect(window.Handle(),&client);
        DWM_WINDOW_CORNER_PREFERENCE preference{};
        if(SUCCEEDED(DwmGetWindowAttribute(window.Handle(),DWMWA_WINDOW_CORNER_PREFERENCE,
                                            &preference,sizeof(preference)))){
            passed = passed && preference==DWMWCP_ROUND && GetWindowRgn(window.Handle(),region)==ERROR;
        }else{
            passed = passed && GetWindowRgn(window.Handle(),region)!=ERROR &&
                !PtInRegion(region,0,0) && !PtInRegion(region,client.right-1,client.bottom-1) &&
                PtInRegion(region,client.right/2,client.bottom/2);
        }
        DeleteObject(region);
#endif
        if (!passed) std::cerr << m.value("error", "hub probe failed") << '\n';
        window.RequestClose();
    });
    const auto timer = SetTimer(nullptr, 0, 20000, Timeout);
    const auto result = window.Run(GetModuleHandleW(nullptr), [](auto){return std::wstring{};}, true,
#ifdef KONGDESKTOP_HUB_MOCK
    LR"JS(
      (async()=>{
        const get=s=>{const node=document.querySelector(s);if(!node)throw Error('missing '+s);return node;};
        const click=async key=>{
          get('[data-act="'+key+'"]').click();
          await new Promise(resolve=>setTimeout(resolve,110));
        };
        if(document.querySelector('[data-act="page:3"]'))throw Error('unexpected creator');
        get('[data-act="local:0"][aria-pressed="true"]');get('[data-list="saved"]');
        await click('local:2');get('[data-act="stock:0"][aria-pressed="true"]');get('[data-act="pick:time"]');
        if(document.querySelector('[data-act="pick:dock"]'))throw Error('system component in functional list');
        await click('stock:3');
        if(document.querySelector('[data-act="pick:time"]'))throw Error('functional component in system list');
        await click('pick:dock');await click('section:2');get('[data-dock-toggle]');await click('return');
        await click('pick:island');await click('section:3');get('.clip-pad');await click('return');
        await click('local:0');await click('load:home');get('[data-act="use:home"]');await click('close');
        await click('redeem');get('#login-email');get('#login-code');get('#login-alipay');
        if(document.querySelector('#login-switch:not([hidden]),#login-mobile'))throw Error('phone login exposed');
        await click('close');
        await click('hub:creator');
        if(get('#permalink').value!=='suhuilong922@gmail.com')throw Error('creator contact missing');
        await click('close');
        await click('page:1');get('.guest-page');await click('hub:login');get('#send-code');
        if(document.querySelector('[data-act^="hub:signin:"]'))throw Error('fixture login exposed');
        await click('close');await click('page:4');get('.guest-page');
        window.chrome.webview.postMessage({scope:'hub-probe',ok:true});
      })().catch(e=>window.chrome.webview.postMessage({scope:'hub-probe',ok:false,error:String(e)}));
    )JS"
#else
    LR"JS(
      (async()=>{
        const wait=()=>new Promise(resolve=>setTimeout(resolve,120));
        const find=selector=>{
          const node=document.querySelector(selector);
          if(!node)throw Error('missing '+selector);
          return node;
        };
        const click=async selector=>{find(selector).click();await wait();};
        await wait();
        find('#desktop-hub [data-template-action="save"]');
        await click('[data-hub="kind:WIDGET"]');
        find('[data-hub="filter:functional"][aria-pressed=true]');
        if(document.querySelector('[data-open="clock"]'))throw Error('system component in functional list');
        if(document.querySelector('[data-hub="nav:studio"]'))throw Error('creator access without a session');
        await click('[data-hub="filter:system"]');
        await click('[data-hub="page:2"]');
        if(document.querySelector('[data-hub^="uninstall:"]'))throw Error('removable system component');
        await click('[data-hub="page:1"]');
        await click('[data-open="clock"]');
        await click('[data-action="back"]');
        find('[data-hub="filter:system"][aria-pressed=true]');
        await click('[data-hub="kind:SKIN"]');
        find('[data-open="dock"]');
        await click('[data-hub="nav:explore"]');
        find('#login-email');find('#login-alipay');
        await click('[data-hub="nav:settings"]');
        await click('[data-hub-setting="permissions"]');
        find('[data-hub="back"]');
        window.chrome.webview.postMessage({scope:'hub-probe',ok:true});
      })().catch(e=>window.chrome.webview.postMessage({scope:'hub-probe',ok:false,error:String(e)}));
    )JS"
#endif
    );
    KillTimer(nullptr,timer);
    if (!passed || result != 0) return 1;
    std::cout << "PASS desktop hub WebView2 navigation and access boundaries\n";
    return 0;
}
