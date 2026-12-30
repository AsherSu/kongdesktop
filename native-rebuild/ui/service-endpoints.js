// Shared by the UI, native build and runtime packaging.
export const BACKEND_ORIGIN = 'https://api.kongdesktop.cn';

export function isBackendAsset(url) {
  return (
    url.origin === BACKEND_ORIGIN &&
    !url.username &&
    !url.password &&
    url.pathname !== '/' &&
    !url.search &&
    !url.hash
  );
}
