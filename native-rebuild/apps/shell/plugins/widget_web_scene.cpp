#include "widget_web_scene.h"
#include "platform/windows/text_util.h"
#include "platform/windows/widget_ui/desktop_level.h"
#include <windowsx.h>
#include <dcomp.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <wrl.h>
#include <WebView2.h>
#include <algorithm>

namespace kongdesktop::shell::plugins {
using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
namespace {
struct ComString {
    LPWSTR value = nullptr;
    ~ComString() {
        CoTaskMemFree(value);
    }
};
const wchar_t* Mime(const std::string& path) {
    static const std::map<std::string, const wchar_t*> types{{"html", L"text/html; charset=utf-8"},
                                                             {"js", L"text/javascript"},
                                                             {"mjs", L"text/javascript"},
                                                             {"css", L"text/css"},
                                                             {"json", L"application/json"},
                                                             {"glb", L"model/gltf-binary"},
                                                             {"gltf", L"model/gltf+json"},
                                                             {"png", L"image/png"},
                                                             {"jpg", L"image/jpeg"},
                                                             {"jpeg", L"image/jpeg"},
                                                             {"webp", L"image/webp"},
                                                             {"svg", L"image/svg+xml"},
                                                             {"woff", L"font/woff"},
                                                             {"woff2", L"font/woff2"}};
    auto it = types.find(path.substr(path.rfind('.') + 1));
    return it == types.end() ? L"application/octet-stream" : it->second;
}
constexpr auto policy =
    L"\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
    L"Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' "
    L"'unsafe-inline'; "
    L"img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; "
    L"frame-ancestors 'none'; worker-src 'none'; sandbox allow-scripts allow-same-origin\r\n";
} // namespace

struct WidgetWebScene::Session : std::enable_shared_from_this<Session> {
    HWND window;
    const std::map<std::string, std::string>& assets;
    std::function<void(bool)> changed;
    WebLayer layer;
    RECT bounds{};
    float clipRadius = 0;
    std::wstring origin, entry;
    bool visible = true, ready = false, failed = false, down = false, inside = false, navigating = true, loaded = false;
    platform::windows::desktop_level::WebSceneBrowser browser;
    ComPtr<IDCompositionDevice> device;
    ComPtr<IDCompositionTarget> target;
    ComPtr<IDCompositionVisual> visual;
    ComPtr<ICoreWebView2Environment> environment;
    ComPtr<ICoreWebView2CompositionController> composition;
    ComPtr<ICoreWebView2Controller> controller;
    ComPtr<ICoreWebView2> view;

