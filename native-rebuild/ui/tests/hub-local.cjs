const client = require('./mock-hub-parity.cjs');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const dir = path.resolve(process.argv[2] || 'build-artifacts/hub-client');
const out = path.join(dir, 'local-screens');
fs.mkdirSync(out, { recursive: true });
async function run() {
  const instance = await client(dir, true);
  const p = instance.page;
  const errors = [];
  const act = (id) =>
    p
      .locator('[data-act="' + id + '"]')
      .first()
      .click();
  p.setDefaultTimeout(5000);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.error(e.stack);
  });
  p.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text().slice(0, 200));
  });
  try {
    await p.waitForFunction(() => !!window.nativeLocal);
    await p.waitForTimeout(400);
    const ids = await p.evaluate(() => nativeLocal.ids().filter(isSystemComponent));
    console.log('native', ids);
    assert.equal(ids.length, 19);
    const shot = (key) => p.screenshot({ path: path.join(out, key + '.png') });
    await p.waitForSelector('[data-act="local:0"][aria-pressed="true"]');
    await p.waitForSelector('[data-list="saved"]');
    await shot('local');
    for (const id of ids) {
      await p.evaluate((id) => nativeLocal.open(id, true), id);
      await p.waitForSelector('.part-settings');
      assert.equal(await p.locator('[data-act^="uninstall:"]').count(), 0);
      await shot(id);
      const count = await p.locator('[data-act^="section:"]').count();
      for (let i = 1; i < count; i++) await act('section:' + i);
      await act('return');
      await p.waitForSelector('[data-act="stock:3"][aria-pressed="true"]');
      await p.waitForSelector('[data-act="pick:' + id + '"]');
      console.log(id, count);
    }
    await p.evaluate(() => nativeLocal.open('clock', true));
    await p.locator('[data-builtin=style]').selectOption('mond');
    await p.waitForFunction(() => document.querySelector('[data-builtin=style]')?.value === 'mond');
    await p.waitForTimeout(300);
    await act('return');
    await p.evaluate(() => nativeLocal.open('clock', true));
    assert.equal(await p.inputValue('[data-builtin=style]'), 'mond');
    await act('return');
    for (const i of [3, 1]) {
      await act('local:' + i);
      await shot('tab-' + i);
    }
    await p.locator('[data-act^="previewWall:"]').first().click();
    await p.waitForFunction(() => document.querySelector('#native-media img')?.naturalWidth > 0);
    await shot('wallpaper-detail');
    await act('close');
    await p.locator('[data-act^="deletePaper:"]').first().click();
    await p.locator('[data-act^="removePaper:"]').first().click();
    await p.waitForSelector('[data-act^="previewWall:"]', { state: 'detached' });
    await act('local:0');
    await act('save');
    await p.fill('#title', '本地验证模板');
    await act('store');
    await p.waitForSelector('[data-act^="load:"]');
    await p.locator('[data-act^="load:"]').first().click();
    await p.waitForSelector('[data-act^="applyTemplate:"]');
    assert.match(await p.textContent('dialog .asset-view'), /本地模板[\s\S]*模板资源/);
    await p.waitForSelector('dialog .component-specs .pager');
    await shot('template-detail');
    await act('close');
    await p.locator('[data-act^="deleteTemplate:"]').first().click();
    await p.locator('[data-act^="removeTemplate:"]').first().click();
    await p.waitForSelector('[data-act^="load:"]', { state: 'detached' });
    await act('local:2');
    await act('stock:3');
    assert.equal(await p.locator('.pager small').innerText(), '共 19 项');
    await p.fill('#local-query', '时钟');
    await act('pick:clock');
    await act('return');
    assert.equal(await p.inputValue('#local-query'), '时钟');
    await act('hub:settings');
    await p.locator('[data-page-index="2"]').click();
    assert.equal(await p.locator('#access-results .pager small').innerText(), '共 19 项');
    await testSelfCheck(p);
    await p.locator('[data-pref-action="back"]').click();
    await testExtensions(dir);
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error((await p.innerText('body')).slice(0, 480));
    throw e;
  } finally {
    await instance.close();
  }
}
async function testSelfCheck(p) {
  await p.evaluate(() => {
    window.checkReplies = [];
    chrome.webview.addEventListener('message', ({ data }) => {
      if (
        data?.type === 'diagnostic-report-state' &&
        data.action === 'self-check' &&
        data.status === 'done'
      )
        checkReplies.push(data.checks);
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => (window.copied = text) },
    });
  });
  await p.click('#preferences [data-page-index="3"]');
  const rows = p.locator('.check-row');
  await rows.first().waitFor({ timeout: 15000 });
  assert.equal(await p.textContent('.self-check h2'), '启动自检');
  const checks = await p.evaluate(() => checkReplies[0]);
  assert.deepEqual(
    checks.map((c) => c.id),
    ['runtime', 'wallpaper', 'helpers', 'gpu-decode', 'taskbar'],
  );
  assert.equal(await rows.count(), checks.length);
  await p.click('[data-pref-action=copy]');
  const report = await p.evaluate(() => window.copied);
  for (const [i, check] of checks.entries()) {
    const row = rows.nth(i);
    assert.equal(await row.getAttribute('data-check-status'), check.status);
    for (const text of [check.title, check.detail, check.fix].filter(Boolean)) {
      assert.ok((await row.textContent()).includes(text));
      assert.ok(report.includes(text));
    }
  }
  await p.screenshot({ path: path.join(out, 'self-check.png') });
  await p.click('[data-pref-action=recheck]');
  await p.waitForFunction(() => checkReplies.length === 2, null, { timeout: 15000 });
  await p.evaluate(() => {
    window.realCheck = nativeLocal.selfCheck;
    nativeLocal.selfCheck = async () => null;
  });
  await p.click('[data-pref-action=recheck]');
  assert.equal(await rows.count(), 0);
  assert.match(await p.textContent('.check-results'), /未能获取/);
  await p.evaluate(() => {
    nativeLocal.selfCheck = realCheck;
  });
  console.log('Native self-check results, report, refresh and failure passed');
}
// Verification mode blocks external packages. Check the WebView contract in
// the UI-only fixture without installing or running third-party plugin code.
async function testInstances(dir) {
  const instance = await client(dir, true);
  const p = instance.page;
  const act = (id) =>
    p
      .locator('[data-act="' + id + '"]')
      .first()
      .click();
  const count = (n) =>
    p.waitForFunction(
      (n) =>
        document.querySelector('[data-act="step:clock:1"]')?.parentNode.querySelector('b')
          .textContent ===
        n + ' / 16',
      n,
      { timeout: 6000 },
    );
  try {
    p.setDefaultTimeout(6000);
    await p.waitForFunction(() => !!window.nativeLocal);
    await act('local:2');
    await act('stock:3');
    await p.waitForSelector('[data-act="step:clock:1"]:enabled');
    if ((await p.getAttribute('[data-act="power:clock"]', 'aria-checked')) === 'false')
      await act('power:clock');
    await count(1);
    await act('step:clock:1');
    await count(2);
    await act('pick:clock');
    await act('slot:1');
    await p.waitForSelector('[data-act="slot:1"].active');
    const style = p.locator('[data-builtin=style]');
    const original = await style.inputValue();
    const next = await style.evaluate(
      (e) => Array.from(e.options).find((o) => o.value !== e.value).value,
    );
    await style.selectOption(next);
    await act('slot:0');
    await p.waitForSelector('[data-act="slot:0"].active');
    assert.equal(await style.inputValue(), original);
    await act('return');
    await act('step:clock:-1');
    await count(1);
    await act('step:clock:1');
    await count(2);
    await act('pick:clock');
    await act('slot:1');
    await p.waitForSelector('[data-act="slot:1"].active');
    assert.equal(await style.inputValue(), next);
    console.log('Native clock counter, selection and retained instance preferences passed');
  } finally {
    await instance.close();
  }
}
async function testExtensions(dir) {
  const clientOnly = await client(dir);
  const p = clientOnly.page;
  try {
    p.setDefaultTimeout(5000);
    await p.evaluate(async () => {
      const { attach } = await import('./hub/native-local.js');
      const host = new EventTarget();
      window.sent = [];
      host.postMessage = (m) => window.sent.push(m);
      const emit = (data) => host.dispatchEvent(new MessageEvent('message', { data }));
      attach(host);
      emit({ type: 'hub-native', version: 1 });
      window.testTemplate = (missing) =>
        emit({
          type: 'desktop-templates',
          version: 1,
          notice: '',
          undo: false,
          reopen: false,
          items: [
            {
              name: '测试模板',
              todos: false,
              count: 0,
              id: '11111111-2222-3333-4444-555555555555',
              details: {
                screens: [{ id: 'one', primary: true, x: 0, y: 0, w: 1920, h: 1080, dpi: 96 }],
                components: [
                  'clock',
                  'clock',
                  'dock',
                  'island',
                  'calendar',
                  'music',
                  'today',
                  'weather',
                ].map((kind, i) => ({
                  kind,
                  index: i,
                  scale: i ? 125 : 100,
                  ...(kind === 'dock'
                    ? {
                        iconScale: 100,
                        iconSpacing: 10,
                        edge: 0,
                        bottomOffset: 8,
                        showNames: true,
                        animation: true,
                        reflection: true,
                        reflectionRatio: 60,
                        locked: true,
                        launchpadEnabled: true,
                      }
                    : {}),
                })),
                plugins: [
                  {
                    pluginId: 'demo.clock',
                    packageName: '晴空 · 苹果风格天气',
                    name: '扩展一',
                    number: 1,
                    order: 1,
                    slot: '',
                    placed: true,
                    x: 1,
                    y: 2,
                    width: 100,
                    height: 100,
                  },
                ],
                wallpapers: Array.from({ length: missing ? 7 : 1 }, (_, i) => ({
                  display: 'one',
                  id: 'paper-' + i,
                  title: missing ? '壁纸 ' + i : '山间晨光',
                  kind: 'image',
                  fit: 'cover',
                  source: missing && i === 6 ? 'official' : 'local',
                  volume: 0,
                  paused: false,
                })),
              },
            },
          ],
        });
      const common = { version: '1.0.0', cpu: false, gpu: false, memory: false };
      emit({
        type: 'performance-state',
        version: 1,
        instance: 1,
        instances: 1,
        enabled: false,
        running: false,
        locked: false,
        material: 'none',
        materialStatus: 'inactive',
        loadStatus: 'fresh',
        error: '',
        width: 400,
        height: 190,
        result: 'snapshot',
        saved: false,
        style: '1',
        color: '#ffffff',
        plugins: {
          selected: 0,
          failed: false,
          items: [
            { ...common, id: 'demo.clock', name: '测试扩展', standalone: true, cpu: true },
            { ...common, id: 'demo.skin', name: '测试皮肤', extension: true, slot: 'dock.theme@1' },
          ],
        },
      });
      const rows = ['a', 'b'].map((instanceId, i) => ({
        pluginId: 'demo.clock',
        enabled: true,
        instanceId,
        instance: i + 1,
        revision: i + 1,
        values: { text: instanceId },
        layout: { position: 'topLeft', opacity: 100, locked: false },
      }));
      const inventory = () =>
        emit({
          type: 'plugin-inventory',
          limits: { 'demo.clock': 4 },
          instances: structuredClone(rows),
        });
      inventory();
      window.setInstanceCount = (n) => {
        while (rows.length < n) {
          const i = rows.length + 1;
          rows.push({
            ...structuredClone(rows[0]),
            enabled: true,
            instance: i,
            instanceId: 'extra-' + i,
          });
        }
        rows.length = n;
        inventory();
      };
      host.postMessage = (m) => {
        window.sent.push(m);
        if (m.action === 'inventory') return inventory();
        if (m.id !== 'demo.clock') return;
        const r = rows.find((i) => i.instanceId === m.instanceId);
        if (['disable', 'enable'].includes(m.action)) r.enabled = m.action === 'enable';
        if (m.action === 'set') {
          r.values[m.key] = m.value;
          r.revision++;
        }
        if (m.action === 'layout') r.layout[m.key] = m.value;
        emit({
          type: 'plugin-options',
          ok: true,
          id: 'demo.clock',
          name: '测试扩展',
          managed: true,
          packageVersion: '1.0.0',
          instances: structuredClone(rows),
          schema: {
            groups: [
              {
                title: '组件参数',
                fields: [{ key: 'text', type: 'string', maxLength: 20, label: '标题' }],
              },
            ],
          },
        });
      };
    });
    const act = (id) =>
      p
        .locator('[data-act="' + id + '"]')
        .first()
        .click();
    await p.evaluate(() => testTemplate(true));
    await p.waitForSelector('[data-act="local:0"][aria-pressed="true"]');
    const openTemplate = () => p.locator('[data-act^="load:"]').first().click();
    await openTemplate();
    assert.match(await p.textContent('dialog .plan-note'), /缺少 1 项/);
    assert.equal(await p.locator('dialog .df .primary').isDisabled(), true);
    assert.equal(await p.locator('dialog .spec-card').count(), 6);
    assert.equal(await p.locator('dialog .layout-node').count(), 8);
    assert.match(await p.textContent('dialog [data-spec="0"]'), /读取 CPU 使用率/);
    await act('nativeSlot:1:1');
    assert.match(await p.textContent('dialog [data-spec="1"]'), /125%/);
    await act('turn:nativeAssets:1');
    assert.match(await p.textContent('.resources'), /壁纸 6[\s\S]*本地缺少/);
    await act('turn:nativeSpecs:1');
    assert.equal(await p.locator('dialog .spec-card').count(), 2);
    assert.match(await p.textContent('.component-specs'), /今日待办/);
    await act('close');
    await p.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
      testTemplate(false);
    });
    await openTemplate();
    await p.waitForSelector('dialog .df [data-act^="applyTemplate:"]');
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(out, 'template-instances.png') });
    await p.locator('dialog .component-specs').evaluate((node) => node.scrollIntoView());
    await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(out, 'template-parameters.png') });
    const boxes = await p.locator('dialog .spec-card').evaluateAll((cards) =>
      cards.map((card) => ({
        top: card.offsetTop,
        height: card.querySelector('.props').clientHeight,
        overflow: card.scrollWidth - card.clientWidth,
      })),
    );
    assert.equal(boxes.filter((b) => b.top === boxes[0].top).length, 3);
    assert.ok(
      boxes.every((b) => b.height === 136 && b.overflow <= 1),
      JSON.stringify(boxes),
    );
    const dock = p.locator('dialog [data-spec="2"] .props');
    await dock.hover();
    const positions = () =>
      p.evaluate(() => [
        document.querySelector('dialog').scrollTop,
        ...Array.from(
          document.querySelectorAll('dialog .spec-card:not([data-spec="2"]) .props'),
          (el) => el.scrollTop,
        ),
      ]);
    const before = await positions();
    await p.mouse.wheel(0, 135);
    await p.waitForFunction(
      () => document.querySelector('dialog [data-spec="2"] .props').scrollTop > 0,
    );
    await p.mouse.wheel(0, 500);
    await p.waitForFunction(() => {
      const el = document.querySelector('dialog [data-spec="2"] .props');
      return el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    });
    await p.mouse.wheel(0, 160);
    await p.waitForTimeout(250);
    assert.deepEqual(await positions(), before);
    await p.screenshot({ path: path.join(out, 'template-parameters-scrolled.png') });
    await p.locator('dialog [data-spec="0"] .props').hover();
    const outer = (await positions())[0];
    await p.mouse.wheel(0, 140);
    await p.waitForFunction((y) => document.querySelector('dialog').scrollTop > y, outer);
    console.log('Three columns, equal parameter heights and isolated wheel scrolling passed');
    await act('close');
    await act('local:2');
    console.log('Template resources, instance selection, permissions and pagination passed');
    const stockIds = () =>
      p
        .locator('.inventory .pick')
        .evaluateAll((buttons) => buttons.map((b) => b.dataset.act.slice(5)));
    const stockTotal = () => p.locator('[data-list="stock"] .pager small').innerText();
    assert.equal(await p.innerText('[data-act="stock:0"][aria-pressed="true"]'), '功能组件');
    assert.deepEqual(await stockIds(), ['demo.clock']);
    assert.match(await p.innerText('.stock-list .toolbar small'), /已开启 1 \/ 1/);
    await p.screenshot({ path: path.join(out, 'functional-components.png') });
    await act('stock:3');
    assert.equal(await stockTotal(), '共 19 项');
    assert.ok((await stockIds()).includes('clock'));
    await act('stock:1');
    assert.deepEqual(await stockIds(), ['demo.clock']);
    await act('stock:2');
    assert.equal(await stockTotal(), '共 19 项');
    await act('stock:0');
    await p.fill('#local-query', '系统组件');
    await p.waitForSelector('.inventory .empty');
    await act('stock:3');
    assert.equal(await stockTotal(), '共 19 项');
    await act('page:1');
    await act('page:0');
    await p.waitForSelector('[data-list="saved"]');
    await act('local:2');
    await act('stock:0');
    console.log('Template startup, component categories, status filters and search passed');
    await p.fill('#local-query', '测试');
    const count = (n) =>
      p.waitForFunction(
        (n) => document.querySelector('.counter b')?.textContent === n + ' / 4',
        n,
        { timeout: 5000 },
      );
    await count(2);
    await act('step:demo.clock:-1');
    await count(1);
    await act('step:demo.clock:1');
    await count(2);
    assert.deepEqual(
      await p.evaluate(() => sent.filter((m) => m.instanceId).map((m) => [m.action, m.instanceId])),
      [
        ['disable', 'b'],
        ['enable', 'b'],
      ],
    );
    await act('power:demo.clock');
    await count(0);
    assert.equal(await p.isDisabled('[data-act="step:demo.clock:-1"]'), true);
    await act('power:demo.clock');
    await count(2);
    await act('pick:demo.clock');
    await p.waitForSelector('#plugin-setting-text');
    assert.equal(await p.locator('.part-summary h1').innerText(), '测试扩展');
    assert.equal(
      await p.locator('.plugin-options :is(header,footer),.po-instance-top,dialog[open]').count(),
      0,
    );
    await act('slot:1');
    assert.equal(await p.inputValue('#plugin-setting-text'), 'b');
    await p.fill('#plugin-setting-text', 'second');
    await p.locator('#plugin-setting-text').blur();
    await p.selectOption('[data-layout=position]', 'center');
    await p.click('[data-layout=locked]');
    await act('slot:0');
    assert.equal(await p.inputValue('#plugin-setting-text'), 'a');
    assert.equal(await p.inputValue('[data-layout=position]'), 'topLeft');
    await act('slot:1');
    assert.equal(await p.inputValue('[data-layout=position]'), 'center');
    assert.equal(await p.inputValue('#plugin-setting-text'), 'second');
    assert.equal(await p.getAttribute('[data-layout=locked]', 'aria-checked'), 'true');
    await act('section:1');
    await p.waitForSelector('[data-option-action=copy]');
    await act('section:0');
    assert.equal(await p.inputValue('#plugin-setting-text'), 'second');
    await act('reset');
    assert.ok(
      await p.evaluate(() =>
        sent.some((m) => m.action === 'reset' && m.instanceId === 'b' && m.revision === 3),
      ),
    );
    await act('power:demo.clock');
    assert.ok((await p.locator('.component-options').innerText()).includes('已保留实例'));
    await act('slot:1');
    await p.fill('#plugin-setting-text', 'paused');
    await p.locator('#plugin-setting-text').blur();
    await act('power:demo.clock');
    await act('slot:1');
    assert.equal(await p.inputValue('#plugin-setting-text'), 'paused');
    await act('return');
    await p.evaluate(() => setInstanceCount(4));
    await count(4);
    assert.equal(await p.isDisabled('[data-act="step:demo.clock:1"]'), true);
    await act('local:3');
    await act('dress:dock:demo.skin');
    assert.ok(
      await p.evaluate(() => sent.some((m) => m.action === 'toggle' && m.id === 'demo.skin')),
    );
    await act('hub:settings');
    await p.locator('[data-page-index="2"]').click();
    await p.locator('[data-permission="system.cpu.read"]').click();
    assert.ok(await p.evaluate(() => sent.includes('v1|widget|revoke|1')));
    console.log('Plugin settings, skin selection and permissions passed');
  } finally {
    await clientOnly.close();
  }
}
(process.argv.includes('--instances')
  ? testInstances(dir)
  : process.argv.includes('--extensions')
    ? testExtensions(dir)
    : run()
).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
