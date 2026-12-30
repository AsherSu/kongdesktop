import { BACKEND_ORIGIN } from '../../service-endpoints.js';

export function createApi({
  origin = BACKEND_ORIGIN,
  tenant = 1,
  transport = fetch,
  expired = () => {},
  remember = () => {},
} = {}) {
  let session,
    refresh,
    generation = 0;
  const refused = (error) => [400, 401, 403, 1600001001].includes(error?.code);
  let deviceId = crypto.randomUUID();
  try {
    const key = 'kongdesktop.hub.deviceId';
    const saved = globalThis.localStorage?.getItem(key);
    if (saved && /^[a-f0-9-]{36}$/.test(saved)) deviceId = saved;
    else globalThis.localStorage?.setItem(key, deviceId);
  } catch {
    /* Offline mode can disable persistent storage. */
  }
  const invalidate = () => {
    generation++;
    session = refresh = undefined;
  };
  async function call(path, { method = 'GET', query = {}, body, key } = {}) {
    const epoch = generation;
    const url = new URL('/app-api/kong' + path, origin);
    if (!url.pathname.startsWith('/app-api/kong/')) throw Error('无效的服务路径');
    for (const [name, value] of Object.entries(query))
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(name, value);
    const auth = !path.startsWith('/auth/') || path === '/auth/session';
    const publicGet =
      auth &&
      (['/releases/latest', '/sdk-guide'].includes(path) ||
        /^\/sdk\/(posts|examples)(\/[0-9a-fA-F-]{36})?(\/replies)?$/.test(path));
    const protectedRoute = auth && !(publicGet && method === 'GET');
    if (protectedRoute && !session) throw Error('请先登录');
    const id = protectedRoute && method === 'POST' ? key || crypto.randomUUID() : null;
    async function send(retry) {
      const headers = { 'tenant-id': String(tenant) };
      const current = session;
      if (auth && current) headers.Authorization = 'Bearer ' + current.accessToken;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (id) headers['Idempotency-Key'] = id;
      let response;
      try {
        response = await transport(url, {
          method,
          headers,
          body: JSON.stringify(body),
          credentials: 'omit',
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(18000),
        });
      } catch {
        throw Error('无法连接社区服务，请检查网络或稍后重试');
      }
      const result = await response.json().catch(() => null);
      if (epoch !== generation) throw Error('登录状态已改变');
      if (response.status === 401 || result?.code === 401) {
        if (protectedRoute && retry && path !== '/auth/session') {
          if (current === session) {
            refresh ??= call('/auth/refresh', {
              method: 'POST',
              body: { deviceId, refreshToken: current.refreshToken },
            })
              .then((value) => {
                if (epoch !== generation) return;
                session = value;
                if (value.refreshToken !== current.refreshToken) remember(value.refreshToken);
              })
              .catch((error) => {
                if (epoch === generation && refused(error)) {
                  invalidate();
                  remember(null);
                  expired();
                }
                throw error;
              })
              .finally(() => {
                if (epoch === generation) refresh = undefined;
              });
            await refresh;
          }
          if (epoch === generation) return send(false);
        }
        if (protectedRoute && path !== '/auth/session') {
          invalidate();
          remember(null);
          expired();
        }
        throw Object.assign(Error('登录已失效，请重新登录'), { code: 401 });
      }
      if (result?.msg === 'storage_unavailable')
        throw Error('对象存储未配置，暂时无法上传或下载文件');
      if (!response.ok || result?.code !== 0)
        throw Object.assign(Error(result?.msg || '社区服务暂不可用，请稍后重试'), {
          code: result?.code,
        });
      return result.data;
    }
    return send(true);
  }
  const post = (path, body, key) => call(path, { method: 'POST', body, key });
  return {
    get: (path, query) => call(path, { query }),
    post,
    put: (path, body) => call(path, { method: 'PUT', body }),
    del: (path, query) => call(path, { method: 'DELETE', query }),
    alipayChallenge: () => post('/auth/alipay/challenges', { deviceId }),
    alipayStatus: ({ challengeId, pollToken }) =>
      post('/auth/alipay/status', { challengeId, pollToken, deviceId }),
    async login(data, signal) {
      signal?.throwIfAborted();
      invalidate();
      const epoch = generation;
      try {
        const tokens = await post('/auth/sessions', { ...data, deviceId });
        signal?.throwIfAborted();
        session = tokens;
        const me = await call('/me');
        signal?.throwIfAborted();
        remember(session.refreshToken);
        return me;
      } catch (error) {
        if (epoch === generation) invalidate();
        throw error;
      }
    },
    async resume(refreshToken) {
      // A late host reply must never supersede a manual sign-in or logout.
      if (generation !== 0) return null;
      const epoch = ++generation;
      try {
        const tokens = await post('/auth/refresh', { deviceId, refreshToken });
        if (epoch !== generation) return null;
        session = tokens;
        if (tokens.refreshToken !== refreshToken) remember(tokens.refreshToken);
        return await call('/me');
      } catch (error) {
        if (epoch === generation) {
          invalidate();
          if (refused(error)) remember(null);
        }
        throw error;
      }
    },
    async logout() {
      const epoch = ++generation;
      refresh = undefined;
      remember(null);
      try {
        await call('/auth/session', { method: 'DELETE' });
      } finally {
        if (epoch === generation) invalidate();
      }
    },
    async upload(file, purpose, onProgress = () => {}, signal) {
      const epoch = generation;
      const progress = (value) => {
        try {
          onProgress(Math.max(0, Math.min(1, value)));
        } catch {
          /* Progress is presentation only. */
        }
      };
      const names = {
        AVATAR: '头像',
        COVER: '封面',
        INLINE: '介绍图片',
        REVIEW: '评价图片',
        DEMO: '演示视频',
        ARTIFACT: '作品文件',
      };
      const name = names[purpose] || '文件';
      const limits = { AVATAR: 2, COVER: 8, INLINE: 10, REVIEW: 10, DEMO: 100, ARTIFACT: 512 };
      signal?.throwIfAborted();
      progress(0);
      if (!file?.size) throw Error(`${name}为空，请选择有效文件`);
      if (file.size > (limits[purpose] || 0) * 1024 ** 2)
        throw Error(
          `${name}大小为 ${(file.size / 1024 ** 2).toFixed(1)} MB，超过 ${limits[purpose] || 0} MB 限制`,
        );
      if (
        ['AVATAR', 'INLINE', 'COVER', 'REVIEW'].includes(purpose) &&
        !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
      )
        throw Error(`${name}格式为 ${file.type || '未知'}，仅支持 PNG、JPG 和 WebP`);
      if (
        purpose === 'ARTIFACT' &&
        !/^(image|video)\//.test(file.type) &&
        file.size > 16 * 1024 ** 2
      )
        throw Error(`作品文件是 ${file.type || '未知格式'}，非图片或视频包不能超过 16 MB`);
      const sha256 = await digest(file);
      signal?.throwIfAborted();
      if (epoch !== generation) throw Error('登录状态已改变');
      const plan = await post('/assets', {
        purpose,
        mime: file.type || 'application/octet-stream',
        byteCount: file.size,
        sha256,
      });
      progress(0.12);
      const target = new URL(plan.uploadUrl);
      if (target.protocol !== 'https:') throw Error(`${name}上传地址不是 HTTPS，已停止上传`);
      // Qiniu returns a browser form upload, while R2 returns a presigned PUT.
      // Follow the method and headers issued by the server instead of assuming
      // every object store uses the Qiniu multipart protocol.
      let uploadInit;
      const timeout = AbortSignal.timeout(300000);
      const uploadSignal =
        signal && typeof AbortSignal.any === 'function'
          ? AbortSignal.any([signal, timeout])
          : signal || timeout;
      if (plan.uploadMethod === 'PUT') {
        uploadInit = {
          method: 'PUT',
          headers: plan.uploadHeaders || {},
          body: file,
          credentials: 'omit',
          redirect: 'error',
          signal: uploadSignal,
        };
      } else {
        const form = new FormData();
        for (const [k, v] of Object.entries(plan.formFields || {})) form.append(k, v);
        form.append('file', file);
        uploadInit = {
          method: 'POST',
          body: form,
          credentials: 'omit',
          redirect: 'error',
          signal: uploadSignal,
        };
      }
      const path = '/assets/' + encodeURIComponent(plan.assetId);
      let sent;
      try {
        sent = await transport(target, uploadInit);
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        throw Error(`${name}上传未完成：网络连接或对象存储没有响应`);
      }
      progress(0.82);
      if (!sent.ok || epoch !== generation)
        throw Error(`${name}上传未完成：对象存储返回 HTTP ${sent.status || '未知状态'}`);
      signal?.throwIfAborted();
      let asset = await post(path + '/verification');
      for (let i = 0; asset.state === 'PENDING' && i < 25; i++) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(500 * (i + 1), 4000)));
        signal?.throwIfAborted();
        if (epoch !== generation) throw Error('登录状态已改变');
        asset = await call(path);
      }
      if (asset.state !== 'VERIFIED' || asset.sha256 !== sha256 || asset.purpose !== purpose) {
        if (asset.state === 'PENDING') throw Error(`${name}已上传，服务端仍在检查内容，请稍后重试`);
        const detail =
          typeof asset.reason === 'string' && asset.reason.trim() ? `：${asset.reason.trim()}` : '';
        if (asset.state !== 'VERIFIED')
          throw Error(`${name}被服务端拒绝${detail || `，服务端状态为 ${asset.state || '未知'}`}`);
        if (asset.sha256 !== sha256)
          throw Error(`${name}内容校验值不一致，上传内容可能损坏，请重新选择`);
        if (asset.purpose !== purpose)
          throw Error(
            `${name}用途标记为 ${asset.purpose || '未知'}，与本次上传的 ${purpose} 不一致`,
          );
      }
      progress(1);
      return plan.assetId;
    },
  };
}