    Session(HWND w, const std::map<std::string, std::string>& files, std::function<void(bool)> callback)
        : window(w), assets(files), changed(std::move(callback)) {}
    ~Session() {
        if (down && GetCapture() == window)
            ReleaseCapture();
        if (composition)
            composition->put_RootVisualTarget(nullptr);
        if (controller)
            controller->Close();
        if (target) {
            target->SetRoot(nullptr);
            device->Commit();
        }
    }
    void Fail() {
        if (failed)
            return;
        failed = true;
        ready = false;
        Cancel();
        if (controller)
            controller->put_IsVisible(FALSE);
        if (target) {
            target->SetRoot(nullptr);
            device->Commit();
        }
        changed(false);
    }
    // WebView2 draws above the native canvas. Clip its composition visual
    // in parent pixels so rounded corners reveal the actual desktop.
    bool Clip() {
        if (clipRadius <= 0)
            return SUCCEEDED(visual->SetClip(static_cast<IDCompositionClip*>(nullptr)));
        ComPtr<IDCompositionRectangleClip> clip;
        const float r = std::min(clipRadius, .5f * std::min(bounds.right - bounds.left, bounds.bottom - bounds.top));
        return SUCCEEDED(device->CreateRectangleClip(&clip)) &&
               SUCCEEDED(clip->SetLeft(static_cast<float>(bounds.left))) &&
               SUCCEEDED(clip->SetTop(static_cast<float>(bounds.top))) &&
               SUCCEEDED(clip->SetRight(static_cast<float>(bounds.right))) &&
               SUCCEEDED(clip->SetBottom(static_cast<float>(bounds.bottom))) && SUCCEEDED(clip->SetTopLeftRadiusX(r)) &&
               SUCCEEDED(clip->SetTopLeftRadiusY(r)) && SUCCEEDED(clip->SetTopRightRadiusX(r)) &&
               SUCCEEDED(clip->SetTopRightRadiusY(r)) && SUCCEEDED(clip->SetBottomLeftRadiusX(r)) &&
               SUCCEEDED(clip->SetBottomLeftRadiusY(r)) && SUCCEEDED(clip->SetBottomRightRadiusX(r)) &&
               SUCCEEDED(clip->SetBottomRightRadiusY(r)) && SUCCEEDED(visual->SetClip(clip.Get()));
    }
    void Show() {
        if (failed || ready || !loaded)
            return;
        if (!Clip() || FAILED(target->SetRoot(visual.Get())) || FAILED(device->Commit())) {
            Fail();
            return;
        }
        platform::windows::desktop_level::WebSceneBrowser::EnsurePassThrough();
        ready = true;
        changed(true);
        PostMessageW(window, platform::windows::desktop_level::Message(), 0, 0);
    }
    HRESULT Resource(ICoreWebView2WebResourceRequestedEventArgs* args) {
        ComPtr<ICoreWebView2WebResourceRequest> request;
        ComString uri;
        std::string path;
        if (SUCCEEDED(args->get_Request(&request)) && SUCCEEDED(request->get_Uri(&uri.value)) && uri.value) {
            const std::wstring_view url(uri.value);
            if (url.substr(0, origin.size()) == origin)
                path = text::Utf8(url.substr(origin.size()));
        }
        auto file = assets.find(path);
        ComPtr<IStream> stream;
        if (file != assets.end())
            stream.Attach(SHCreateMemStream(reinterpret_cast<const BYTE*>(file->second.data()),
                                            static_cast<UINT>(file->second.size())));
        const std::wstring headers = std::wstring(L"Content-Type: ") + Mime(path) + policy;
        ComPtr<ICoreWebView2WebResourceResponse> response;
        auto hr = environment->CreateWebResourceResponse(stream.Get(), stream ? 200 : 403,
                                                         stream ? L"OK" : L"Forbidden", headers.c_str(), &response);
        if (SUCCEEDED(hr))
            hr = args->put_Response(response.Get());
        return hr;
    }
    HRESULT Configure(ICoreWebView2CompositionController* created) {
        composition = created;
        UINT32 pid = 0;
        if (FAILED(composition.As(&controller)) || FAILED(controller->get_CoreWebView2(&view)) ||
            FAILED(view->get_BrowserProcessId(&pid)))
            return E_FAIL;
        browser.Bind(pid);
        if (layer.transparent) {
            ComPtr<ICoreWebView2Controller2> colored;
            if (FAILED(controller.As(&colored)) ||
                FAILED(colored->put_DefaultBackgroundColor(COREWEBVIEW2_COLOR{0, 0, 0, 0})))
                return E_FAIL;
        }
        if (FAILED(controller->put_Bounds(bounds)) || FAILED(controller->put_IsVisible(visible)) ||
            FAILED(composition->put_RootVisualTarget(visual.Get())) || FAILED(device->Commit()))
            return E_FAIL;
        ComPtr<ICoreWebView2Settings> settings;
        ComPtr<ICoreWebView2_4> downloads;
        ComPtr<ICoreWebView2_8> audio;
        if (FAILED(view->get_Settings(&settings)) || FAILED(settings->put_AreHostObjectsAllowed(FALSE)) ||
            FAILED(settings->put_AreDevToolsEnabled(FALSE)) ||
            FAILED(settings->put_AreDefaultScriptDialogsEnabled(FALSE)) ||
            FAILED(settings->put_AreDefaultContextMenusEnabled(FALSE)) ||
            FAILED(settings->put_IsStatusBarEnabled(FALSE)) || FAILED(settings->put_IsZoomControlEnabled(FALSE)) ||
            FAILED(view.As(&downloads)) || FAILED(view.As(&audio)) || FAILED(audio->put_IsMuted(TRUE)))
            return E_FAIL;
        EventRegistrationToken token{};
        auto weak = weak_from_this();
        // No filesystem mappings, remote navigations, privileged host bridge or child windows.
        if (FAILED(view->AddWebResourceRequestedFilter(L"*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)) ||
            FAILED(view->add_WebResourceRequested(
                Callback<ICoreWebView2WebResourceRequestedEventHandler>(
                    [weak](ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) -> HRESULT {
                        auto self = weak.lock();
                        return self ? self->Resource(args) : E_ABORT;
                    })
                    .Get(),
                &token)) ||
            FAILED(view->add_NavigationStarting(
                Callback<ICoreWebView2NavigationStartingEventHandler>(
                    [weak](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
                        auto self = weak.lock();
                        ComString uri;
                        if (!self || !self->navigating || FAILED(args->get_Uri(&uri.value)) || !uri.value ||
                            self->entry != uri.value)
                            return args->put_Cancel(TRUE);
                        self->navigating = false;
                        return S_OK;
                    })
                    .Get(),
                &token)) ||
            FAILED(view->add_NewWindowRequested(
                Callback<ICoreWebView2NewWindowRequestedEventHandler>([](ICoreWebView2*,
                                                                         ICoreWebView2NewWindowRequestedEventArgs* a) {
                    return a->put_Handled(TRUE);
                }).Get(),
                &token)) ||
            FAILED(view->add_PermissionRequested(Callback<ICoreWebView2PermissionRequestedEventHandler>(
                                                     [](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* a) {
                                                         return a->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);
                                                     })
                                                     .Get(),
                                                 &token)) ||
            FAILED(downloads->add_DownloadStarting(
                Callback<ICoreWebView2DownloadStartingEventHandler>([](ICoreWebView2*,
                                                                       ICoreWebView2DownloadStartingEventArgs* a) {
                    return a->put_Cancel(TRUE);
                }).Get(),
                &token)) ||
            FAILED(view->add_ProcessFailed(Callback<ICoreWebView2ProcessFailedEventHandler>(
                                               [weak](ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs*) -> HRESULT {
                                                   if (auto self = weak.lock())
                                                       self->Fail();
                                                   return S_OK;
                                               })
                                               .Get(),
                                           &token)))
            return E_FAIL;
        if (FAILED(view->add_WebMessageReceived(
                Callback<ICoreWebView2WebMessageReceivedEventHandler>(
                    [weak](ICoreWebView2*, ICoreWebView2WebMessageReceivedEventArgs* args) -> HRESULT {
                        auto self = weak.lock();
                        ComString url, message;
                        if (!self || FAILED(args->get_Source(&url.value)) || !url.value || self->entry != url.value ||
                            FAILED(args->TryGetWebMessageAsString(&message.value)) || !message.value)
                            return S_OK;
                        const std::wstring_view value(message.value);
                        if (value == L"kong.webScene.ready") {
                            self->firstFrame = true;
                            self->Show();
                        }
                        if (value == L"kong.webScene.failed")
                            self->Fail();
                        return S_OK;
                    })
                    .Get(),
                &token)) ||
            FAILED(view->add_NavigationCompleted(
                Callback<ICoreWebView2NavigationCompletedEventHandler>(
                    [weak](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
                        auto self = weak.lock();
                        BOOL ok = FALSE;
                        if (!self)
                            return S_OK;
                        if (FAILED(args->get_IsSuccess(&ok)) || !ok) {
                            self->Fail();
                            return S_OK;
                        }
                        self->loaded = true;
                        self->view->PostWebMessageAsJson(self->layer.settings.c_str());
                        if (self->firstFrame)
                            self->Show();
                        return S_OK;
                    })
                    .Get(),
                &token)))
            return E_FAIL;
        return view->Navigate(entry.c_str());
    }
    bool firstFrame = false;
    void Start() {
        ComString local;
        GUID guid{};
        wchar_t id[40]{};
        if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, 0, nullptr, &local.value)) ||
            FAILED(CoCreateGuid(&guid)) || !StringFromGUID2(guid, id, 40) ||
            FAILED(DCompositionCreateDevice(nullptr, IID_PPV_ARGS(&device))) ||
            FAILED(device->CreateTargetForHwnd(window, TRUE, &target)) || FAILED(device->CreateVisual(&visual))) {
            Fail();
            return;
        }
        // A fresh origin per session also isolates storage between packages and versions.
        origin = L"https://" + std::wstring(id + 1, 36) + L".invalid/";
        CharLowerBuffW(origin.data(), static_cast<DWORD>(origin.size()));
        entry = origin + text::Wide(layer.source);
        const auto folder = std::wstring(local.value) + L"\\Kongdesktop\\WidgetWebView2";
        if (FAILED(CreateCoreWebView2EnvironmentWithOptions(
                nullptr, folder.c_str(), nullptr,
                Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
                    [weak = weak_from_this()](HRESULT hr, ICoreWebView2Environment* env) -> HRESULT {
                        auto self = weak.lock();
                        if (!self)
                            return S_OK;
                        ComPtr<ICoreWebView2Environment3> factory;
                        if (FAILED(hr) || !env || FAILED(env->QueryInterface(IID_PPV_ARGS(&factory)))) {
                            self->Fail();
                            return S_OK;
                        }
                        self->environment = env;
                        if (FAILED(factory->CreateCoreWebView2CompositionController(
                                self->window,
                                Callback<ICoreWebView2CreateCoreWebView2CompositionControllerCompletedHandler>(
                                    [weak](HRESULT result, ICoreWebView2CompositionController* created) -> HRESULT {
                                        if (auto current = weak.lock()) {
                                            if (FAILED(result) || !created || FAILED(current->Configure(created)))
                                                current->Fail();
                                        }
                                        return S_OK;
                                    })
                                    .Get())))
                            self->Fail();
                        return S_OK;
                    })
                    .Get())))
            Fail();
    }
    void Cancel() {
        if (down) {
            down = false;
            composition->SendMouseInput(COREWEBVIEW2_MOUSE_EVENT_KIND_LEFT_BUTTON_UP,
                                        COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS_NONE, 0, {});
            if (GetCapture() == window)
                ReleaseCapture();
        }
        if (inside) {
            inside = false;
            composition->SendMouseInput(COREWEBVIEW2_MOUSE_EVENT_KIND_LEAVE, COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS_NONE,
                                        0, {});
        }
    }
};

