// Restore the carousel and its initial route together when Home returns.
export const showHomeTab = false;
export const showDesktopTemplates = false;
export const localViews = [
  ...(showDesktopTemplates ? ['wallpaperLocal'] : []),
  'wallpaperLibrary',
  'desktopBeauty',
];
export const mainViews = [
  ...(showHomeTab ? ['home'] : []),
  'wallpaperLocal',
  'desktopDesign',
  'pluginCenter',
];
export const visibleMainViews = mainViews.filter((view) => view !== 'desktopDesign');
export const defaultView = showHomeTab ? 'home' : localViews[0];
