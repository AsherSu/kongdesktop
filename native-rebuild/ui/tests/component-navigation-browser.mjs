import assert from 'node:assert/strict';
import {
  createBrowserHarness,
  createFixturePage,
  viewports,
} from './component-settings-browser.mjs';

const harness = await createBrowserHarness('build-artifacts/component-navigation');
try {
  for (const viewport of viewports) {
    const { page, context, output, report } = await createFixturePage(harness, viewport);
    const shot = (name) =>
      page.screenshot({ path: `${output}/${viewport.width}-${name}.png`, animations: 'disabled' });
    const commands = () => page.evaluate(() => window.componentFixture.commands);
    const grid = page.locator('.CardGrid');
    const back = page.locator('[data-action=back]');
    const scroll = () => grid.evaluate((e) => e.scrollTop);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('.desktop-design-tabs [data-view=wallpaperLibrary]');
    assert.equal(
      await page.locator('.desktop-design-tabs [aria-selected=true]').getAttribute('data-view'),
      'wallpaperLibrary',
    );
    await page.click('.desktop-design-tabs [data-view=desktopBeauty]');
    const cards = grid.locator('.OpenButton');
    const ids = await cards.evaluateAll((buttons) => buttons.map((b) => b.dataset.open));
    assert.deepEqual(ids, ['taskbar', 'icons', 'dock', 'dynamicIsland', 'organizer']);
    assert.equal(await grid.locator('[aria-haspopup=dialog],.kd-advanced,[data-param]').count(), 0);
    assert.equal(await grid.locator('[role=switch]').count(), ids.length);
    await shot('catalog');
    for (const id of ids) {
      const card = grid.locator(`[data-open="${id}"]`);
      await card.scrollIntoViewIfNeeded();
      const position = await scroll();
      const before = await commands();
      if (id === 'organizer') await card.press('Enter');
      else await card.locator(id === 'dock' ? '.Title' : '.kd-illustration').click();
      const panel = page.locator(`[data-settings-scope="${id}"]`);
      assert.ok(await panel.isVisible(), `${id} should open settings directly`);
      assert.equal(
        await panel.locator('[data-tab=settings]').getAttribute('aria-selected'),
        'true',
        id,
      );
      assert.equal(await page.locator('dialog[open],[data-edit-component]').count(), 0);
      assert.equal(await page.locator('#content').evaluate((el) => el.inert), false);
      assert.ok(
        !(await commands())
          .slice(before.length)
          .some((c) =>
            typeof c === 'string' ? c.includes('|enabled|') : c.action === 'setEnabled',
          ),
        id,
      );
      if (id === 'icons') {
        assert.ok(await page.locator('#icons-delay').isVisible());
        await shot('icons');
      }
      if (id === 'organizer') await panel.locator('[data-tab=details]').click();
      await back.click();
      assert.equal(
        await page.locator('.module-tab.active').getAttribute('data-view'),
        'wallpaperLocal',
      );
      assert.equal(
        await page.locator('.desktop-design-tabs [aria-selected=true]').getAttribute('data-view'),
        'desktopBeauty',
      );
      assert.ok(await card.evaluate((el) => el === document.activeElement), id);
      assert.ok(
        Math.abs((await scroll()) - position) <= 1,
        `${id} should return at the same scroll position`,
      );
    }
    const toggle = grid.locator('[data-action=icons-toggle]');
    await toggle.click();
    assert.equal((await commands()).at(-1), 'v1|icons|enabled|true');
    assert.ok(await grid.isVisible());
    await page.evaluate(() => window.componentFixture.reply('icons'));
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    await page.locator('.SearchInput').fill('图标收纳');
    await page.locator('.SearchInput').press('Enter');
    await page.locator('.wallpaper-grid [data-open=organizer]').click();
    assert.ok(
      await page
        .locator('[data-settings-scope=organizer] [data-tab=settings][aria-selected=true]')
        .isVisible(),
    );
    await back.click();
    assert.equal(await page.locator('.SearchInput').inputValue(), '图标收纳');
    await page.evaluate(() => componentFixture.navigate('clock'));
    assert.ok(await page.locator('#clock-style').isVisible());
    await back.click();
    assert.deepEqual(await cards.evaluateAll((buttons) => buttons.map((b) => b.dataset.open)), ids);
    assert.equal(
      await page.locator('.desktop-design-tabs [aria-selected=true]').getAttribute('data-view'),
      'desktopBeauty',
    );
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.consoleErrors, []);
    assert.deepEqual(report.httpErrors, []);
    console.log(
      `${viewport.width} × ${viewport.height}: ${ids.length} direct settings links, return, switch and search passed`,
    );
    await context.close();
  }
} finally {
  await harness.close();
}
