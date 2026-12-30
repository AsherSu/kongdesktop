import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validHostMessage } from '../bridge.js';
import { createBrowserHarness, createDiscoverFixturePage } from './component-settings-browser.mjs';

// The native 1080x720-DIP window renders at 1296x864 CSS pixels. The smaller
// canvases cover the zoom floor on unusually small or heavily scaled displays.
const viewports = [
  { width: 1296, height: 864 },
  { width: 1294, height: 864 },
  { width: 1080, height: 720 },
  { width: 984, height: 656 },
  { width: 912, height: 608 },
  { width: 768, height: 512 },
];
const catalog = JSON.parse(
  await readFile(new URL('./desktop-catalog.fixture.json', import.meta.url)),
);
const images = new Map(
  await Promise.all(
    catalog.map(async ({ art }) => [
      `https://kongdesktop-wallpaper.local/${art}.jpg`,
      await readFile(new URL(`../assets/island-preview/forest.jpg`, import.meta.url)),
    ]),
  ),
);
const papers = catalog.map(({ art, name }) => {
  const url = `https://kongdesktop-wallpaper.local/${art}.jpg`;
  return {
    id: art,
    title: name,
    kind: 'image',
    url,
    thumbnail: url,
    width: 2560,
    height: 1440,
    bytes: images.get(url).length,
  };
});
const wallpaperState = {
  version: 1,
  type: 'wallpaper-state',
  revision: 2,
  status: 'idle',
  error: '',
  loadStatus: 'loaded',
  playerAvailable: true,
  catalogStatus: 'ready',
  catalogError: '',
  likedIds: [],
  pauseFullscreen: false,
  catalog: papers.map((paper) => ({ ...paper, id: `official-${paper.id}`, libraryId: '' })),
  library: papers.slice(0, 3).map((paper) => ({ ...paper, missing: false })),
  displays: [
    {
      id: '1',
      name: '主显示器',
      width: 1920,
      height: 1080,
      primary: true,
      wallpaperId: '',
      state: 'stopped',
      autoPaused: false,
      fit: 'cover',
      volume: 0,
      error: '',
    },
  ],
  download: { id: '', status: 'idle', received: 0, total: 0, error: '' },
};
assert.ok(validHostMessage(wallpaperState));
const items = catalog.slice(0, 3).map((product, index) => ({
  id: product.id,
  name: product.name,
  todos: false,
  count: 0,
  details: {
    screens: [{ id: '1', primary: true, x: 0, y: 0, w: 1920, h: 1080, dpi: 96 }],
    wallpapers: [
      {
        id: product.art,
        title: product.name,
        display: '1',
        fit: 'cover',
        volume: 0,
        paused: false,
        source: 'local',
        kind: 'image',
        width: 2560,
        height: 1440,
        thumbnail: images.get(papers[index].url).toString('base64'),
      },
    ],
    components: [
      {
        kind: 'clock',
        index: 0,
        enabled: true,
        locked: false,
        x: 84,
        y: 124,
        width: 190,
        height: 190,
        material: 2,
        color: 0xffffff,
        alpha: 255,
        style: 'digitalCard',
      },
      {
        kind: 'calendar',
        index: 0,
        enabled: true,
        locked: false,
        x: 294,
        y: 124,
        width: 190,
        height: 190,
        material: 2,
        theme: 'grid',
      },
      {
        kind: 'island',
        index: 0,
        enabled: true,
        placed: false,
        width: 260,
        height: 48,
        hoverDelayMs: 300,
        expandedLayout: 'calendar-weather,todos',
      },
    ],
  },
}));
const harness = await createBrowserHarness('build-artifacts/desktop-redesign/window-aspect');
const finish = (page) =>
  page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
