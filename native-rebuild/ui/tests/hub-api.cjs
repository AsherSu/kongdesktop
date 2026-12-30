// Exercise real WebView2 fetch, native local mode and the isolated desktop-hub-v2 demo service.
const assert = require('node:assert/strict');
const client = require('./mock-hub-parity.cjs');
async function run() {
  assert.ok(
    process.env.KONG_TEST_READER || process.env.KONG_TEST_CREATOR,
    'Set KONG_TEST_READER or KONG_TEST_CREATOR',
  );
  assert.ok(process.env.KONG_TEST_CODE, 'Set KONG_TEST_CODE');
  const instance = await client(process.argv[2] || 'build-artifacts/hub-client', true);
  const p = instance.page,
    errors = [];
  p.setDefaultTimeout(7000);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.stack?.slice(0, 300));
  });
  p.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 200));
  });
  p.on('requestfailed', (r) =>
    console.error(new URL(r.url()).pathname.slice(0, 120), r.failure()?.errorText),
  );
  const act = async (k) => {
    if (k === 'hub:logout') await p.click('[popovertarget="account-menu"]');
    await p
      .locator('[data-act="' + k + '"]:visible')
      .first()
      .click();
  };
  const wait = (s) => p.waitForSelector(s);
  const login = async (phone, handle) => {
    await act('page:1');
    await act('hub:login');
    await wait('#login-email');
    await p.click('#login-switch');
    await p.fill('#login-mobile', phone);
    await p.click('#send-code');
    await p.waitForFunction(
      () =>
        document.querySelector('#login-hint').textContent.includes('已发送') ||
        document.querySelector('#login-form .error').textContent,
    );
    assert.equal(await p.textContent('#login-form .error'), '');
    await p.fill('#login-code', process.env.KONG_TEST_CODE);
    await p.click('#login-form [type=submit]');
    await wait('#feed .works article');
    assert.equal(await p.textContent('#account-menu small'), '@' + handle);
    console.log('Logged in as', handle);
  };
  try {
    await wait('[data-act="local:0"][aria-pressed="true"]');
    await wait('[data-list="saved"]');
    if (process.env.KONG_TEST_READER) {
      await login(process.env.KONG_TEST_READER, 'dev_reader');
      assert.equal(await p.locator('[data-act="page:3"]').count(), 0);
      await p.fill('#query', '联调搜索无此作品');
      await p.press('#query', 'Enter');
      await wait('#feed .blank');
      assert.equal(await p.locator('#feed article').count(), 0);
      assert.equal(await p.locator('dialog[open]').count(), 0);
      await p.fill('#query', '');
      await p.press('#query', 'Enter');
      await wait('#feed .works');
      await act('turn:works:1');
      await wait('#feed .works');
      assert.equal(await p.locator('#feed article').count(), 2);
      await act('hub:category:1');
      await wait('#feed .works');
      await p.locator('.artwork').first().click();
      await wait('.detail-layout');
      await wait('.detail-layout [data-act="hub:keepTemplate"]');
      await wait('[data-list=bundle] .pager');
      assert.equal(
        await p.locator('.published-description,.detail-layout .check-assets').count(),
        0,
      );
      await p.screenshot({
        path: require('node:path').join(process.argv[2], 'explore-template.png'),
      });
      await act('hub:inspectTemplate');
      assert.match(await p.textContent('dialog .check-assets'), /模板资源/);
      await act('close');
      await p.locator('.detail-layout [data-act^="hub:author:"]').first().click();
      await wait('#author-results .works');
      await act('hub:back');
      await wait('.detail-layout');
      await act('hub:back');
      await wait('#feed .works');
      // The demo template has no dependencies. Supply a second page without changing the database.
      const templateId = (await p.locator('.artwork').first().getAttribute('data-act')).split(
        ':',
      )[2];
      const pattern = '**/app-api/kong/works/' + templateId;
      const listing = p.waitForResponse(
        (r) => r.url().includes('/works?') && r.url().includes('kind=WIDGET'),
      );
      await act('hub:category:2');
      await wait('#feed .works');
      const widgets = (await (await listing).json()).data.list;
      const deps = Array.from({ length: 7 }, (_, i) => ({
        ...widgets[i % widgets.length],
        available: true,
        required: true,
      }));
      await p.route(pattern, async (route) => {
        const response = await route.fetch(),
          json = await response.json();
        json.data.dependencies = deps;
        await route.fulfill({ response, json });
      });
      await act('hub:category:1');
      await wait('#feed .works');
      await p.locator('.artwork').first().click();
      await wait('[data-list=bundle] .artwork');
      assert.equal(await p.locator('[data-list=bundle] .bookmark').count(), 6);
      await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
      await p.waitForTimeout(300);
      await p.screenshot({
        path: require('node:path').join(process.argv[2], 'explore-bundle.png'),
      });
      await act('turn:bundle:1');
      await wait('[data-list=bundle] .artwork');
      assert.equal(await p.locator('[data-list=bundle] .artwork').count(), 1);
      await p.click('[data-list=bundle] .artwork');
      await wait('.published-description');
      await act('hub:back');
      await wait('[data-list=bundle] .artwork');
      assert.equal(await p.locator('[data-list=bundle] .artwork').count(), 1);
      await p.unroute(pattern);
      await act('hub:back');
      await wait('#feed .works');
      await act('hub:category:2');
      await wait('#feed .works');
      console.log('Template bundle cards, pagination, versioned detail and back passed');
      assert.equal(await p.locator('#feed article').count(), 3);
      await p.locator('.artwork').first().click();
      await wait('.detail-layout');
      if (process.env.KONG_TEST_WRITES === '1') {
        const toggle = async (selector) => {
          const before = await p.getAttribute(selector, 'aria-pressed');
          await p.click(selector);
          await wait(selector + '[aria-pressed="' + (before !== 'true') + '"]');
          await p.click(selector);
          await wait(selector + '[aria-pressed="' + before + '"]');
        };
        await toggle('.detail-layout [data-act^="hub:like:"]');
        await toggle('.detail-layout .bookmark');
        await act('hub:share');
        await wait('#permalink');
        const code = await p.inputValue('#permalink');
        assert.ok(code);
        await act('close');
        await act('redeem');
        await wait('#code-history .paged');
        await p.fill('#redeem', code);
        await act('resolve');
        await wait('.detail-layout');
        await act('redeem');
        await wait('#code-history .paged');
        await act('hub:revoke:' + code);
        await p
          .locator('#code-history small')
          .filter({ hasText: code + ' · 已撤销' })
          .waitFor();
        await act('close');
        await act('hub:back');
        await wait('.detail-layout');
        console.log(
          'Like/favorite round trips and share code creation, resolution, revocation passed',
        );
      }
      await act('hub:back');
      await wait('#feed .works');
      await act('page:4');
      await wait('.library-grid');
      assert.equal(await p.locator('.library-grid article').count(), 3);
      await act('hub:my:1');
      await wait('.personal-list .works');
      assert.equal(await p.locator('.personal-list article').count(), 2);
      for (const tab of [2, 3, 4]) {
        await act('hub:my:' + tab);
        await wait('.personal-list .hub-row');
      }
      await p.locator('.message-row:has(.muted) [data-act^="hub:message:"]').first().click();
      await wait('.message-body p');
      await act('close');
      await act('redeem');
      await wait('#code-history .paged');
      await act('close');
      await act('hub:edit');
      await wait('#nickname');
      assert.equal(await p.inputValue('#profile-region'), '110000');
      assert.equal(await p.inputValue('#profile-country'), 'CN');
      assert.equal(await p.locator('dialog[open]').count(), 0);
      await act('hub:profileBack');
      await wait('.personal-list .library-grid');
      await act('hub:logout');
      await wait('.guest-page');
      console.log(
        'Explore, detail, pagination, library, favorites, relationships, messages and profile passed',
      );
    }
    if (process.env.KONG_TEST_CREATOR) {
      await login(process.env.KONG_TEST_CREATOR, 'mori_design');
      await act('page:3');
      await wait('.submission');
      for (const tab of [2, 3, 4]) {
        await act('hub:studio:' + tab);
        await wait('.submission');
        await p.locator('[data-act^="hub:draft:"]').first().click();
        await wait('dialog[open] h3');
        await act('close');
      }
      await act('hub:new');
      await wait('#introduction');
      if (process.env.KONG_TEST_WRITES === '1') {
        const title = '联调临时草稿 ' + Date.now();
        await p.fill('#submission-name', title);
        await p.fill('#introduction', '## WebView2');
        await p.setInputFiles('#artifact', {
          name: 'invalid.json',
          mimeType: 'application/json',
          buffer: Buffer.from('{}'),
        });
        await act('hub:stash');
        await wait('#publish-error:has-text("云端桌面模板")');
        await p.setInputFiles('#artifact', []);
        await act('hub:stash');
        await wait('.studio-list .paged');
        await act('hub:studio:1');
        const draft = p.locator('.submission').filter({ hasText: title });
        await draft.locator('[data-act^="hub:draft:"]').click();
        assert.equal(await p.inputValue('#introduction'), '## WebView2');
        await p.fill('#introduction', '第二次保存');
        await act('hub:stash');
        await draft.waitFor();
        await draft.locator('[data-act^="hub:draft:"]').click();
        assert.equal(await p.inputValue('#introduction'), '第二次保存');
        await p.click('[data-act^="hub:deleteDraft:"]');
        await p.click('[data-act^="hub:removeDraft:"]');
        await wait('.studio-list .paged');
        assert.equal(await draft.count(), 0);
        console.log('Create, reopen, update and delete own disposable draft passed');
      } else {
        await act('hub:editorBack');
        await wait('.submission');
      }
      await act('page:4');
      await wait('.personal-list .paged');
      await act('hub:logout');
      await wait('.guest-page');
      assert.equal(await p.locator('[data-act="page:3"]').count(), 0);
      console.log('Studio list, review states, detail and editor passed');
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(
      (await p.locator('main,dialog[open],#toast').allInnerTexts()).join(' ').slice(-420),
    );
    throw e;
  } finally {
    await instance.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
