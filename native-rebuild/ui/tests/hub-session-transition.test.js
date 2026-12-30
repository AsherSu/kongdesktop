import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const apiSource = await readFile(new URL('../hub/v2/api.js', import.meta.url), 'utf8');
const communitySource = await readFile(new URL('../hub/v2/community.js', import.meta.url), 'utf8');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};
const flush = () => new Promise((resolve) => setImmediate(resolve));

function apiHarness(client) {
  const host = new EventTarget(),
    timers = new Map();
  let next = 0;
  host.postMessage = () => {};
  const context = {
    window: { chrome: { webview: host } },
    document: {
      querySelector: () => ({ content: 'https://example.test', dataset: { build: '1' } }),
    },
    fakeClient: client,
    Blob,
    Uint8Array,
    atob,
    setTimeout: (fn, delay) => {
      const id = ++next;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
  };
  const source = apiSource.replace(
    "import('../shared/api.js')",
    'Promise.resolve({createApi:()=>fakeClient})',
  );
  const api = vm.runInNewContext(source + '\ncreateHubApi(()=>{})', context);
  const reply = (token) =>
    host.dispatchEvent(
      new MessageEvent('message', { data: { version: 1, type: 'hub-session-state', token } }),
    );
  return { api, reply, timers, host };
}

test('screenshot bridge matches requests, returns PNG and cleans up errors', async () => {
  const { api, host, timers } = apiHarness({});
  const sent = [];
  host.postMessage = (message) => sent.push(message);
  const reply = (id, payload) =>
    host.dispatchEvent(
      new MessageEvent('message', {
        data: { version: 1, type: 'hub-screenshot-result', requestId: id, ...payload },
      }),
    );
  const list = api.screenshotMonitors();
  reply('wrong', { ok: true, monitors: [] });
  assert.equal(timers.size, 1);
  reply(sent[0].requestId, { ok: true, monitors: [{ id: 'display' }] });
  assert.equal((await list)[0].id, 'display');
  const capture = api.screenshotMonitor('display');
  assert.equal(sent[1].monitor, 'display');
  reply(sent[1].requestId, { ok: true, data: 'iVBORw==' });
  assert.deepEqual([...new Uint8Array(await (await capture).arrayBuffer())], [137, 80, 78, 71]);
  const failure = api.screenshotMonitor('missing');
  reply(sent[2].requestId, { ok: false, error: '显示器已改变' });
  await assert.rejects(failure, /显示器已改变/);
  assert.equal(timers.size, 0);
});

test('screenshot bridge timeout ignores late responses', async () => {
  const { api, host, timers } = apiHarness({});
  let request;
  host.postMessage = (message) => {
    request = message;
  };
  const result = api.screenshotMonitors();
  const [id, timer] = [...timers][0];
  timers.delete(id);
  timer.fn();
  await assert.rejects(result, /超时/);
  host.dispatchEvent(
    new MessageEvent('message', {
      data: {
        version: 1,
        type: 'hub-screenshot-result',
        requestId: request.requestId,
        ok: true,
        monitors: [],
      },
    }),
  );
  assert.equal(timers.size, 0);
});

test('session restore reports timeouts and ignores late host replies', async () => {
  let resumed = 0;
  const { api, reply, timers } = apiHarness({
    resume: async () => {
      resumed++;
      return { userId: 'old' };
    },
  });
  const result = api.restore();
  const timeout = [...timers.values()].find((timer) => timer.delay === 8000);
  timeout.fn();
  await assert.rejects(result, /超时/);
  reply('old-token');
  await flush();
  assert.equal(resumed, 0);
  assert.equal(timers.size, 0);
});

test('a late restore cannot replace a manual login', async () => {
  const resume = deferred();
  const { api, reply } = apiHarness({
    resume: () => resume.promise,
    login: async () => ({ userId: 'new' }),
  });
  const result = api.restore();
  reply('old-token');
  await flush();
  assert.equal((await api.login({})).userId, 'new');
  resume.resolve({ userId: 'old' });
  assert.equal(await result, null);
});

test('rejected credentials become guest while network errors remain visible', async () => {
  for (const [error, expected] of [
    [Object.assign(Error('expired'), { code: 401 }), null],
    [Error('offline'), 'offline'],
  ]) {
    const { api, reply } = apiHarness({
      resume: async () => {
        throw error;
      },
    });
    const result = api.restore();
    reply('token');
    if (expected) await assert.rejects(result, new RegExp(expected));
    else assert.equal(await result, null);
  }
});

function communityHarness() {
  const restore = deferred(),
    loads = [],
    timers = new Map(),
    animations = [];
  const mainListeners = new Map(),
    topListeners = new Map();
  let next = 0,
    accepted,
    profileSave,
    profileUser;
  const api = {
    restore: () => restore.promise,
    savedTemplates: () => {
      const load = deferred();
      loads.push(load);
      return load.promise;
    },
    logout: async () => {},
  };
  const addListener = (listeners, type, fn) =>
    listeners.set(type, [...(listeners.get(type) || []), fn]);
  const main = {
    addEventListener(type, fn) {
      addListener(mainListeners, type, fn);
    },
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  const top = {
    addEventListener(type, fn) {
      addListener(topListeners, type, fn);
    },
  };
  const context = {
    paths: {},
    window: { chrome: { webview: {} }, addEventListener() {} },
    URL,
    location: { href: 'https://example.test/' },
    document: {
      hidden: false,
      activeElement: null,
      querySelector: () => null,
      getElementById: () => null,
    },
    main,
    dlg: { open: false },
    page: 0,
    localTab: 0,
    createPreferences: () => ({}),
    createHubApi: () => api,
    createHubAccount: (_api, accept) => {
      accepted = accept;
      return {
        login() {},
        edit: async (_me, ready) => ready(),
        mount(me, _root, _back, saved) {
          profileUser = me;
          profileSave = saved;
        },
      };
    },
    createHubStudio: () => ({ editing: () => false, clear() {}, handle: async () => false }),
    createHubSdk: () => ({ home() {}, view: () => '', viewState: () => ({}) }),
    $: (selector) => (selector === '.top' ? top : null),
    btn: (label, key) => `<button data-act="${key}">${label}</button>`,
    icon: () => '',
    esc: (s) => s,
    row: (s) => s,
    render() {},
    closeDialog() {},
    enterView: (node) => animations.push(node),
    go() {},
    hubToast() {},
    perform: (fn) => fn(),
    setTimeout: (fn, delay) => {
      const id = ++next;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0,
    console: { warn() {} },
  };
  const hub = vm.runInNewContext(communitySource + '\ncreateCommunity()', context);
  const fire = (delay) => {
    for (const [id, timer] of [...timers])
      if (timer.delay === delay) {
        timers.delete(id);
        timer.fn();
      }
  };
  return {
    hub,
    api,
    context,
    restore,
    loads,
    fire,
    accept: (me) => accepted(me),
    animations,
    mainListeners,
    topListeners,
    saveProfile: (me) => profileSave(me),
    profileUser: () => profileUser,
  };
}
const user = {
  userId: '1',
  nickname: '测试用户',
  handle: 'test',
  creatorStatus: 'NONE',
  unreadCount: 0,
};

test('desktop screenshot captures directly on one monitor and asks only for a monitor on multiple screens', async () => {
  const h = communityHarness(),
    photos = { innerHTML: '' },
    captured = [];
  let dialog;
  h.accept(user);
  h.context.$ = (selector) =>
    selector === '#review-photos'
      ? photos
      : selector === '#screenshot-monitor'
        ? { value: '1' }
        : null;
  h.context.modal = (title, body, foot) => {
    dialog = { title, body, foot };
  };
  h.api.screenshotMonitor = async (id) => {
    captured.push(id);
    return new Blob(['image'], { type: 'image/png' });
  };
  h.api.screenshotMonitors = async () => [{ id: 'first', width: 1920, height: 1080 }];
  await h.hub.action('snapshot');
  assert.deepEqual(captured, ['first']);
  assert.equal(dialog, undefined);
  assert.match(photos.innerHTML, /review-image/);
  h.api.screenshotMonitors = async () => [
    { id: 'first', width: 1920, height: 1080 },
    { id: 'second', width: 1280, height: 720, current: true },
  ];
  await h.hub.action('snapshot');
  assert.match(dialog.title, /选择显示器/);
  assert.match(dialog.body, /其他可见窗口/);
  assert.match(dialog.foot, /hub:captureMonitor/);
  await h.hub.action('captureMonitor');
  assert.deepEqual(captured, ['first', 'second']);
});

test('saving a profile updates the session and uses the returned revision on the next edit', async () => {
  const h = communityHarness();
  h.context.page = 4;
  h.accept({ ...user, revision: 1 });
  await h.hub.action('edit');
  h.hub.mountEditor();
  assert.equal(h.profileUser().revision, 1);
  h.saveProfile({ ...user, nickname: '新昵称', revision: 2 });
  assert.match(h.hub.sidebar(), /新昵称/);
  assert.notEqual(h.hub.viewState().detail, 'profile');
  await h.hub.action('edit');
  h.hub.mountEditor();
  assert.equal(h.profileUser().revision, 2);
  assert.equal(h.profileUser().nickname, '新昵称');
  h.saveProfile({ ...user, nickname: '再次修改', revision: 3 });
  assert.match(h.hub.sidebar(), /再次修改/);
});

test('user portraits use a default image only when no safe custom avatar is available', () => {
  const h = communityHarness();
  h.accept(user);
  assert.match(h.hub.sidebar(), /<img class="portrait" alt="" src="hub\/v2\/default-avatar\.svg">/);
  h.accept({ ...user, avatarUrl: 'https://example.test/avatar.png' });
  assert.match(
    h.hub.sidebar(),
    /<img class="portrait" alt="" src="https:\/\/example\.test\/avatar\.png">/,
  );
  h.accept({ ...user, avatarUrl: 'javascript:alert(1)' });
  assert.match(h.hub.sidebar(), /<img class="portrait" alt="" src="hub\/v2\/default-avatar\.svg">/);
});

test('a failed user avatar is replaced with the default in the sidebar and main content', () => {
  const h = communityHarness();
  for (const listeners of [h.mainListeners, h.topListeners]) {
    const image = {
      src: 'https://example.test/avatar.png',
      matches: (selector) => selector === 'img.portrait',
      getAttribute() {
        return this.src;
      },
    };
    for (const listener of listeners.get('error')) listener({ target: image });
    assert.equal(image.src, 'hub/v2/default-avatar.svg');
    for (const listener of listeners.get('error')) listener({ target: image });
    assert.equal(image.src, 'hub/v2/default-avatar.svg');
  }
});

test('restore and account layouts have separate delayed loading states', async () => {
  const h = communityHarness();
  assert.equal(h.hub.layoutStatus().state, 'restoring');
  assert.equal(h.hub.layoutStatus().visible, false);
  h.context.page = 1;
  assert.match(h.hub.content(), /正在恢复账号/);
  assert.doesNotMatch(h.hub.content(), /未登录/);
  h.context.page = 0;
  h.fire(200);
  assert.equal(h.hub.layoutStatus().visible, true);
  h.restore.resolve(user);
  await flush();
  assert.equal(h.hub.layoutStatus().state, 'loading');
  assert.equal(h.hub.layoutStatus().visible, false);
  h.fire(200);
  assert.equal(h.hub.layoutStatus().visible, true);
  h.loads[0].resolve([{ workId: 'layout', name: '账号布局' }]);
  await flush();
  assert.equal(h.hub.layoutStatus().state, 'ready');
  assert.equal(h.hub.savedLayouts()[0].name, '账号布局');
  assert.equal(h.hub.viewState().detail, 'local');
});

test('fast restoration and layout loading do not wait for placeholders', async () => {
  const h = communityHarness();
  h.restore.resolve(user);
  await flush();
  h.loads[0].resolve([]);
  await flush();
  h.fire(200);
  assert.equal(h.hub.layoutStatus().state, 'ready');
  assert.equal(h.hub.layoutStatus().visible, false);
});

test('layout failures can be retried and stale account loads are ignored', async () => {
  const h = communityHarness();
  h.restore.resolve(user);
  await flush();
  h.loads[0].reject(Error('cache unavailable'));
  await flush();
  assert.equal(h.hub.layoutStatus().state, 'error');
  h.hub.action('retryLayouts');
  await flush();
  assert.equal(h.loads.length, 2);
  h.accept({ ...user, userId: '2', nickname: '另一个用户' });
  h.loads[1].resolve([{ workId: 'old', name: '旧账号' }]);
  h.loads[2].resolve([{ workId: 'new', name: '新账号' }]);
  await flush();
  assert.equal(h.hub.savedLayouts()[0].name, '新账号');
});

test('restore failure shows login without misreporting a guest during recovery', async () => {
  const h = communityHarness();
  h.context.page = 4;
  assert.match(h.hub.content(), /正在恢复账号/);
  h.restore.reject(Error('offline'));
  await flush();
  assert.match(h.hub.content(), /账号恢复未完成/);
  assert.match(h.hub.sidebar(), /恢复未完成，登录/);
});
