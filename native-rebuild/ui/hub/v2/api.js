function createHubApi(expired) {
  const config = document.querySelector('meta[name=hub-api]');
  const module = import('../shared/api.js');
  const host = window.chrome?.webview;
  const tell = (action, token = '') =>
    host?.postMessage({ scope: 'hub-session', version: 1, action, token });
  let account,
    accountEpoch = 0;
  const client = module.then(({ createApi }) =>
    createApi({
      origin: config.content,
      expired: () => {
        account = null;
        expired();
      },
      remember: (token) => tell(token ? 'save' : 'clear', token || ''),
    }),
  );
  const get = async (path, params) => (await client).get(path, params);
  const widgetCategories = async () =>
    new Map((await get('/widget-categories')).map(({ code, name }) => [code, name]));
  const post = async (path, data) => (await client).post(path, data);
  const put = async (path, data) => (await client).put(path, data);
  const del = async (path, params) => (await client).del(path, params);
  const upload = async (file, purpose, onProgress, signal) =>
    (await client).upload(file, purpose, onProgress, signal);
  let screenshotRequestId = 0;
  function screenshotRequest(action, fields = {}) {
    if (!host) throw Error('当前页面不支持桌面截图');
    const requestId = 'screenshot-' + ++screenshotRequestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        host.removeEventListener('message', reply);
        reject(Error('桌面截图超时，请重试'));
      }, 15000);
      function reply({ data }) {
        if (
          data?.version !== 1 ||
          data.type !== 'hub-screenshot-result' ||
          data.requestId !== requestId
        )
          return;
        clearTimeout(timer);
        host.removeEventListener('message', reply);
        if (!data.ok) return reject(Error(data.error || '桌面截图失败'));
        resolve(data);
      }
      host.addEventListener('message', reply);
      try {
        host.postMessage({ version: 1, scope: 'hub-screenshot', action, requestId, ...fields });
      } catch (error) {
        clearTimeout(timer);
        host.removeEventListener('message', reply);
        reject(error);
      }
    });
  }
  const screenshotMonitors = async () => (await screenshotRequest('list')).monitors;
  const screenshotMonitor = async (monitor) => {
    const { data } = await screenshotRequest('capture', { monitor });
    if (typeof data !== 'string' || !data) throw Error('桌面截图结果无效');
    const binary = atob(data),
      bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  };
  let localRequestId = 0;
  function localRequest(action, fields = {}) {
    if (!host) throw Error('当前页面无法读取本地资源');
    const requestId = 'local-' + ++localRequestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        host.removeEventListener('message', reply);
        reject(Error('读取本地资源超时，请重试'));
      }, 15000);
      function reply({ data }) {
        if (
          !data ||
          data.requestId !== requestId ||
          !['hub-local-assets-state', 'hub-local-asset'].includes(data.type)
        )
          return;
        clearTimeout(timer);
        host.removeEventListener('message', reply);
        if (!data.ok) return reject(Error(data.error || '读取本地资源失败'));
        resolve(data);
      }
      host.addEventListener('message', reply);
      try {
        host.postMessage({ version: 1, scope: 'hub-local-assets', action, requestId, ...fields });
      } catch (error) {
        clearTimeout(timer);
        host.removeEventListener('message', reply);
        reject(error);
      }
    });
  }
  const localAssets = async (kind) => (await localRequest('list', { kind })).items || [];
  const localAsset = async (kind, id) => {
    const data = await localRequest('read', { kind, id });
    const binary = atob(data.data),
      bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return {
      name: data.name,
      version: data.versionName,
      blob: new Blob([bytes], { type: 'application/octet-stream' }),
    };
  };
  async function login(data, signal) {
    ++accountEpoch;
    const me = await (await client).login(data, signal);
    account = me.userId;
    return me;
  }
  async function logout() {
    ++accountEpoch;
    account = null;
    await (await client).logout();
  }
  async function restore() {
    if (!host) return null;
    const epoch = accountEpoch;
    const token = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(null, Error('读取登录状态超时')), 8000);
      function finish(value, error) {
        clearTimeout(timer);
        host.removeEventListener('message', reply);
        if (error) reject(error);
        else resolve(value);
      }
      function reply({ data }) {
        if (data?.version === 1 && data.type === 'hub-session-state') finish(data.token);
      }
      host.addEventListener('message', reply);
      try {
        tell('load');
      } catch (error) {
        finish(null, error);
      }
    });
    if (!token || epoch !== accountEpoch) return null;
    try {
      const me = await (await client).resume(token);
      if (epoch !== accountEpoch || !me) return null;
      account = me.userId;
      return me;
    } catch (error) {
      if (epoch !== accountEpoch || [400, 401, 403, 1600001001].includes(error?.code)) return null;
      throw error;
    }
  }
  const alipayChallenge = async () => (await client).alipayChallenge();
  const alipayStatus = async (data) => (await client).alipayStatus(data);
  const release = () =>
    get('/releases/latest', {
      channel: 'STABLE',
      arch: 'X64',
      buildNo: Number(config.dataset.build),
    });
  // A cached, verified artifact is available for export. Native installation
  // remains a separate, user-initiated operation in the local library.
  function cacheForAccount() {
    if (!account) throw Error('请先登录');
    return caches.open('hub-artifacts-v1-' + account);
  }
  const cacheKey = (id) => new URL('/hub-artifacts/' + id, location.origin).href;
  async function localVersions() {
    const cache = await cacheForAccount();
    const keys = await cache.keys();
    const versions = new Map();
    for (const key of keys) {
      const response = await cache.match(key);
      const version = response?.headers.get('X-Version');
      if (version) versions.set(key.url.split('/').pop(), version);
    }
    return versions;
  }
  async function checkVersions(ids) {
    const result = [];
    for (let i = 0; i < ids.length; i += 100)
      result.push(...(await post('/version-checks', { versionIds: ids.slice(i, i + 100) })));
    return result;
  }
  async function savedTemplates() {
    const cache = await cacheForAccount(),
      items = [];
    for (const key of await cache.keys()) {
      const response = await cache.match(key);
      const name = response?.headers.get('X-Layout-Title');
      if (name)
        items.push({
          name: decodeURIComponent(name),
          workId: key.url.split('/').pop(),
          versionId: response.headers.get('X-Version'),
        });
    }
    return items;
  }
  async function removeTemplate(id) {
    const cache = await cacheForAccount(),
      key = cacheKey(id);
    if ((await cache.match(key))?.headers.has('X-Layout-Title')) await cache.delete(key);
  }
  async function download(work, saveAs = true, onProgress = () => {}) {
    const user = account;
    const cache = await cacheForAccount();
    const key = cacheKey(work.workId);
    const { digest, fetchArtifact, exportArtifact } = await module;
    const old = await cache.match(key);
    let file;
    if (old?.headers.get('X-Version') === work.versionId) {
      const blob = await old.blob();
      if ((await digest(blob)) === work.sha256) file = blob;
      else await cache.delete(key);
    }
    if (!file) {
      file = await fetchArtifact(await client, work, onProgress);
      if (user !== account) throw Error('登录状态已改变');
      const headers = { 'X-Version': work.versionId, 'Content-Type': file.type };
      if (work.kind === 'TEMPLATE') {
        const { templateDependencies } = await import('../shared/template-layout.js');
        await templateDependencies(file);
        headers['X-Layout-Title'] = encodeURIComponent(work.title);
      }
      await cache.put(key, new Response(file, { headers }));
    }
    if (user !== account) throw Error('登录状态已改变');
    if (saveAs) exportArtifact(work, file);
    return file;
  }
  const installLocalAsset = async (kind, id, blob) => {
    if (!host) throw Error('当前页面无法安装本地组件');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk)
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    const data = btoa(binary);
    const response = await localRequest('install', { kind, id, data });
    return response.id;
  };
  const installLocalWallpaper = async (blob, type, name) => {
    if (!host) throw Error('当前页面无法安装本地壁纸');
    if (typeof host.postMessageWithAdditionalObjects !== 'function' || typeof File !== 'function')
      throw Error('当前页面无法安装本地壁纸');
    const ext =
      { png: '.png', jpeg: '.jpg', webp: '.webp', mp4: '.mp4', webm: '.webm' }[
        (type || '').split('/')[1]
      ] || '';
    const file = new File([blob], (name || 'wallpaper') + ext, { type });
    host.postMessageWithAdditionalObjects('v1|wallpaper|dropFiles', [file]);
  };
  return {
    get,
    widgetCategories,
    post,
    put,
    del,
    alipayChallenge,
    alipayStatus,
    login,
    logout,
    restore,
    release,
    upload,
    download,
    installLocalAsset,
    installLocalWallpaper,
    localAssets,
    localAsset,
    localVersions,
    checkVersions,
    savedTemplates,
    removeTemplate,
    screenshotMonitors,
    screenshotMonitor,
  };
}
