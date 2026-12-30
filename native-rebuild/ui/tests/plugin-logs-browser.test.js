import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createBrowserHarness, createFixturePage } from './component-settings-browser.mjs';

test(
  'diagnostics streams bounded plugin events only while visible and follows the log cursor',
  {
    skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1',
    timeout: 60000,
  },
  async () => {
    const harness = await createBrowserHarness(
      fileURLToPath(new URL('../../../build-artifacts/plugin-logs/', import.meta.url)),
    );
    try {
      const { page, report } = await createFixturePage(harness, { width: 960, height: 720 });
      const click = (selector) =>
        page
          .locator(selector)
          .first()
          .evaluate((node) => node.click());
      const send = (payload) => page.evaluate((data) => componentFixture.receive(data), payload);
      const polls = () =>
        page.evaluate(() =>
          componentFixture.commands.filter((c) => c.action === 'logs').map((c) => c.after),
        );
      const rows = page.locator('[data-log-id]');
      const event = (id, code = 'started', level = 'info', dock = false) => ({
        id,
        time: Date.UTC(2026, 8, 30, 8, 0, id),
        pluginId: dock ? 'demo.dock' : 'demo.weather',
        instance: 1,
        slot: dock ? 'dock.item@1' : '',
        event: code,
        level,
        version: '1.2.0',
        subscriptions: code === 'ready' ? 32 : 0,
      });
      const logs = (...entries) => send({ type: 'plugin-logs', entries });
      await click('.kd-navigation [data-view=pluginCenter]');
      await page.clock.fastForward(2000);
      assert.deepEqual(await polls(), []);
      await click('[data-pc-tab=diagnostics]');
      await page.clock.fastForward(2000);
      assert.deepEqual(await polls(), []);
      assert.equal(await page.locator('.pc-log-toggle').getAttribute('aria-expanded'), 'false');
      await click('.pc-log-toggle');
      assert.deepEqual(await polls(), [0]);
      const snapshot = await page.evaluate(() =>
        componentFixture.received.find((m) => m.type === 'performance-state'),
      );
      const weather = {
        id: 'demo.weather',
        name: '晴空天气',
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
      snapshot.plugins = { items: [weather], selected: 0, failed: false };
      await send(snapshot);
      const instance = {
        instance: 1,
        pluginId: weather.id,
        name: '主屏天气',
        enabled: true,
        visible: true,
        subscriptions: 32,
      };
      await send({ type: 'plugin-inventory', instances: [instance] });
      await logs(
        event(1),
        event(2, 'ready'),
        event(3, 'timeout', 'error', true),
        event(4, 'recovered', 'warn', true),
      );
      await page.clock.fastForward(1000);
      assert.deepEqual(await polls(), [0, 4]);
      await logs(event(4));
      assert.equal(await rows.count(), 4);
      assert.match(await rows.nth(1).innerText(), /主屏天气 #1/);
      assert.match(await rows.nth(1).innerText(), /首帧已渲染|First frame/);
      await page.screenshot({ path: harness.output + '/diagnostics.png' });
      await click('[data-log-level=error]');
      assert.equal(await rows.count(), 1);
      await click('[data-log-level=all]');
      await page.locator('.pc-filters input').fill('主屏');
      assert.equal(await rows.count(), 2);
      await page.locator('.pc-filters input').fill('');
      await page.locator('.pc-filters select').evaluate((select) => {
        select.value = 'dock';
        select.onchange();
      });
      assert.equal(await rows.count(), 2);
      await page.locator('.pc-filters select').evaluate((select) => {
        select.value = 'all';
        select.onchange();
      });
      await click('[data-log-pause]');
      await logs(event(5));
      await page.clock.fastForward(3000);
      assert.equal(await rows.count(), 4);
      assert.deepEqual(await polls(), [0, 4]);
      await click('[data-log-pause]');
      assert.deepEqual(await polls(), [0, 4, 4]);
      await logs(event(5, '<img src=x>'));
      assert.equal(await rows.count(), 5);
      assert.equal(await rows.locator('img').count(), 0);
      await click('[data-log-clear]');
      await page.clock.fastForward(1000);
      assert.equal((await polls()).at(-1), 5);
      await logs(event(5), event(6));
      assert.equal(await rows.count(), 1);
      await logs(...Array.from({ length: 300 }, (_, i) => event(i + 7)));
      assert.equal(await rows.count(), 300);
      const body = page.locator('.pc-log-body');
      assert.ok(await body.evaluate((el) => el.scrollTop > 0));
      await body.evaluate((el) => (el.scrollTop = 200));
      await logs(event(307, 'invalid-frame', 'error'));
      assert.equal(await page.evaluate(() => componentFixture.commands.at(-1).action), 'inventory');
      await send({ type: 'plugin-inventory', instances: [{ ...instance, failed: true }] });
      assert.match(await page.locator('.pc-instance').innerText(), /运行异常|Error/);
      assert.ok(await body.evaluate((el) => el.scrollTop < 300));
      const stopsPolling = async (leave) => {
        const before = await polls();
        await leave();
        await page.clock.fastForward(3000);
        assert.deepEqual(await polls(), before);
      };
      await stopsPolling(() =>
        send({ version: 1, type: 'visibility', visible: false, generation: 1 }),
      );
      await send({ version: 1, type: 'visibility', visible: true, generation: 2 });
      assert.equal((await polls()).at(-1), 307);
      await stopsPolling(() => click('[data-pc-tab=instances]'));
      await click('[data-pc-tab=diagnostics]');
      await click('.pc-log-toggle');
      assert.deepEqual((await polls()).slice(-2), [307, 307]);
      await stopsPolling(() => click('.pc-log-toggle'));
      const second = { ...weather, id: 'demo.other', name: '日历' };
      snapshot.plugins.items.push(second);
      await send(snapshot);
      await send({
        type: 'plugin-inventory',
        instances: [
          instance,
          { ...instance, name: '日历', pluginId: second.id, subscriptions: 64 },
        ],
      });
      await page.screenshot({ path: harness.output + '/collapsed.png' });
      const open = (id) => click('[data-internal-logs="' + id + '"]');
      const internal = (pluginId, id, text, level = 'info') =>
        send({
          type: 'plugin-logs',
          pluginId,
          entries: [{ ...event(id, 'console', level), pluginId, text }],
        });
      const lastPoll = () =>
        page.evaluate(() => componentFixture.commands.findLast((c) => c.action === 'logs'));
      await open(weather.id);
      assert.deepEqual(await lastPoll(), {
        version: 1,
        scope: 'plugin-options',
        action: 'logs',
        pluginId: weather.id,
        after: 0,
      });
      assert.equal(await rows.count(), 0);
      await internal(weather.id, 8, '天气组件已加载');
      await internal(weather.id, 9, '等待天气数据', 'debug');
      await page.screenshot({ path: harness.output + '/internal.png' });
      await internal(weather.id, 10, '<img src=x>', 'warn');
      assert.equal(await rows.locator('img').count(), 0);
      assert.match(await rows.last().innerText(), /<img src=x>/);
      await click('[data-log-level=debug]');
      assert.equal(await rows.count(), 1);
      await open(second.id);
      assert.equal((await lastPoll()).pluginId, second.id);
      await internal(weather.id, 11, 'late message');
      await logs(event(308));
      assert.equal(await rows.count(), 0);
      await internal(second.id, 6, '日历已加载');
      assert.equal(await rows.count(), 1);
      assert.match(await rows.first().innerText(), /日历已加载/);
      await click('[data-log-clear]');
      await open(weather.id);
      assert.equal((await lastPoll()).after, 0);
      await open(second.id);
      assert.equal((await lastPoll()).after, 6);
      await page.locator('[data-log-source]').evaluate((node) => {
        node.value = '';
        node.dispatchEvent(new Event('change', { bubbles: true }));
      });
      assert.equal((await lastPoll()).pluginId, '');
      assert.equal((await lastPoll()).after, 5);
      await stopsPolling(() => click('.kd-navigation [data-view=wallpaperLocal]'));
      assert.deepEqual(report.errors, []);
    } finally {
      await harness.close();
    }
  },
);
