import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import path from 'node:path';

test(
  'profile editor renders the default avatar without a card and previews uploads',
  { skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1', timeout: 60000 },
  async (t) => {
    const require = createRequire(import.meta.url);
    const runtime = path.join(
      homedir(),
      '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',
    );
    const { chromium } = require(
      process.env.KONGDESKTOP_PLAYWRIGHT_DIR || path.join(runtime, 'playwright'),
    );
    const [hubCss, onlineCss, accountSource, avatar] = await Promise.all([
      readFile(new URL('../../../docs/design/desktop-hub/hub.css', import.meta.url), 'utf8'),
      readFile(new URL('../hub/v2/online.css', import.meta.url), 'utf8'),
      readFile(new URL('../hub/v2/account.js', import.meta.url), 'utf8'),
      readFile(new URL('../hub/v2/default-avatar.svg', import.meta.url)),
    ]);
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    t.after(() => browser.close());
    for (const [width, avatarSize] of [
      [1440, 60],
      [1000, 60],
      [390, 46],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.route('https://fixture.test/hub/v2/default-avatar.svg', (route) =>
        route.fulfill({ contentType: 'image/svg+xml', body: avatar }),
      );
      await page.setContent(
        '<!doctype html><html><head><base href="https://fixture.test/"></head><body><main></main></body></html>',
      );
      await page.addStyleTag({ content: '*{box-sizing:border-box}' });
      await page.addStyleTag({ content: hubCss });
      await page.addStyleTag({ content: onlineCss });
      await page.addScriptTag({
        content: accountSource.replace(
          "await import('../shared/regions.js')",
          'await Promise.resolve(window.regions)',
        ),
      });
      await page.evaluate(async () => {
        window.regions = { countries: { CN: '中国' }, provinces: {}, cities: {} };
        window.esc = (value) => String(value ?? '');
        window.icon = () => '';
        window.row = (html) => html;
        window.profileAge = () => '';
        const me = {
          nickname: 'kff7',
          handle: 'kff7',
          maskedPhone: '138****1234',
          maskedEmail: 'a***@example.test',
          alipayBound: true,
        };
        const account = createHubAccount(
          {},
          () => {},
          () => {},
          () => '<img class="portrait" alt="" src="hub/v2/default-avatar.svg">',
        );
        await account.edit(me, () => {});
        const main = document.querySelector('main');
        main.innerHTML = account.content(me);
        account.mount(
          me,
          main,
          () => {},
          () => {},
        );
      });

      const image = page.locator('#avatar-preview img');
      await image.evaluate((node) => node.decode());
      const geometry = await image.evaluate((node) => ({
        naturalWidth: node.naturalWidth,
        width: node.getBoundingClientRect().width,
        height: node.getBoundingClientRect().height,
        radius: getComputedStyle(node).borderRadius,
      }));
      assert.equal(geometry.naturalWidth, 96);
      assert.equal(geometry.width, avatarSize);
      assert.equal(geometry.height, avatarSize);
      assert.equal(geometry.radius, '100%');
      const surface = await page.locator('#profile-editor').evaluate((node) => ({
        background: getComputedStyle(node).backgroundColor,
        border: getComputedStyle(node).borderTopWidth,
        radius: getComputedStyle(node).borderRadius,
      }));
      assert.deepEqual(surface, { background: 'rgba(0, 0, 0, 0)', border: '0px', radius: '0px' });
      const layout = await page.locator('.profile-editor-page').evaluate((node) => {
        const main = node.parentElement,
          style = getComputedStyle(main);
        return {
          pageWidth: node.getBoundingClientRect().width,
          available:
            main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      assert.ok(Math.abs(layout.pageWidth - layout.available) < 1, JSON.stringify(layout));
      assert.equal(layout.overflow, false);
      const contacts = await page.locator('.contact-row').evaluateAll((rows) =>
        rows.map((row) => {
          const rect = (node) => {
            const r = node.getBoundingClientRect();
            return {
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
            };
          };
          return {
            row: rect(row),
            label: rect(row.children[0]),
            value: rect(row.children[1]),
            action: rect(row.children[2]),
            text: row.children[1].textContent,
          };
        }),
      );
      assert.deepEqual(
        contacts.map((row) => row.text),
        ['138****1234', 'a***@example.test', '已绑定'],
      );
      for (const entry of contacts) {
        assert.equal(entry.row.height, contacts[0].row.height);
        assert.equal(entry.value.left, contacts[0].value.left);
        assert.equal(entry.value.right, contacts[0].value.right);
        assert.equal(entry.action.left, contacts[0].action.left);
        assert.equal(entry.action.right, contacts[0].action.right);
        assert.ok(
          Math.abs((entry.value.left + entry.value.right - entry.row.left - entry.row.right) / 2) <
            1,
        );
      }
      for (let i = 1; i < contacts.length; i++)
        assert.equal(contacts[i].row.top, contacts[i - 1].row.bottom);
      assert.equal(await page.locator('#profile-country').inputValue(), 'CN');
      assert.equal(await page.locator('#profile-country').isDisabled(), true);
      await page.locator('#profile-avatar').setInputFiles({
        name: 'avatar.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lX8AAAAASUVORK5CYII=',
          'base64',
        ),
      });
      await page.waitForFunction(() =>
        document.querySelector('#avatar-preview img')?.src.startsWith('data:image/png;base64,'),
      );
      await page.close();
    }
  },
);

test(
  'profile saves use the returned revision and preserve edits on a real conflict',
  { skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1', timeout: 60000 },
  async (t) => {
    const require = createRequire(import.meta.url);
    const runtime = path.join(
      homedir(),
      '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',
    );
    const { chromium } = require(
      process.env.KONGDESKTOP_PLAYWRIGHT_DIR || path.join(runtime, 'playwright'),
    );
    const accountSource = await readFile(new URL('../hub/v2/account.js', import.meta.url), 'utf8');
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent('<main></main>');
    await page.addScriptTag({
      content: accountSource.replace(
        "await import('../shared/regions.js')",
        'await Promise.resolve(window.regions)',
      ),
    });
    await page.evaluate(async () => {
      window.regions = { countries: { CN: '中国', US: '美国' }, provinces: {}, cities: {} };
      window.esc = (value) => String(value ?? '');
      window.icon = () => '';
      window.row = (html) => html;
      window.profileAge = () => '';
      window.toast = () => {};
      window.server = { nickname: '原昵称', handle: 'tester', handleEditable: true, revision: 1 };
      window.requests = [];
      let me = { ...window.server };
      const api = {
        put: async (path, body) => {
          window.lastBody = body;
          window.requests.push({ path, revision: body.revision, handle: body.handle });
          if (body.revision !== window.server.revision) throw Error('数据已变更，请刷新后重试');
          if (body.handle === 'taken') throw Error('Kong 号已被使用');
          window.server = { ...window.server, ...body, revision: window.server.revision + 1 };
          return { ...window.server };
        },
      };
      const account = createHubAccount(
        api,
        () => {},
        () => {},
        () => '<img>',
      );
      await account.edit(me, () => {});
      const main = document.querySelector('main');
      window.openEditor = () => {
        main.innerHTML = account.content(me);
        account.mount(
          me,
          main,
          () => {},
          (next) => {
            me = next;
            main.innerHTML = '<p id="saved">已保存</p>';
          },
        );
      };
      window.openLegacyEditor = () => {
        me = { ...window.server, handleEditable: undefined };
        window.openEditor();
      };
      window.openEditor();
    });
    await page.locator('#profile-handle').fill('BAD@');
    await page.locator('#save-profile').click();
    assert.match(await page.getByRole('alert').innerText(), /小写字母/);
    assert.equal(await page.evaluate(() => window.requests.length), 0);
    await page.locator('#profile-handle').fill('taken');
    await page.locator('#save-profile').click();
    await page.getByRole('alert').getByText('Kong 号已被使用').waitFor();
    assert.equal(await page.locator('#profile-handle').inputValue(), 'taken');
    await page.locator('#profile-handle').fill('new_handle');
    for (const name of ['第一次修改', '第二次修改']) {
      await page.locator('#nickname').fill(name);
      await page.locator('#save-profile').click();
      await page.locator('#saved').waitFor();
      assert.equal(await page.evaluate(() => window.server.nickname), name);
      assert.equal(await page.evaluate(() => window.server.handle), 'new_handle');
      assert.equal(await page.evaluate(() => window.lastBody.countryCode), 'CN');
      await page.evaluate(() => window.openEditor());
    }
    assert.deepEqual(await page.evaluate(() => window.requests), [
      { path: '/me/profile', revision: 1, handle: 'taken' },
      { path: '/me/profile', revision: 1, handle: 'new_handle' },
      { path: '/me/profile', revision: 2, handle: undefined },
    ]);
    await page.evaluate(() => window.server.revision++);
    await page.locator('#nickname').fill('保留的修改');
    await page.locator('#save-profile').click();
    await page.getByRole('alert').getByText('数据已变更，请刷新后重试').waitFor();
    assert.equal(await page.locator('#nickname').inputValue(), '保留的修改');
    assert.equal(await page.evaluate(() => window.server.nickname), '第二次修改');
    await page.evaluate(() => {
      Object.assign(window.server, { countryCode: 'US', provinceCode: 'CA', cityCode: 'LA' });
      window.openLegacyEditor();
    });
    assert.equal(await page.locator('#profile-handle').isDisabled(), true);
    assert.equal(await page.locator('#profile-country').inputValue(), 'US');
    assert.equal(await page.locator('#profile-country').isDisabled(), true);
    await page.locator('#nickname').fill('旧服务资料');
    await page.locator('#save-profile').click();
    await page.locator('#saved').waitFor();
    assert.equal(await page.evaluate(() => window.requests.at(-1).handle), undefined);
    assert.equal(await page.evaluate(() => window.server.handle), 'new_handle');
    assert.deepEqual(
      await page.evaluate(() => [
        window.lastBody.countryCode,
        window.lastBody.provinceCode,
        window.lastBody.cityCode,
      ]),
      ['US', 'CA', 'LA'],
    );
  },
);

test(
  'sidebar selected and hovered navigation touch without overlapping',
  { skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1', timeout: 60000 },
  async (t) => {
    const require = createRequire(import.meta.url);
    const runtime = path.join(
      homedir(),
      '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules',
    );
    const { chromium } = require(
      process.env.KONGDESKTOP_PLAYWRIGHT_DIR || path.join(runtime, 'playwright'),
    );
    const hubCss = await readFile(
      new URL('../../../docs/design/desktop-hub/hub.css', import.meta.url),
      'utf8',
    );
    const browser = await chromium.launch({ channel: 'msedge', headless: true });
    t.after(() => browser.close());
    for (const width of [1440, 1000, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.setContent(
        '<!doctype html><html><body><aside class="top"><nav><button aria-current="page">本地</button><button>探索</button><button>SDK 社区</button><button>个人中心</button></nav></aside></body></html>',
      );
      await page.addStyleTag({ content: '*{box-sizing:border-box}body{margin:0}' });
      await page.addStyleTag({ content: hubCss });
      await page.locator('.top nav button').nth(1).hover();
      const layout = await page.locator('.top nav').evaluate((nav) => {
        const [a, b] = nav.children,
          first = a.getBoundingClientRect(),
          second = b.getBoundingClientRect();
        return {
          gap: innerWidth > 760 ? second.top - first.bottom : second.left - first.right,
          selected: getComputedStyle(a).backgroundColor,
          hovered: getComputedStyle(b).backgroundColor,
          selectedShadow: getComputedStyle(a).boxShadow,
          hoveredShadow: getComputedStyle(b).boxShadow,
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      assert.ok(Math.abs(layout.gap) < 0.1, JSON.stringify(layout));
      assert.match(layout.selectedShadow, /inset/);
      assert.equal(layout.hoveredShadow, 'none');
      assert.notEqual(layout.selected, layout.hovered);
      assert.equal(layout.overflow, false);
      await page.close();
    }
  },
);
