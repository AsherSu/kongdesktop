import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBrowserHarness, createDiscoverFixturePage } from './component-settings-browser.mjs';

const templates = JSON.parse(
  await readFile(new URL('./desktop-catalog.fixture.json', import.meta.url), 'utf8'),
);
const harness = await createBrowserHarness('build-artifacts/desktop-redesign/motion-b');
async function sample(page, action) {
  return page.evaluate(async (action) => {
    document.querySelector(action).click();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    return [...document.querySelectorAll('[data-page-motion]')].map((element) => {
      const animation = element.getAnimations().find((a) => a.effect.target === element);
      const frames = animation.effect.getKeyframes();
      const translate = (value) => (value.includes(' ') ? value : `${value} 0px`);
      return {
        kind: element.dataset.pageMotion,
        duration: animation.effect.getTiming().duration,
        from: translate(frames[0].translate),
        to: translate(frames.at(-1).translate),
        toolbar: !!element.closest('.ModuleToolbar,.desktop-design-tabs,.store-tabs,#titlebar'),
      };
    });
  }, action);
}
const finish = (page) => page.evaluate(() => document.getAnimations().forEach((a) => a.finish()));
try {
  for (const viewport of [
    { width: 1536, height: 864 },
    { width: 680, height: 864 },
  ]) {
    const { page, context, report, output } = await createDiscoverFixturePage(harness, viewport);
    await page.evaluate(
      (products) => componentFixture.setCatalog('templates', [{ products }]),
      templates,
    );
    await page.evaluate(
      (theme) => (document.documentElement.dataset.uiTheme = theme),
      viewport.width === 680 ? 'light-blue' : 'dark-violet',
    );
    let animations = await sample(page, '.desktop-design-tabs [data-view=wallpaperLibrary]');
    assert.ok(animations.length);
    assert.ok(
      animations.every(
        (a) => a.kind === 'category' && a.from === '10px 0px' && a.duration === 160 && !a.toolbar,
      ),
    );
    await finish(page);
    await page.evaluate(() => {
      const state = window.componentFixture.received.find(
        (message) => message.type === 'wallpaper-state',
      );
      window.componentFixture.receive({ ...state, revision: state.revision + 1 });
    });
    assert.equal(
      await page.locator('[data-page-motion]').count(),
      0,
      'background snapshots do not replay navigation',
    );
    animations = await sample(page, '.desktop-design-tabs [data-view=desktopBeauty]');
    assert.deepEqual(
      animations.map((a) => [a.kind, a.from, a.duration]),
      [['category', '10px 0px', 160]],
    );
    await finish(page);
    animations = await sample(page, '.desktop-design-tabs [data-view=wallpaperLibrary]');
    assert.equal(animations[0].from, '-10px 0px');
    await finish(page);
    await page.click('.desktop-design-tabs [data-view=desktopBeauty]');
    await finish(page);
    animations = await sample(page, '[data-open=icons]');
    assert.ok(
      animations.every((a) => a.kind === 'detail' && a.duration === 220 && a.from === '18px 0px'),
    );
    assert.ok(animations.length);
    await finish(page);
    animations = await sample(page, '[data-tab=details]');
    assert.deepEqual(
      animations.map((a) => [a.kind, a.duration]),
      [['settings', 140]],
    );
    await finish(page);
    assert.equal(await page.locator('.settings-side-nav').getAttribute('data-page-motion'), null);
    animations = await sample(page, '[data-action=back]');
    assert.ok(
      animations.length && animations.every((a) => a.kind === 'return' && a.from === '-18px 0px'),
    );
    await finish(page);
    assert.equal(
      await page.locator('[data-open=icons]').evaluate((el) => el === document.activeElement),
      true,
    );
    await page.click('[data-titlebar-settings]');
    await finish(page);
    animations = await sample(page, 'button[data-settings-section=about]');
    assert.deepEqual(
      animations.map((a) => [a.kind, a.duration]),
      [['settings', 140]],
    );
    await finish(page);
    await page.click('.module-tab[data-view=store]');
    await finish(page);
    animations = await sample(page, '#shop-wallpapers');
    assert.equal(animations[0].kind, 'category');
    assert.equal(animations[0].from, '10px 0px');
    await finish(page);
    animations = await sample(page, '#shop-catalog');
    assert.equal(animations[0].from, '-10px 0px');
    await finish(page);
    await page.locator('.store-card').first().click();
    assert.equal(await page.locator('dialog[open]').getAttribute('data-dialog-motion'), '');
    await finish(page);
    await page.locator('.template-parameters summary').last().click();
    assert.equal(await page.locator('[data-page-motion]').count(), 0);
    assert.match(await page.locator('.template-parameters').innerText(), /300 ms/);
    const closing = await page.evaluate(() => {
      document.querySelector('.template-detail header button').click();
      const dialog = document.querySelector('dialog[open]');
      return {
        inert: dialog.inert,
        closing: dialog.hasAttribute('data-dialog-closing'),
        duration: dialog
          .getAnimations()
          .find((a) => a.effect.target === dialog)
          .effect.getTiming().duration,
      };
    });
    assert.deepEqual(closing, { inert: true, closing: true, duration: 130 });
    await finish(page);
    await page.locator('.template-detail').waitFor({ state: 'detached' });
    const detail = await page.evaluate(() => {
      document.querySelector('.store-card').click();
      const dialog = document.querySelector('.template-detail[open]');
      const animation = dialog.getAnimations().find((a) => a.effect.target === dialog);
      return {
        duration: animation.effect.getTiming().duration,
        modal: dialog.matches(':modal'),
        closeFocused: dialog.querySelector('header button') === document.activeElement,
      };
    });
    assert.deepEqual(detail, { duration: 180, modal: true, closeFocused: true });
    await finish(page);
    await page.screenshot({
      path: `${output}/${viewport.width}-template.png`,
      animations: 'disabled',
    });
    await page.keyboard.press('Escape');
    await finish(page);
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await page.waitForFunction(() => !document.querySelector('#content').inert);
    assert.equal(await page.locator('#content').evaluate((el) => el.inert), false);
    // Interruptions go directly to the newest route without retaining pages.
    await page.evaluate(() => {
      for (const view of ['wallpaperLocal', 'pluginCenter', 'store'])
        document.querySelector(`.module-tab[data-view="${view}"]`).click();
    });
    assert.equal(await page.locator('.module-tab.active').getAttribute('data-view'), 'store');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('[data-page-motion]').count(), 0);
    animations = await sample(page, '.module-tab[data-view=wallpaperLocal]');
    assert.deepEqual(animations, []);
    await page.click('.desktop-design-tabs [data-view=desktopBeauty]');
    assert.equal(await page.locator('[data-page-motion]').count(), 0);
    await page.click('.module-tab[data-view=store]');
    await page.locator('.store-card').first().click();
    assert.equal(await page.locator('dialog[open]').evaluate((el) => el.getAnimations().length), 0);
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.consoleErrors, []);
    assert.deepEqual(report.httpErrors, []);
    console.log(
      `${viewport.width}px B motion, directions, focus, dialogs, rapid navigation and reduced motion passed`,
    );
    await context.close();
  }
} finally {
  await harness.close();
}
