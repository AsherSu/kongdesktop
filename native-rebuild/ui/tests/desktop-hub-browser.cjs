// Run against the CMake-staged UI. All network requests are intercepted.
const { chromium } = require('playwright'),
  path = require('path'),
  assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 720 },
      colorScheme: 'dark',
    });
    page.setDefaultTimeout(6000);
    const log = [],
      errors = [];
    page.on('pageerror', (e) => errors.push(e.stack));
    page.on('console', (e) => {
      if (e.type() === 'error') console.error(e.text().slice(0, 200));
    });
    const dir = path.resolve(process.argv[2] || 'build-artifacts/hub-client/ui');
    const author = {
      userId: '1',
      nickname: '林屿',
      handle: 'forest',
      bio: '桌面设计',
      isCreator: true,
      following: false,
      followsMe: false,
    };
    const me = {
      ...author,
      creatorStatus: 'ACTIVE',
      revision: 1,
      unreadCount: 1,
      maskedPhone: '138****8888',
      countryCode: 'CN',
    };
    const work = {
      workId: 'w',
      versionId: 'v',
      versionNo: 1,
      title: '清晨时钟',
      coverUrl: 'https://kongdesktop.local/assets/desktop-cover.svg',
      author,
      kind: 'WIDGET',
      downloads: 42,
      likeCount: 2,
      acquired: false,
      bodyMd: '## 清晨\n **设计**',
      images: [],
      manifest: { permissions: [] },
      dependencies: [],
    };
    const message = {
      id: 'm',
      title: '审核通过',
      createdAt: new Date().toISOString(),
      isRead: false,
      body: '你的作品已发布。',
    };
    let saved, review, hash, purpose;
    const list = (x) => ({ list: x, total: x.length });
    const routes = {
      'POST /auth/challenges': () => ({ challengeId: 'cid', resendAfter: 60 }),
      'POST /auth/sessions': () => ({
        userId: '1',
        accessToken: 'access',
        refreshToken: 'refresh',
      }),
      'GET /me': () => me,
      'GET /works': () => list([work]),
      'GET /works/w': () => work,
      'GET /works/w/reviews': () => list(review ? [review] : []),
      'POST /works/w/reviews': (body) =>
        (review = {
          ...body,
          author,
          images: [],
          reviewId: 'r',
          createdAt: new Date().toISOString(),
        }),
      'PUT /me/library/w': () => {
        work.acquired = true;
        return { workIds: ['w'] };
      },
      'GET /me/library': () => list([{ card: work }]),
      'GET /me/messages': () => list([message]),
      'GET /me/messages/m': () => message,
      'PUT /me/messages/m/read': () => {
        me.unreadCount = 0;
        return { unreadCount: 0 };
      },
      'GET /studio/counts': () => ({
        all: 1,
        draft: 1,
        pending: 0,
        rejected: 0,
        published: 0,
        offline: 0,
      }),
      'GET /studio/works': () => list(saved ? [saved] : []),
      'POST /studio/works': (body) =>
        (saved = {
          ...body,
          versionId: 'd',
          workId: 's',
          revision: 1,
          versionNo: 1,
          state: 'DRAFT',
        }),
      'POST /assets': (b) => {
        hash = b.sha256;
        purpose = b.purpose;
        return { assetId: purpose, uploadUrl: 'https://api.kongdesktop.cn/object', formFields: {} };
      },
      'POST /assets/COVER/verification': () => ({ state: 'VERIFIED', purpose, sha256: hash }),
      'POST /assets/ARTIFACT/verification': () => ({ state: 'VERIFIED', purpose, sha256: hash }),
      'POST /studio/versions/d/submissions': (b) => {
        assert.equal(b.rightsConfirmed, true);
        return saved;
      },
      'DELETE /auth/session': () => true,
    };
    await page.route('**/*', async (r) => {
      const req = r.request(),
        u = new URL(req.url());
      if (u.hostname === 'kongdesktop.local')
        return r.fulfill({ path: path.resolve(dir, '.' + u.pathname) });
      const headers = {
        'Access-Control-Allow-Origin': 'https://kongdesktop.local',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, tenant-id, authorization, idempotency-key',
      };
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
      if (u.pathname === '/object') return r.fulfill({ headers, body: '{}' });
      if (!u.pathname.startsWith('/app-api/kong/') || req.headers()['tenant-id'] !== '1') {
        errors.push('unexpected endpoint or tenant: ' + u.pathname);
        return r.abort();
      }
      const key = req.method() + ' ' + u.pathname.replace('/app-api/kong', '');
      log.push(key);
      if (!routes[key]) {
        errors.push('unexpected ' + key);
        return r.abort();
      }
      if (!key.includes('/auth/') && req.headers().authorization !== 'Bearer access')
        errors.push('auth header');
      return r.fulfill({
        headers,
        json: { code: 0, msg: '', data: routes[key](req.postDataJSON()) },
      });
    });
    await page.addInitScript(() => {
      const items = [],
        messages = [];
      window.retiredScopes = messages;
      const bridge = (window.chrome.webview = Object.assign(new EventTarget(), {
        postMessage(m) {
          if (['account', 'store-catalog', 'store-publications'].includes(m?.scope))
            messages.push(m.scope);
          if (m?.scope !== 'desktop-templates') return;
          if (m.action === 'save')
            items.push({ id: crypto.randomUUID(), name: m.name, todos: m.todos, count: 0 });
          if (m.action === 'delete')
            items.splice(
              items.findIndex((x) => x.id === m.id),
              1,
            );
          const data = {
            type: 'desktop-templates',
            version: 1,
            items: [...items],
            notice: '',
            reopen: false,
            undo: false,
          };
          queueMicrotask(() => bridge.dispatchEvent(new MessageEvent('message', { data })));
        },
      }));
    });
    const click = (key) =>
      page
        .locator('[data-hub="' + key + '"]')
        .first()
        .click();
    const fill = (name, value) => page.locator('[name="' + name + '"]').fill(value);
    const shot = async (name) => {
      if (process.env.HUB_SCREENSHOTS)
        await page.screenshot({ path: path.resolve(process.env.HUB_SCREENSHOTS, name + '.png') });
    };
    try {
      await page.goto('https://kongdesktop.local/index.html');
      assert.equal(
        await page.locator('.kongdesktop-titlebar__login,[data-hub="nav:studio"]').count(),
        0,
      );
      await page.locator('[data-template-action="save"]').waitFor();
      await page.locator('[data-template-action="save"]').click();
      await fill('title', '本地测试');
      await page.locator('.template-save [type=submit]').click();
      await page.locator('[data-template-action="details"]').click();
      await page.locator('.template-detail header button').click();
      await page.locator('[data-template-action="delete"]').click();
      await page.locator('.template-delete-dialog [type=submit]').click();
      await page.locator('[data-template-action="details"]').waitFor({ state: 'detached' });
      assert.equal(log.length, 0);
      await click('nav:explore');
      await fill('email', 'demo@example.com');
      await page.click('#send-code');
      await page.waitForSelector('#send-code:disabled');
      await fill('code', '123456');
      await page.click('#login-form [type=submit]');
      await page.locator('[data-hub=\"work:w\"]').waitFor();
      await click('work:w');
      await shot('work');
      await click('acquire');
      await page.locator('[data-hub=download]').waitFor();
      assert(work.acquired);
      await fill('body', '好用');
      await click('review');
      await page.getByText('好用', { exact: true }).waitFor();
      await click('nav:account');
      await click('tab:messages');
      await click('message:m');
      await page.getByText(message.body).waitFor();
      await page.locator('aside em').waitFor({ state: 'detached' });
      assert.equal(await page.locator('aside em').count(), 0);
      await click('menu');
      await click('edit');
      await shot('profile');
      await click('nav:studio');
      await click('new');
      await fill('title', '小组件');
      await fill('bodyMd', '## 描述');
      await shot('new');
      await page.locator('[name=artifact]').setInputFiles({
        name: 'test.kong',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('artifact'),
      });
      const cover = await page.screenshot();
      await page
        .locator('[name=cover]')
        .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: cover });
      await page.locator('[name=rights]').check();
      await click('publish');
      await page.getByText('小组件', { exact: true }).waitFor();
      assert(log.includes('POST /studio/versions/d/submissions'));
      await click('menu');
      await click('logout');
      await page.locator('#login-email').waitFor();
      assert.equal(await page.locator('[data-hub="nav:studio"]').count(), 0);
    } catch (e) {
      await shot('fail');
      console.error((await page.locator('body').innerText()).slice(-480));
      throw e;
    } finally {
      console.log(log, errors);
    }
    assert.deepEqual(await page.evaluate(() => window.retiredScopes), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
