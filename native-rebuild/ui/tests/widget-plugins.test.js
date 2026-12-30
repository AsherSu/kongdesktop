import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridge, validHostMessage } from '../bridge.js';
import { createComponentSettingsCommands } from '../component-settings-commands.js';
import { initialState, reduce } from '../state.js';
import { performancePage, performanceStatus } from '../performance.js';

const plugin = {
  id: 'org.demo',
  name: '<源>',
  version: '1.0.0',
  cpu: true,
  gpu: false,
  memory: true,
};
test('only requested fields are exposed, with explicit revoke and grant commands', () => {
  const widget = { ...plugin, standalone: true, denied: 2 };
  const data = message(0, [plugin, { ...widget, id: 'org.pulse' }]);
  assert.ok(validHostMessage(data));
  assert.equal(validHostMessage(message(0, [{ ...widget, denied: 4 }])), false);
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /widget-revoke-2"/);
  assert.match(html, /widget-grant-18"/);
  assert.doesNotMatch(html, /widget-(grant|revoke)-34"/);
  const sent = [];
  const bridge = createBridge({ postMessage: (v) => sent.push(v) });
  const commands = createComponentSettingsCommands({
    getState: () => ({}),
    send: (...args) => bridge.send(...args),
  });
  assert.ok(commands.action('widget-revoke-2'));
  assert.ok(commands.action('widget-grant-18'));
  assert.deepEqual(sent, ['v1|widget|revoke|2', 'v1|widget|grant|18']);
  assert.ok(commands.action('widget-grant-145'));
  assert.equal(bridge.send('widget', 'grant', 176), true);
  assert.equal(bridge.send('widget', 'grant', 177), false);
});
test('V2 widgets keep catalog indices but do not replace the performance renderer', () => {
  const standalone = { ...plugin, standalone: true };
  const data = message(0, [standalone]);
  assert.ok(validHostMessage(data));
  assert.equal(validHostMessage(message(1, [standalone])), false);
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /widget-add-1/);
  assert.match(html, /&lt;源&gt;/);
  const sent = [];
  const bridge = createBridge({ postMessage: (v) => sent.push(v) });
  const commands = createComponentSettingsCommands({
    getState: () => ({}),
    send: (...args) => bridge.send(...args),
  });
  for (const action of ['add', 'rollback', 'uninstall']) {
    assert.ok(commands.action('widget-' + action + '-1'));
    assert.equal(sent.pop(), 'v1|widget|' + action + '|1');
    assert.equal(bridge.send('widget', action, 17), false);
  }
});
const message = (selected = 1, items = [plugin]) => ({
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
  plugins: { items, selected, failed: false },
});
test('plugin catalog, selection and native fallback use the real bridge', () => {
  const sent = [];
  const bridge = createBridge({ postMessage: (v) => sent.push(v) });
  const commands = createComponentSettingsCommands({ request: (...args) => bridge.send(...args) });
  for (const value of ['0', '1', '16']) assert.ok(commands.select('performance-renderer', value));
  assert.deepEqual(sent, [
    'v1|performance|renderer|0',
    'v1|performance|renderer|1',
    'v1|performance|renderer|16',
  ]);
  for (const value of [17, -1, '1', '01', 1.5])
    assert.equal(bridge.send('performance', 'renderer', value), false);
  for (const action of ['install', 'rollback', 'uninstall']) {
    assert.ok(bridge.send('performance', action));
    assert.equal(bridge.send('performance', action, 'extra'), false);
  }
  assert.ok(validHostMessage(message()));
  for (const invalid of [
    message(2),
    message(1, [plugin, plugin]),
    message(1, [{ ...plugin, id: '../demo' }]),
    message(1, [{ ...plugin, script: 'code' }]),
  ])
    assert.equal(validHostMessage(invalid), false);
  const state = reduce(initialState(), { type: 'host', message: message() });
  assert.equal(state.performance.plugins.selected, 1);
  const html = performancePage(state);
  assert.match(html, /&lt;源&gt;/);
  assert.doesNotMatch(html, /<源>/);
  assert.match(html, /data-performance-native hidden/);
  state.performance.plugins.failed = true;
  assert.match(performanceStatus(state), /原生/);
});

test('media control has an independent switch and permission command', () => {
  const data = message(0, [
    {
      ...plugin,
      standalone: true,
      network: true,
      media: true,
      weather: true,
      calendar: true,
      mediaControl: true,
      denied: 128,
    },
  ]);
  assert.ok(validHostMessage(data));
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /widget-revoke-65"/);
  assert.match(html, /widget-grant-113"/);
  const sent = [];
  const bridge = createBridge({ postMessage: (v) => sent.push(v) });
  const commands = createComponentSettingsCommands({
    getState: () => ({}),
    send: (...args) => bridge.send(...args),
  });
  assert.ok(commands.action('widget-grant-113'));
  assert.deepEqual(sent, ['v1|widget|grant|113']);
});

test('Docker requires a separate local read grant', () => {
  const item = { ...plugin, standalone: true, docker: true, denied: 256 };
  const data = message(0, [item]);
  assert.ok(validHostMessage(data));
  assert.equal(validHostMessage(message(0, [{ ...item, docker: false }])), false);
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /widget-grant-129"/);
  const sent = [];
  const bridge = createBridge({ postMessage: (v) => sent.push(v) });
  const commands = createComponentSettingsCommands({
    getState: () => ({}),
    send: (...args) => bridge.send(...args),
  });
  assert.ok(commands.action('widget-grant-129'));
  assert.deepEqual(sent, ['v1|widget|grant|129']);
});

test('application status permission keeps expanded island plugins in the catalog', () => {
  const item = {
    ...plugin,
    id: 'org.demo.app-monitor',
    slot: 'island.circle@1',
    extension: true,
    standalone: false,
    app: true,
    denied: 512,
  };
  const data = message(0, [item]);
  assert.ok(validHostMessage(data));
  assert.equal(validHostMessage(message(0, [{ ...item, denied: 1024 }])), false);
  assert.equal(validHostMessage(message(0, [{ ...item, denied: 0 }])), true);
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /应用状态 · 关/);
  assert.match(html, /widget-grant-145"/);
});

test('storage permission preserves the catalog and supports explicit access control', () => {
  const item = { ...plugin, standalone: true, storage: true, denied: 1024 };
  const data = message(0, [{ ...plugin, id: 'org.other', standalone: true, storage: false }, item]);
  assert.equal(validHostMessage(data), true);
  assert.equal(validHostMessage(message(0, [{ ...item, storage: false }])), false);
  assert.equal(validHostMessage(message(0, [{ ...item, storage: 'yes' }])), false);
  assert.equal(validHostMessage(message(0, [{ ...item, denied: 2048 }])), false);
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /widget-grant-162"/);
  const sent = [];
  const bridge = createBridge({ postMessage: (v) => sent.push(v) });
  const commands = createComponentSettingsCommands({
    getState: () => ({}),
    send: (...args) => bridge.send(...args),
  });
  assert.ok(commands.action('widget-grant-162'));
  assert.deepEqual(sent, ['v1|widget|grant|162']);
});

test('container plugins are managed separately from performance renderers', async () => {
  const { extensionSettings } = await import('../plugin-settings.js');
  const item = {
    ...plugin,
    slot: 'dock.item@1',
    extension: true,
    standalone: false,
    configurable: true,
  };
  const state = reduce(initialState(), { type: 'host', message: message(0, [item]) });
  assert.match(extensionSettings(state, 'dock'), /data-plugin-options="org.demo"/);
  assert.equal(extensionSettings(state, 'island'), '');
  assert.doesNotMatch(extensionSettings(state, 'dock'), /<源>/);
  assert.match(performancePage(state), /data-plugin-options="org.demo"/);
  assert.doesNotMatch(performancePage(state), /widget-add-1/);
});

test('bundled performance extension stays selectable without install or permission controls', () => {
  const bundled = {
    ...plugin,
    id: 'kong.performance',
    name: '脉冲仪表盘',
    extension: true,
    standalone: false,
    slot: 'performance.content@1',
  };
  const data = message(1, [bundled]);
  assert.ok(validHostMessage(data));
  const html = performancePage(reduce(initialState(), { type: 'host', message: data }));
  assert.match(html, /脉冲仪表盘/);
  assert.doesNotMatch(html, /widget-(add|uninstall|rollback|revoke|grant)-/);
});
