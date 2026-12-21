// Restore the carousel and its initial route together when Home returns.
export const showHomeTab = false;
// Keep the store routes registered while Discover is hidden.
export const showDiscoverTab = false;
export const showDesktopTemplates = false;
export const localViews = [...(showDesktopTemplates ? ['wallpaperLocal'] : []), 'wallpaperLibrary', 'desktopBeauty'];
export const mainViews = [...(showHomeTab ? ['home'] : []), 'wallpaperLocal', 'desktopDesign', 'store', 'pluginCenter', 'publish'];
export const visibleMainViews = mainViews.filter(view =>
  view !== 'desktopDesign' && view !== 'publish' && (view !== 'store' || showDiscoverTab));
export const defaultView = showHomeTab ? 'home' : localViews[0];