async function checkLayout(fixture, name) {
  await finish(fixture.page);
  const layout = await fixture.page.evaluate(() => {
    const rect = (element) => {
      const r = element.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };
    const visible = (element) => {
      const style = getComputedStyle(element),
        r = element.getBoundingClientRect();
      return (
        r.width > 0 && r.height > 0 && style.visibility !== 'hidden' && style.display !== 'none'
      );
    };
    const boxes = [
      ...document.querySelectorAll(
        '#app,#content,.ModuleToolbar,.store-content,.publish-content,.CardGrid,.wallpaper-grid,.kd-desktop-body,' +
          'dialog[open],.kd-workspace,.kd-inspector,.kd-stage,.settings-body,.application-settings__content',
      ),
    ]
      .filter(visible)
      .map((element) => ({
        name: element.className || element.id,
        ...rect(element),
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
    const navigation = document.querySelector('.kd-navigation');
    const controls = document.querySelector('.kongdesktop-titlebar__controls');
    return {
      width: innerWidth,
      height: innerHeight,
      documentWidth: document.documentElement.scrollWidth,
      boxes,
      navigation: navigation && visible(navigation) ? rect(navigation) : null,
      controls: controls && visible(controls) ? rect(controls) : null,
    };
  });
  fixture.report.layouts.push({ name, ...layout });
  assert.ok(layout.documentWidth <= layout.width + 1, `${name} document horizontal overflow`);
  for (const box of layout.boxes) {
    assert.ok(
      box.left >= -1 && box.right <= layout.width + 1,
      `${name} ${box.name} leaves the viewport`,
    );
    assert.ok(box.scrollWidth <= box.clientWidth + 1, `${name} ${box.name} horizontal overflow`);
  }
  if (layout.navigation && layout.controls)
    assert.ok(
      layout.navigation.right <= layout.controls.left + 1,
      `${name} navigation overlaps window controls`,
    );
}
async function checkRatio(page, selector, ratio) {
  const ratios = await page.locator(selector).evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width / rect.height;
    }),
  );
  assert.ok(ratios.length, `missing preview ${selector}`);
  for (const value of ratios)
    assert.ok(
      Math.abs(value - ratio) < 0.015,
      `${selector} aspect ratio ${value} should be ${ratio}`,
    );
}
async function checkImages(page, selector) {
  const images = page.locator(selector);
  await images.first().waitFor({ state: 'visible' });
  await images.evaluateAll((nodes) => Promise.all(nodes.map((node) => node.decode())));
  assert.ok(
    await images.evaluateAll((nodes) =>
      nodes.every(
        (node) => node.complete && node.naturalWidth > 0 && node.getBoundingClientRect().height > 0,
      ),
    ),
    `failed to display ${selector}`,
  );
}
try {
  for (const viewport of viewports)
    for (const colorScheme of ['dark', 'light']) {
      const fixture = await createDiscoverFixturePage(harness, viewport);
      const { page, context, output, report } = fixture;
      report.colorScheme = colorScheme;
      await page.evaluate(
        (products) => componentFixture.setCatalog('templates', [{ products }]),
        catalog,
      );
      await page.route('https://kongdesktop-wallpaper.local/**', (route) =>
        route.fulfill({
          contentType: 'image/jpeg',
          body: images.get(route.request().url()),
        }),
      );
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme });
      await page
        .locator(`html[data-ui-theme="${colorScheme === 'dark' ? 'dark-violet' : 'light-blue'}"]`)
        .waitFor();
      await page.evaluate((state) => componentFixture.receive(state), wallpaperState);
      await page.evaluate(
        (items) =>
          componentFixture.receive({
            version: 1,
            type: 'desktop-templates',
            items,
            activeId: items[0].id,
            notice: '',
            undo: false,
            reopen: false,
          }),
        items,
      );
      const shot = async (name) => {
        await checkLayout(fixture, name);
        if (viewport.width === 1296 || viewport.width === 912)
          await page.screenshot({
            path: `${output}/${viewport.width}-${name}-${colorScheme}.png`,
            animations: 'disabled',
          });
      };
      await shot('my-desktop');
      assert.equal(await page.locator('.kd-template-active').count(), 1);
      await checkRatio(page, '.template-layout', 16 / 9);
      await page.locator('.template-card').first().click();
      await shot('template-details');
      await checkRatio(page, '.template-detail .template-cover', 16 / 9);
      assert.equal(
        await page
          .locator('.template-detail :is(input,select,textarea,[data-param],[data-save-copy])')
          .count(),
        0,
      );
      assert.equal(await page.locator('.template-parameters details').count(), 3);
      assert.match(
        await page.locator('.template-parameters details[open]').innerText(),
        /磨砂玻璃/,
      );
      assert.equal(await page.locator('.template-displays').count(), 0);
      await page.locator('.template-parameters summary').nth(2).click();
      assert.match(await page.locator('.template-parameters details').nth(2).innerText(), /300 ms/);
      assert.ok(
        await page
          .locator('.template-detail-body')
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await page.keyboard.press('Escape');
      await page.locator('.template-detail[open]').waitFor({ state: 'detached' });
      await page.click('.desktop-design-tabs [data-view=wallpaperLibrary]');
      const localCards = page.locator('[data-wallpaper-source=local]');
      assert.equal(await localCards.count(), wallpaperState.library.length);
      assert.equal(
        await localCards.locator('[data-wallpaper-poster-fallback]').count(),
        wallpaperState.library.length,
      );
      assert.equal(
        await localCards.locator('img[data-wallpaper-preview]').count(),
        wallpaperState.library.length,
      );
      await checkImages(page, '[data-wallpaper-source=local] img[data-wallpaper-preview]');
      await checkRatio(page, '.wallpaper-card[data-wallpaper-source=local]', 16 / 9);
      await shot('design-wallpapers');
      await page.click('.desktop-design-tabs [data-view=desktopBeauty]');
      await shot('design-components');
      await page.locator('[data-open=icons]').click();
      assert.ok(await page.locator('[data-settings-scope=icons]').isVisible());
      await shot('component-settings');
      await page.click('[data-action=back]');
      await page.click('.module-tab[data-view=store]');
      await checkImages(page, '.store-card .store-preview img');
      await shot('store-templates');
      await checkRatio(page, '.store-preview', 16 / 9);
      await page.locator('.store-card').first().click();
      await shot('store-template-details');
      await checkRatio(page, '.template-detail .template-cover', 16 / 9);
      assert.equal(await page.locator('.template-parameters details').count(), 3);
      assert.equal(
        await page
          .locator(
            '.template-detail :is(.template-displays,input,select,textarea,[data-param],[data-save-copy])',
          )
          .count(),
        0,
      );
      await page.keyboard.press('Escape');
      await page.locator('.template-detail[open]').waitFor({ state: 'detached' });
      await page.click('#shop-wallpapers');
      await page.click('[data-wallpaper-select-trigger]');
      await page.click('[data-wallpaper-option][data-value=image]');
      await checkImages(page, '[data-wallpaper-source=official] img[data-wallpaper-preview]');
      await checkRatio(page, '.wallpaper-card[data-wallpaper-source=official]', 16 / 9);
      await shot('store-wallpapers');
      assert.equal(await page.locator('#shop-widgets').count(), 0);
      await page.evaluate(() => componentFixture.signIn());
      await page.click('.kongdesktop-titlebar__login');
      await page.click('[data-account-menu-action=creator]');
      await page.click('[data-pub=return]');
      assert.equal(await page.locator('#publish-widget').count(), 0);
      await shot('publish');
      await page.locator('.publish-content [type=submit]').scrollIntoViewIfNeeded();
      assert.ok(await page.locator('.publish-content [type=submit]').isVisible());
      await page.click('[data-titlebar-settings]');
      await shot('application-settings');
      assert.deepEqual(report.errors, []);
      assert.deepEqual(report.consoleErrors, []);
      assert.deepEqual(report.httpErrors, []);
      console.log(
        `${viewport.width}x${viewport.height} ${colorScheme} manager pages, editors, scroll access and preview ratios passed`,
      );
      await context.close();
    }
} finally {
  await harness.close();
}