bool WidgetWebScene::Update(HWND window, const std::map<std::string, std::string>& assets, const WebLayer& layer,
                            RECT bounds, bool visible, std::function<void(bool)> changed) {
    const float radius = layer.radius * GetDpiForWindow(window) / 96.f;
    if (!session_ || session_->layer.source != layer.source || session_->layer.transparent != layer.transparent) {
        Reset();
        session_ = std::make_shared<Session>(window, assets, std::move(changed));
        session_->bounds = bounds;
        session_->clipRadius = radius;
        session_->visible = visible;
        session_->layer = layer;
        session_->Start();
    } else {
        auto& s = *session_;
        const bool update = s.layer.settings != layer.settings;
        if (!layer.pointer)
            s.Cancel();
        s.layer = layer;
        if (!EqualRect(&bounds, &s.bounds) || s.clipRadius != radius) {
            s.bounds = bounds;
            s.clipRadius = radius;
            if (s.controller && FAILED(s.controller->put_Bounds(bounds)))
                s.Fail();
            if (s.ready && (!s.Clip() || FAILED(s.device->Commit())))
                s.Fail();
        }
        Visible(visible);
        if (update && s.loaded && !s.failed)
            s.view->PostWebMessageAsJson(layer.settings.c_str());
    }
    return session_->ready;
}
void WidgetWebScene::Visible(bool visible) {
    if (!session_ || session_->visible == visible)
        return;
    auto& s = *session_;
    if (!visible)
        s.Cancel();
    s.visible = visible;
    if (s.controller && !s.failed)
        s.controller->put_IsVisible(visible);
    if (visible && s.ready)
        platform::windows::desktop_level::WebSceneBrowser::EnsurePassThrough();
}
bool WidgetWebScene::Input(UINT message, WPARAM keys, LPARAM position, void (*beginMove)(HWND, POINT)) {
    auto current = session_;
    if (current && current->controller && (message == WM_MOVE || message == WM_DPICHANGED)) {
        current->controller->NotifyParentWindowPositionChanged();
        return false;
    }
    if (!current || !current->ready || !current->visible)
        return false;
    auto& s = *current;
    // Decide who owns a gesture only on press. Crossing the title or
    // changing Shift while rotating must not transfer capture to Windows.
    const auto movable = [&](POINT pt, bool shift) {
        return beginMove && !s.down && PtInRect(&s.bounds, pt) &&
               (shift || pt.y - s.bounds.top < MulDiv(s.layer.dragHeight, GetDpiForWindow(s.window), 96));
    };
    if (message == WM_SETCURSOR && LOWORD(position) == HTCLIENT) {
        POINT cursor{};
        if (GetCursorPos(&cursor) && ScreenToClient(s.window, &cursor) && movable(cursor, GetKeyState(VK_SHIFT) < 0)) {
            SetCursor(LoadCursorW(nullptr, IDC_SIZEALL));
            return true;
        }
        return false;
    }
    if (message == WM_CAPTURECHANGED || message == WM_CANCELMODE || message == WM_MOUSELEAVE) {
        if (message != WM_MOUSELEAVE || !s.down)
            s.Cancel();
        return false;
    }
    const bool wheel = message == WM_MOUSEWHEEL;
    if (!wheel && message != WM_MOUSEMOVE && message != WM_LBUTTONDOWN && message != WM_LBUTTONDBLCLK &&
        message != WM_LBUTTONUP)
        return false;
    if (wheel ? (!s.layer.wheel || (keys & MK_CONTROL)) : !s.layer.pointer)
        return false;
    POINT point{GET_X_LPARAM(position), GET_Y_LPARAM(position)};
    if (wheel && !ScreenToClient(s.window, &point))
        return false;
    if (!s.down && !PtInRect(&s.bounds, point)) {
        s.Cancel();
        return false;
    }
    const bool press = message == WM_LBUTTONDOWN || message == WM_LBUTTONDBLCLK;
    if (!wheel && movable(point, (keys & MK_SHIFT) != 0)) {
        s.Cancel();
        if (press && ClientToScreen(s.window, &point))
            beginMove(s.window, point);
        return true;
    }
    if (message == WM_LBUTTONUP && !s.down)
        return false;
    point.x -= s.bounds.left;
    point.y -= s.bounds.top;
    if (press) {
        s.down = true;
        SetCapture(s.window);
    }
    if (message == WM_MOUSEMOVE && !s.inside) {
        TRACKMOUSEEVENT track{sizeof(track), TME_LEAVE, s.window, 0};
        TrackMouseEvent(&track);
        s.inside = true;
    }
    const auto kind = static_cast<COREWEBVIEW2_MOUSE_EVENT_KIND>(message);
    const auto modifiers =
        static_cast<COREWEBVIEW2_MOUSE_EVENT_VIRTUAL_KEYS>(keys & (MK_LBUTTON | MK_CONTROL | MK_SHIFT));
    s.composition->SendMouseInput(kind, modifiers, wheel ? static_cast<UINT32>(GET_WHEEL_DELTA_WPARAM(keys)) : 0,
                                  point);
    if (message == WM_LBUTTONUP) {
        s.down = false;
        if (GetCapture() == s.window)
            ReleaseCapture();
        PostMessageW(s.window, platform::windows::desktop_level::Message(), 0, 0);
    }
    return true;
}
} // namespace kongdesktop::shell::plugins
