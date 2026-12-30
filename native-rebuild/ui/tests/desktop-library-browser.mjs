import assert from 'node:assert/strict';
import {
  createBrowserHarness,
  createFixturePage,
  viewports,
} from './component-settings-browser.mjs';

const ids = ['58a47053-050d-47ba-b4a4-bfc80e20541a', '73ca47a3-5345-4ac0-9a5f-6daa4f000100'];
const items = ids.map((id, i) => ({
  id,
  name: i ? '山间工作台' : '长名称桌面 <img src=x> & 日常工作',
  todos: false,
  count: 0,
  details: {
    screens: [{ id: '1', primary: true, x: 0, y: 0, w: 1920, h: 1080, dpi: 96 }],
    wallpapers: [],
    components: [
      { kind: 'clock', index: 0, enabled: true, x: 720, y: 120, width: 190, height: 190 },
    ],
  },
}));
const harness = await createBrowserHarness('build-artifacts/desktop-redesign/desktop-library');
try {
  for (const viewport of viewports) {
    const { page, context, output, report } = await createFixturePage(harness, viewport, {
      templates: true,
    });
    const receive = async (items, activeId) =>
      page.evaluate(
        ({ items, activeId }) =>
          componentFixture.receive({
            version: 1,
            type: 'desktop-templates',
            items,
            activeId,
            notice: '',
            undo: false,
            reopen: false,
          }),
        { items, activeId },
      );
    await page.emulateMedia({ colorScheme: viewport.width === 680 ? 'light' : 'dark' });
    assert.equal(
      await page.locator('.kd-navigation [data-kongdesktop-motion-indicator]').evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.background = 'var(--kd-selected)';
        el.parentElement.append(probe);
        const matches =
          getComputedStyle(el).backgroundColor === getComputedStyle(probe).backgroundColor;
        probe.remove();
        return matches;
      }),
      true,
      'navigation selection follows the active theme',
    );
    await receive(items, ids[1]);
    assert.deepEqual(await page.locator('.module-tab').allTextContents(), ['本地', '插件中心']);
    const tabs = page.locator('.desktop-design-tabs [role=tab]');
    for (const [index, key] of [
      [0, 'ArrowRight'],
      [1, 'ArrowRight'],
      [2, 'Home'],
    ]) {
      assert.equal(await page.locator('[data-view=store]').count(), 0);
      assert.deepEqual(await tabs.allTextContents(), ['桌面模板', '桌面壁纸', '桌面组件']);
      assert.equal(await tabs.nth(index).getAttribute('aria-selected'), 'true');
      assert.equal(await page.locator('.module-tab.active').textContent(), '本地');
      assert.ok(
        await page
          .locator(['.template-card', '.wallpaper-import-card', '.CardGrid'][index])
          .first()
          .isVisible(),
      );
      await tabs.nth(index).press(key);
    }
    assert.ok(await tabs.first().evaluate((el) => el === document.activeElement));
    const entry = (id) => page.locator(`[data-template-entry="${id}"]`);
    const remove = (id) => entry(id).locator('[data-template-action=delete]');
    const commands = () =>
      page.evaluate(() => componentFixture.commands.filter((c) => c.scope === 'desktop-templates'));
    assert.equal(await page.locator('.kd-current').count(), 0);
    assert.equal(await page.locator('.template-card').count(), 2);
    assert.equal(await page.locator('.kd-template-active').count(), 1);
    assert.equal(await entry(ids[1]).locator('.kd-template-active').textContent(), '正在使用');
    assert.equal(await entry(ids[0]).locator('.kd-template-active').count(), 0);
    await page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
    const geometry = await entry(ids[1]).evaluate((element) => {
      const preview = element.querySelector('.template-layout').getBoundingClientRect();
      const badge = element.querySelector('.kd-template-active').getBoundingClientRect();
      const button = element.querySelector('.kd-template-delete').getBoundingClientRect();
      const title = element.querySelector('strong').getBoundingClientRect();
      return {
        top: badge.top - preview.top,
        right: preview.right - badge.right,
        separated: button.left >= title.right,
        width: button.width,
        height: button.height,
      };
    });
    assert.ok(Math.abs(geometry.top - 10) < 1 && Math.abs(geometry.right - 10) < 1);
    assert.ok(geometry.separated && geometry.width >= 32 && geometry.height >= 32);
    assert.equal(
      await page.locator('.kd-home').evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
    );
    await page.screenshot({ path: `${output}/${viewport.width}-library.png` });
    const count = (await commands()).length;
    await remove(ids[0]).click();
    const confirmation = page.locator('[data-template-delete-dialog]');
    assert.equal(
      await page.locator('.kd-studio[open]').count(),
      0,
      'delete never opens the editor',
    );
    assert.equal(await confirmation.locator('.template-delete-name').textContent(), items[0].name);
    assert.equal(await confirmation.locator('.template-delete-name img').count(), 0);
    assert.equal(
      await confirmation.locator('[autofocus]').evaluate((el) => el === document.activeElement),
      true,
    );
    await page.keyboard.press('Escape');
    await confirmation.waitFor({ state: 'detached' });
    assert.equal((await commands()).length, count, 'Escape never sends deletion');
    assert.equal(await remove(ids[0]).evaluate((el) => el === document.activeElement), true);
    await remove(ids[0]).click();
    await confirmation.locator('[type=button]').click();
    await confirmation.waitFor({ state: 'detached' });
    assert.equal((await commands()).length, count, 'cancel never sends deletion');
    await remove(ids[0]).click();
    await confirmation.locator('[type=submit]').click();
    assert.deepEqual((await commands()).at(-1), {
      version: 1,
      scope: 'desktop-templates',
      action: 'delete',
      id: ids[0],
    });
    await receive([items[1]], ids[1]);
    assert.equal(await page.locator('.template-card').count(), 1);
    assert.equal(await page.locator('.kd-template-active').count(), 1);
    await remove(ids[1]).click();
    assert.match(
      await confirmation.locator('#template-delete-description').textContent(),
      /此模板正在使用/,
    );
    await page.screenshot({ path: `${output}/${viewport.width}-delete.png` });
    await confirmation.locator('[type=submit]').click();
    await receive([], '');
    assert.equal(await page.locator('.template-card').count(), 0);
    assert.equal(await page.locator('.kd-template-active').count(), 0);
    assert.equal(await page.locator('.kd-empty').count(), 1);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.consoleErrors, []);
    assert.deepEqual(report.httpErrors, []);
    console.log(
      `${viewport.width}px desktop library badge, geometry, delete/cancel, focus and empty state passed`,
    );
    await context.close();
  }
} finally {
  await harness.close();
}
