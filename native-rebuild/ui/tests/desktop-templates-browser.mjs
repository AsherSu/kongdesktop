import {
  createBrowserHarness,
  createFixturePage,
  viewports,
} from './component-settings-browser.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { defaultTemplateCover } from '../cover-image.js';
import { validHostMessage } from '../bridge.js';

const asset = (file) => readFile(new URL('../assets/island-preview/forest.jpg', import.meta.url));
const items = await Promise.all(
  JSON.parse(await readFile(new URL('./desktop-catalog.fixture.json', import.meta.url)))
    .slice(0, 3)
    .map(async (product) => {
      const { id, name, art, material } = product;
      const tile = (kind, width) => ({
        kind,
        index: 0,
        enabled: true,
        locked: false,
        width,
        height: 190,
        material,
        ...product[kind],
      });
      const details = {
        screens: [{ id: '1', primary: true, w: 1920, h: 1080, x: 0, y: 0, dpi: 96 }],
        wallpapers: [
          {
            id: art,
            title: name,
            display: '1',
            fit: 'cover',
            volume: 0,
            paused: false,
            width: 2560,
            height: 1440,
            source: 'local',
            kind: 'image',
            thumbnail: (await asset(art + '.jpg')).toString('base64'),
          },
        ],
        components: [
          tile('calendar', 190),
          { ...tile('clock', 190), material: 2, color: 0xffffff, alpha: 255 },
          {
            kind: 'island',
            index: 0,
            width: 260,
            height: 48,
            placed: false,
            enabled: true,
            hoverDelayMs: product.delay,
            expandedLayout: product.island.join(','),
          },
          tile('today', 400),
        ],
      };
      return { id, name, details, todos: false, count: 0 };
    }),
);
const harness = await createBrowserHarness('build-artifacts/desktop-detail');
try {
  for (const viewport of viewports) {
    const { page, context, output, report } = await createFixturePage(harness, viewport, {
      templates: true,
    });
    await page.emulateMedia({
      colorScheme: viewport.width === 680 ? 'light' : 'dark',
      reducedMotion: 'reduce',
    });
    const receive = async (list) => {
      const message = {
        type: 'desktop-templates',
        version: 1,
        items: list,
        notice: '',
        reopen: false,
        undo: false,
      };
      assert.ok(validHostMessage(message));
      await page.evaluate((m) => componentFixture.receive(m), message);
    };
    const commands = () =>
      page.evaluate(() => componentFixture.commands.filter((c) => c.scope === 'desktop-templates'));
    const shot = (name) =>
      page.screenshot({ path: `${output}/${name}-${viewport.width}.png`, animations: 'disabled' });
    await receive(items);
    const card = page.locator('.template-card').first();
    await card.waitFor();
    // The native wallpaper library can arrive after the template list on startup.
    await page.evaluate(() => {
      const { received, receive } = window.componentFixture;
      const wallpaper = received.find((message) => message.type === 'wallpaper-state');
      receive({
        ...wallpaper,
        revision: wallpaper.revision + 1,
        library: [
          {
            id: 'local-1',
            title: 'Hills',
            kind: 'video',
            bytes: 1024,
            thumbnail: '',
            url: '',
            missing: false,
          },
        ],
      });
    });
    const gridIds = () =>
      page
        .locator('.kd-my-templates .template-card,.wallpaper-grid .wallpaper-card')
        .evaluateAll((cards) =>
          cards.map(
            ({ dataset }) => dataset.templateId || dataset.wallpaperId || dataset.wallpaperAction,
          ),
        );
    const firstVisit = await gridIds();
    assert.deepEqual(
      firstVisit,
      items.map((item) => item.id),
    );
    assert.equal(await page.locator('.wallpaper-import-card').count(), 0);
    await page.click('.desktop-design-tabs [data-view="wallpaperLibrary"]');
    assert.deepEqual(await gridIds(), ['import', 'local-1']);
    await page.click('.desktop-design-tabs [data-view="wallpaperLocal"]');
    assert.deepEqual(await gridIds(), firstVisit);
    await page.evaluate(() =>
      Promise.all([...document.querySelectorAll('.template-card img')].map((i) => i.decode())),
    );
    assert.equal(
      await card.locator('img').getAttribute('src'),
      defaultTemplateCover,
      'wallpapers are not covers',
    );
    const saveButton = page.locator('[data-template-action=save]');
    const form = page.locator('.template-save');
    const dialog = page.locator('.template-detail');
    const count = (await commands()).length;
    await card.click();
    assert.equal(
      await dialog.locator('.template-cover img').getAttribute('src'),
      defaultTemplateCover,
    );
    assert.equal(await dialog.locator('.template-parameters details').count(), 4);
    assert.equal(
      await dialog
        .locator(
          'input,textarea,select,[contenteditable],[data-piece],[data-param],[data-save-copy]',
        )
        .count(),
      0,
    );
    assert.match(await dialog.innerText(), /仅查看/);
    assert.equal(await dialog.locator('.template-displays,[data-component-index]').count(), 0);
    await dialog.locator('.template-parameters summary').nth(2).click();
    assert.match(
      await dialog.locator('.template-parameters details').nth(2).innerText(),
      /灵动岛[\s\S]*300 ms/,
    );
    await page.evaluate(() => {
      const { received, receive } = window.componentFixture;
      const wallpaper = received.findLast((message) => message.type === 'wallpaper-state');
      receive({ ...wallpaper, revision: wallpaper.revision + 1, library: [] });
    });
    assert.equal(
      await dialog.locator('.template-parameters details[open] summary:focus').count(),
      1,
    );
    assert.equal(
      await dialog.locator('.template-cover img').getAttribute('src'),
      defaultTemplateCover,
    );
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await card.evaluate((el) => el === document.activeElement), true);
    assert.equal((await commands()).length, count, 'viewing and closing are local');
    await saveButton.click();
    assert.doesNotMatch(await form.innerText(), /上传/);
    const choose = form.getByRole('button', { name: '添加封面', exact: true });
    const input = form.locator('input[type=file]'),
      image = form.locator('img');
    const title = form.locator('input[name=title]'),
      tasks = form.locator('input[name=todos]');
    const submit = form.locator('[type=submit]');
    await title.fill('  山海之间  ');
    assert.equal(await image.getAttribute('src'), defaultTemplateCover);
    await shot('save');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), choose.click()]);
    const jpg = {
      name: 'private-cover.jpg',
      mimeType: 'image/jpeg',
      buffer: await asset('coast.jpg'),
    };
    await picker.setFiles(jpg);
    await form.getByRole('button', { name: '更换封面' }).waitFor();
    await image.evaluate((img) => img.decode());
    const cover = await image.getAttribute('src');
    assert.match(cover, /^data:image\/webp;base64,/);
    assert.ok(cover.length > 8192);
    assert.deepEqual(
      await image.evaluate((img) => [img.naturalWidth, img.naturalHeight]),
      [720, 405],
    );
    await tasks.check();
    await receive(items);
    assert.equal(await image.getAttribute('src'), cover);
    assert.equal(await title.inputValue(), '  山海之间  ');
    assert.ok(await tasks.isChecked());
    await input.setInputFiles({
      name: 'broken.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not an image'),
    });
    await form.getByText(/无法读取封面/).waitFor();
    assert.equal(
      await image.getAttribute('src'),
      cover,
      'failed replacement preserves the old preview',
    );
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 90;
      canvas.height = 200;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 90, 200);
      ctx.fillStyle = 'blue';
      ctx.fillRect(0, 68, 90, 64);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await input.setInputFiles({
      name: 'portrait.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    });
    await page.waitForFunction(
      (old) => document.querySelector('.template-cover-field img').src !== old,
      cover,
    );
    const portrait = await image.getAttribute('src');
    assert.match(portrait, /^data:image\/webp;base64,/);
    assert.ok(
      await image.evaluate(async (img) => {
        await img.decode();
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, 160, 90);
        return [0, 45, 89].every((y) => {
          const [red, , blue] = ctx.getImageData(80, y, 1, 1).data;
          return red < 10 && blue > 245;
        });
      }),
      'the center crop should contain only the blue band',
    );
    await input.setInputFiles({
      name: 'coast.webp',
      mimeType: 'image/webp',
      buffer: Buffer.from(cover.split(',')[1], 'base64'),
    });
    await page.waitForFunction(
      (old) => document.querySelector('.template-cover-field img').src !== old,
      portrait,
    );
    await image.evaluate((img) => img.decode());
    assert.equal(await form.locator('[role=status]').innerText(), '');
    await form.locator('[data-clear-cover]').click();
    assert.equal(await image.getAttribute('src'), defaultTemplateCover);
    assert.ok(await choose.isVisible());
    await form.getByRole('button', { name: '取消' }).click();
    await form.waitFor({ state: 'detached' });
    assert.equal((await commands()).length, count);
    // Hold the decode until a new draft is open. The old selection must not
    // trigger a save, or be used as the next draft's cover.
    await page.evaluate(() => {
      const decode = window.createImageBitmap;
      window.createImageBitmap = async (file) => {
        window.createImageBitmap = decode;
        await new Promise((resolve) => {
          window.resumeCoverDecode = resolve;
        });
        const result = await decode(file);
        window.coverDecoded = true;
        return result;
      };
    });
    await saveButton.click();
    await title.fill('取消保存');
    await input.setInputFiles(jpg);
    await form.getByText('正在读取封面…').waitFor();
    assert.ok(await submit.isDisabled());
    await title.press('Enter');
    await form.getByRole('button', { name: '取消' }).click();
    await form.waitFor({ state: 'detached' });
    await saveButton.click();
    await page.evaluate(() => window.resumeCoverDecode());
    await page.waitForFunction(() => window.coverDecoded);
    assert.equal((await commands()).length, count);
    assert.equal(await image.getAttribute('src'), defaultTemplateCover);
    assert.equal(await title.inputValue(), '');
    assert.equal(await tasks.isChecked(), false);
    await title.fill('  晨间桌面  ');
    await submit.click();
    assert.deepEqual((await commands()).at(-1), {
      scope: 'desktop-templates',
      version: 1,
      action: 'save',
      name: '晨间桌面',
      todos: false,
    });
    await receive(items);
    await saveButton.click();
    await title.fill('  山海之间  ');
    await input.setInputFiles(jpg);
    await form.locator('[data-clear-cover]').waitFor();
    await image.evaluate((img) => img.decode());
    assert.ok(await form.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await shot('custom');
    await submit.click();
    const sent = (await commands()).at(-1);
    assert.deepEqual(sent, {
      scope: 'desktop-templates',
      version: 1,
      action: 'save',
      name: '山海之间',
      todos: false,
      cover,
    });
    const saved = {
      ...items[0],
      cover,
      name: sent.name,
      details: {
        ...items[0].details,
        plugins: [
          {
            pluginId: 'dev.weather',
            name: '窗边天气',
            packageName: '天气',
            slot: '',
            number: 1,
            order: 1,
            x: 248,
            y: 320,
            width: 320,
            height: 152,
            placed: true,
          },
          {
            pluginId: 'dev.cpu',
            name: '',
            packageName: 'CPU',
            slot: 'dock.item@1',
            number: 1,
            order: 2,
          },
        ],
      },
    };
    await receive([saved, items[1]]);
    await card.locator('img').evaluate((img) => img.decode());
    assert.equal(await card.locator('img').getAttribute('src'), cover);
    await shot('grid');
    await card.click();
    const actual = dialog.locator('.template-cover img');
    await actual.evaluate((img) => img.decode());
    assert.equal(await actual.getAttribute('src'), cover);
    assert.match(await dialog.innerText(), /日历[\s\S]*月历卡片/);
    assert.ok(
      await dialog.evaluate(
        (d) => d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight,
      ),
    );
    await shot('detail');
    await dialog.locator('.template-parameters summary').last().click();
    assert.match(await dialog.innerText(), /插件与位置 · 2[\s\S]*X 248 · Y 320 px[\s\S]*Dock · 2/);
    await shot('plugin-positions');
    await dialog.locator('.template-parameters summary').nth(1).click();
    assert.match(await dialog.innerText(), /数字卡片[\s\S]*磨砂玻璃/);
    assert.equal((await commands()).length, count + 2);
    await dialog.locator('header button').click();
    await dialog.waitFor({ state: 'detached' });
    await receive([{ ...saved, cover: 'data:image/webp;base64,UklGRg==' }]);
    await card.locator(`img[src="${defaultTemplateCover}"]`).waitFor();
    await card.click();
    await dialog.locator(`.template-cover img[src="${defaultTemplateCover}"]`).waitFor();
    await dialog.locator('[data-template-action=apply]').click();
    assert.deepEqual((await commands()).at(-1), {
      scope: 'desktop-templates',
      version: 1,
      action: 'apply',
      id: saved.id,
    });
    assert.equal((await commands()).length, count + 3);
    assert.deepEqual(report.remoteRequests, []);
    assert.deepEqual(report.httpErrors, []);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.consoleErrors, []);
    console.log(viewport, 'passed');
    await context.close();
  }
} finally {
  await harness.close();
}