export async function digest(blob) {
  const value = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(value), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function fetchArtifact(api, item) {
  const ticket = await api.post('/versions/' + encodeURIComponent(item.versionId) + '/downloads');
  const url = new URL(ticket.downloadUrl);
  if (
    url.protocol !== 'https:' ||
    ticket.versionId !== item.versionId ||
    ticket.sha256 !== item.sha256 ||
    ticket.byteCount !== item.byteCount ||
    ticket.byteCount > 512 * 1024 ** 2
  )
    throw Error('文件版本已改变，请重新打开详情');
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(300000),
  });
  if (!response.ok) throw Error('下载失败，请重试');
  const blob = await response.blob();
  if (blob.size !== ticket.byteCount || (await digest(blob)) !== ticket.sha256)
    throw Error('文件完整性校验失败');
  return blob;
}

export async function download(api, item) {
  const blob = await fetchArtifact(api, item);
  exportArtifact(item, blob);
}

export function exportArtifact(item, blob) {
  const ext =
    { WIDGET: 'kong', SKIN: 'kong', TEMPLATE: 'json' }[item.kind] ||
    {
      'video/mp4': 'mp4',
      'video/webm': 'webm',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    }[blob.type] ||
    'bin';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = item.title.replace(/[<>:"/\\|?*]/g, '_') + '.' + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
