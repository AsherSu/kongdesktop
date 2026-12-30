import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createBrowserHarness } from './component-settings-browser.mjs';

test(
  'two installed instances have independent settings in the manager',
  {
    skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1',
    timeout: 60000,
  },
  async () => {
    const schema = JSON.parse(
      await readFile(new URL('../../../kong-plugins/apple-weather/settings.json', import.meta.url)),
    );
    const harness = await createBrowserHarness(
      fileURLToPath(new URL('../../../build-artifacts/plugin30/', import.meta.url)),
    );
    try {
      const page = await harness.browser.newPage({ viewport: { width: 960, height: 720 } });
      await page.addInitScript((schema) => {
        const listeners = new Set();
        const emit = (data) => listeners.forEach((listener) => listener({ data }));
        const plugin = {
          id: 'dev.demo.apple-weather',
          name: '晴空 · 苹果风格天气',
          version: '1.2.0',
          weather: true,
          standalone: true,
          extension: false,
          configurable: true,
          slot: '',
          cpu: false,
          gpu: false,
          memory: false,
        };
        const initial = Object.fromEntries(
          schema.groups.flatMap((g) => g.fields.map((f) => [f.key, f.default])),
        );
        const instances = [1, 2].map((instance) => ({
          instance,
          instanceId: 'uuid-' + instance,
          pluginId: plugin.id,
          name: instance === 1 ? '主屏天气' : '副屏天气',
          enabled: true,
          visible: true,
          subscriptions: 32,
          revision: 1,
          values: { ...initial },
        }));
        window.chrome = {
          webview: {
            addEventListener: (_, fn) => listeners.add(fn),
            removeEventListener: (_, fn) => listeners.delete(fn),
            postMessage(request) {
              if (request === 'v1|ready')
                queueMicrotask(() => {
                  emit({
                    version: 1,
                    type: 'performance-state',
                    enabled: true,
                    running: true,
                    locked: false,
                    material: 'liquid-glass',
                    materialStatus: 'inactive',
                    loadStatus: 'loaded',
                    error: '',
                    width: 400,
                    height: 190,
                    result: 'applied',
                    saved: true,
                    style: '1',
                    color: '#ffffff',
                    instance: 1,
                    instances: 1,
                    plugins: { items: [plugin], selected: 0, failed: false },
                  });
                });
              if (request?.scope !== 'plugin-options') return;
              if (request.action === 'inventory')
                return queueMicrotask(() =>
                  emit(structuredClone({ type: 'plugin-inventory', instances })),
                );
              const item = instances.find((i) => i.instanceId === request.instanceId);
              if (item && request.action === 'rename') item.name = request.name;
              if (item && ['disable', 'enable'].includes(request.action))
                item.enabled = request.action === 'enable';
              if (request.action === 'preview' || request.action === 'cancel') return;
              if (
                item &&
                ['set', 'reset'].includes(request.action) &&
                request.revision === item.revision
              ) {
                item.values =
                  request.action === 'reset' && !request.key
                    ? { ...initial }
                    : {
                        ...item.values,
                        [request.key]:
                          request.action === 'reset' ? initial[request.key] : request.value,
                      };
                item.revision++;
              }
              queueMicrotask(() =>
                emit(
                  structuredClone({
                    type: 'plugin-options',
                    ok: true,
                    name: plugin.name,
                    id: plugin.id,
                    packageVersion: plugin.version,
                    schema,
                    managed: true,
                    instances,
                  }),
                ),
              );
            },
          },
        };
      }, schema);
      page.on('pageerror', (error) => console.error(error.message));
      await page.goto(harness.origin);
      await page.locator('.kd-navigation [data-view=pluginCenter]').click({ timeout: 5000 });
      const center = page.locator('.plugin-center');
      await center.locator('[data-pc-tab=instances]').click({ timeout: 3000 });
      await center.locator('.pc-instance').first().waitFor({ timeout: 3000 });
      assert.equal(await center.locator('.pc-instance').count(), 2);
      await center.locator('input').fill('副屏天气');
      assert.equal(await center.locator('.pc-instance').count(), 1);
      await center.locator('input').fill('');
      const chooseContainer = async (key) => {
        await center.locator('[data-settings-choice-trigger]').click({ timeout: 2500 });
        await page
          .locator('[data-settings-choice-value=' + key + ']')
          .last()
          .click({ timeout: 2500 });
      };
      await chooseContainer('dock');
      assert.equal(await center.locator('.pc-instance').count(), 0);
      await chooseContainer('all');
      await center.locator('[data-pc-tab=diagnostics]').click();
      assert.match(await center.innerText(), /天气|Weather/);
      await center.locator('[data-pc-tab=installed]').click();
      await page.screenshot({ path: harness.output + '/plugin-center.png' });
      await page.locator('[data-plugin-options]').first().click({ timeout: 10000 });
      const dialog = page.locator('dialog.plugin-options');
      const instance = dialog.locator('.po-instance select');
      const unit = dialog.locator('fieldset select');
      const action = (key) => dialog.locator('[data-option-action="' + key + '"]');
      await dialog.waitFor();
      for (const theme of ['light-blue', 'dark-violet']) {
        await page.evaluate((theme) => (document.documentElement.dataset.uiTheme = theme), theme);
        await page.screenshot({
          path: harness.output + '/plugin-options-' + theme + '.png',
          animations: 'disabled',
        });
        assert.equal(
          await dialog.evaluate((el) => getComputedStyle(el).colorScheme),
          theme === 'light-blue' ? 'light' : 'dark',
        );
      }
      for (const viewport of [
        { width: 800, height: 540 },
        { width: 396, height: 540 },
      ]) {
        await page.setViewportSize(viewport);
        assert.ok(
          await dialog.evaluate((el) => {
            const bounds = el.getBoundingClientRect();
            const body = el.querySelector('.po-body');
            return (
              bounds.top >= 0 &&
              bounds.bottom <= innerHeight &&
              body.scrollWidth === body.clientWidth &&
              el.scrollWidth === el.clientWidth &&
              el.querySelector('footer').getBoundingClientRect().bottom <= bounds.bottom
            );
          }),
        );
      }
      await page.setViewportSize({ width: 960, height: 720 });
      const range = dialog.locator('input[type=range]');
      await range.focus();
      await page.keyboard.press('ArrowLeft');
      assert.equal(await dialog.locator('[data-type=range] output').innerText(), '66');
      assert.ok(await range.evaluate((el) => document.activeElement === el));
      await dialog.locator('[data-type=range] .po-reset').click();
      assert.equal(await range.inputValue(), '68');
      const humidity = dialog.locator('input[type=checkbox]');
      await humidity.click();
      assert.equal(await humidity.isChecked(), false);
      await dialog.locator('[data-type=boolean] .po-reset').click();
      assert.equal(await humidity.isChecked(), true);
      await action('disable').click();
      assert.equal(await unit.count(), 0);
      await action('enable').click();
      await action('remove').click();
      assert.equal(await action('confirm-remove').count(), 1);
      await dialog.locator('.instance-tools button').first().click();
      await action('rename').click();
      await dialog.locator('.instance-tools input').fill('右侧天气');
      await dialog.locator('.instance-tools input').press('Enter');
      assert.match(await instance.innerText(), /右侧天气/);
      await unit.selectOption('f');
      assert.equal(await unit.inputValue(), 'f');
      await instance.selectOption('2');
      assert.equal(await unit.inputValue(), 'auto');
      await instance.selectOption('1');
      assert.equal(await unit.inputValue(), 'f');
      await dialog.screenshot({ path: harness.output + '/weather-settings.png' });
      await dialog.locator('footer [data-option-action=reset]').click();
      assert.equal(await unit.inputValue(), 'auto');
      await dialog.locator('input[type=text]').fill('副标题');
      await action('done').click();
      await dialog.waitFor({ state: 'detached', timeout: 2500 });
      await page.locator('[data-plugin-options]').first().click();
      assert.equal(await dialog.locator('input[type=text]').inputValue(), '副标题');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached', timeout: 2500 });
      const notification = JSON.parse(
        await readFile(
          new URL('../../../kong-plugins/island-reply/settings.json', import.meta.url),
        ),
      );
      await page.evaluate(async (schema) => {
        const { showOptions } = await import('/plugin-settings.js');
        const view = document.createElement('dialog');
        view.className = 'plugin-options';
        document.body.append(view);
        showOptions(
          view,
          {
            ok: true,
            name: 'Codex',
            slot: 'island.notification@1',
            schema,
            packageVersion: '1.0.0',
            instances: [{ instance: 1, revision: 4, values: { caption: 'Hello' } }],
          },
          1,
          (request) => {
            window.lastOption = request;
          },
        );
        view.showModal();
      }, notification);
      const caption = dialog.locator('input[type=text]');
      assert.equal(await caption.inputValue(), 'Hello');
      assert.equal(await dialog.locator('.po-instance select').count(), 0);
      await caption.fill('Ready');
      await caption.press('Tab');
      assert.deepEqual(await page.evaluate(() => window.lastOption), {
        action: 'set',
        instance: 1,
        revision: 4,
        packageVersion: '1.0.0',
        key: 'caption',
        value: 'Ready',
      });
      await page.evaluate(async () => {
        const { showOptions } = await import('/plugin-settings.js');
        const schema = {
          groups: [
            {
              title: 'Group',
              fields: [
                {
                  type: 'radio',
                  key: 'units',
                  label: 'Units',
                  default: 'c',
                  options: [
                    { value: 'c', label: 'Celsius' },
                    { value: 'f', label: 'Fahrenheit' },
                  ],
                },
              ],
            },
          ],
        };
        showOptions(
          document.querySelector('dialog.plugin-options'),
          {
            ok: true,
            name: 'Test',
            schema,
            packageVersion: '1',
            instances: [{ instance: 1, revision: 1, values: { units: 'c' } }],
          },
          1,
          (request) => {
            window.lastOption = request;
          },
        );
      });
      await dialog.locator('input[value=f]').check({ timeout: 2000 });
      assert.equal(await page.evaluate(() => window.lastOption.value), 'f');
      await dialog.locator('.plugin-radio-row button').click();
      assert.equal(await page.evaluate(() => window.lastOption.key), 'units');
      await dialog.locator('legend button').click();
      assert.equal(await page.evaluate(() => window.lastOption.group), 0);
    } finally {
      await harness.close();
    }
  },
);
