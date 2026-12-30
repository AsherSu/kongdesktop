import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridge, validHostMessage } from '../bridge.js';
import { initialState } from '../state.js';
import { library } from '../pages.js';
import { detailContent } from '../template-details.js';
import { defaultTemplateCover, readCover } from '../cover-image.js';
import { readFileSync } from 'node:fs';

const id = '58a47053-050d-47ba-b4a4-bfc80e20541a';
const item = { id, name: '<img src="fake">', todos: true, count: 0 };
const desktopTemplates = {
  type: 'desktop-templates',
  version: 1,
  items: [item],
  notice: '',
  reopen: false,
  undo: true,
};
const cover =
  'data:image/webp;base64,' +
  readFileSync(new URL('../assets/black-texture.webp', import.meta.url)).toString('base64');
test('local covers are optional, bounded, embedded WebP images, never URLs or paths', async () => {
  const posted = [],
    bridge = createBridge({ postMessage: (value) => posted.push(value) });
  const save = { name: 'Local', todos: true };
  assert.ok(bridge.desktopTemplates('save', { ...save, cover }));
  assert.deepEqual(posted, [
    { scope: 'desktop-templates', version: 1, action: 'save', ...save, cover },
  ]);
  assert.ok(bridge.desktopTemplates('save', { ...save, cover, systemWallpaper: false }));
  assert.equal(
    bridge.desktopTemplates('save', { ...save, systemWallpaper: 'C:/picture.jpg' }),
    false,
  );
  assert.ok(validHostMessage({ ...desktopTemplates, items: [{ ...item, cover }] }));
  assert.equal(bridge.desktopTemplates('save', { ...save, cover, path: 'path.jpg' }), false);
  for (const invalid of [
    '',
    'c:/image.webp',
    'https://example.org/cover.webp',
    'data:image/svg+xml;base64,UklGRg==',
    'data:image/webp;base64,AA==',
    cover + '<',
    cover + 'A'.repeat(1024 * 1024),
    null,
    42,
  ]) {
    assert.equal(bridge.desktopTemplates('save', { ...save, cover: invalid }), false);
    assert.equal(
      validHostMessage({ ...desktopTemplates, items: [{ ...item, cover: invalid }] }),
      false,
    );
  }
  for (const file of [
    { type: 'image/webp', size: 100 * 1024 * 1024 + 1 },
    { type: 'image/jpeg', size: 0 },
    { type: 'text/plain', size: 20 },
  ])
    await assert.rejects(readCover(file), (err) => err.name === 'Error');
});
test('cards and read-only details use the same cover and only show active widgets', () => {
  const details = {
    screens: [],
    wallpapers: [],
    components: [
      { kind: 'clock', index: 0, enabled: false },
      { kind: 'clock', index: 1, enabled: true, paused: true },
      {
        kind: 'organizer',
        index: 0,
        iconScale: 85,
        iconSpacing: 6,
        showNames: false,
        panelColor: 0x0a84ff,
      },
      {
        kind: 'calendar',
        index: 0,
        enabled: true,
        theme: 'tile',
        textColor: '#112233',
        material: 'solid',
      },
    ],
  };
  const before = structuredClone(details);
  for (const [snapshot, src] of [
    [item, defaultTemplateCover],
    [{ ...item, details }, defaultTemplateCover],
    [{ ...item, details, cover }, cover],
  ]) {
    const local = library({
      ...initialState(),
      view: 'wallpaperLocal',
      desktopTemplates: { ...desktopTemplates, items: [snapshot] },
    });
    const detail = detailContent(snapshot);
    for (const html of [local, detail]) assert.ok(html.includes(`src="${src}"`));
    assert.doesNotMatch(
      detail,
      /<(?:input|textarea|select|form)\b|contenteditable|data-param|data-save-copy|时钟/,
    );
    if (snapshot.details) {
      assert.match(local, /2 个组件/);
      assert.match(
        detail,
        /组件与参数[\s\S]*图标收纳[\s\S]*85%[\s\S]*6 px[\s\S]*显示名称[\s\S]*关闭/,
      );
      assert.match(detail, /面板颜色<\/dt><dd>#0A84FF/);
      assert.match(detail, /日期卡片[\s\S]*纯色[\s\S]*#112233/);
    }
  }
  assert.deepEqual(details, before);
});
test('template cards count plugins and details show safe names, placement and container order', () => {
  const desktop = {
    pluginId: 'dev.clock',
    name: '<img src=x>',
    packageName: 'Clock',
    number: 1,
    order: 1,
    slot: '',
    placed: true,
    x: -320,
    y: 120,
    width: 240,
    height: 152,
  };
  const dock = {
    pluginId: 'dev.cpu',
    name: '',
    packageName: 'CPU',
    number: 1,
    order: 2,
    slot: 'dock.item@1',
  };
  const message = (plugins) => ({
    ...desktopTemplates,
    items: [{ ...item, details: { screens: [], components: [], wallpapers: [], plugins } }],
  });
  const snapshot = message([desktop, dock]);
  assert.ok(validHostMessage(snapshot));
  for (const invalid of [
    { ...desktop, x: '100' },
    { ...dock, order: 0 },
    { ...dock, slot: 'unknown' },
  ])
    assert.equal(validHostMessage(message([invalid])), false);
  assert.match(
    library({ ...initialState(), view: 'wallpaperLocal', desktopTemplates: snapshot }),
    /0 个组件 · 2 个插件/,
  );
  const detail = detailContent(snapshot.items[0]);
  assert.match(
    detail,
    /插件与位置 · 2[\s\S]*&lt;img src=x&gt;[\s\S]*X -320 · Y 120 px[\s\S]*240 × 152 DIP/,
  );
  assert.match(detail, /CPU[\s\S]*dev.cpu[\s\S]*Dock · 2/);
  assert.doesNotMatch(detail, /<img src=x>/);
});
test('empty templates and multiple active instances retain their saved settings', () => {
  const details = { screens: [], wallpapers: [], components: [] };
  const empty = detailContent({ ...item, details });
  assert.match(empty, /组件与参数 · 0[\s\S]*未启用组件/);
  assert.doesNotMatch(empty, /桌面布局与壁纸|未记录显示器布局/);
  assert.ok(empty.includes(defaultTemplateCover));
  details.components = [
    { kind: 'calendar', index: 0, enabled: true, theme: 'todo', boardView: 'all' },
    { kind: 'calendar', index: 1, enabled: true, paused: true, theme: 'tile' },
    { kind: 'calendar', index: 2, enabled: true, theme: 'todo', boardView: 'week' },
    { kind: 'taskbar', index: 0, enabled: true, hideBehavior: 'fully-hidden' },
    {
      kind: 'dock',
      index: 0,
      enabled: true,
      edge: 2,
      reflection: true,
      reflectionRatio: 65,
      animationDuration: 400,
    },
  ];
  const original = structuredClone(details);
  const html = detailContent({ ...item, details });
  assert.match(html, /组件与参数 · 4/);
  assert.match(html, /<b>1<\/b>日历<\/summary>[\s\S]*看板视图<\/dt><dd>全部/);
  assert.match(html, /<b>2<\/b>日历 · 3<\/summary>[\s\S]*看板视图<\/dt><dd>周/);
  assert.doesNotMatch(html, /日期卡片|日历 · 2/);
  assert.match(html, /隐藏方式<\/dt><dd>完全隐藏/);
  assert.match(
    html,
    /停靠位置<\/dt><dd>左侧[\s\S]*倒影比例<\/dt><dd>65%[\s\S]*动画时长<\/dt><dd>400 ms/,
  );
  assert.deepEqual(details, original);
});
test('template controls live only under Desktop templates and escape template names', () => {
  const state = { ...initialState(), desktopTemplates };
  const local = library({ ...state, view: 'wallpaperLocal' });
  assert.doesNotMatch(local, /data-view="wallpaperLocal"/);
  assert.doesNotMatch(local, /前往发现|data-view="store"|我的桌面|本地资源|桌面设计/);
  assert.match(local, /kd-template-entry[\s\S]+wallpaper-card template-card/);
  assert.doesNotMatch(local, /kd-current|当前桌面<\/span>/);
  assert.doesNotMatch(local, /wallpaper-import-card|wallpaper-grid|我的壁纸/);
  const papers = library({ ...state, view: 'wallpaperLibrary' });
  assert.match(papers, /wallpaper-import-card/);
  assert.doesNotMatch(papers, /template-card|data-template-panel/);
  assert.doesNotMatch(local, /data-template-action="apply"|template-row/);
  assert.match(local, /含 0 条待办/);
  assert.match(local, /&lt;img/);
  assert.doesNotMatch(local, /<img src="fake">/);
  for (const action of ['save', 'details', 'delete', 'undo'])
    assert.ok(local.includes(`data-template-action="${action}"`), action);
  assert.doesNotMatch(local, /data-template-action="(?:import|import-apply|export)"|导入|导出|ZIP/);
  assert.doesNotMatch(library({ ...state, view: 'wallpaperOfficial' }), /data-template-panel/);
});
test('details keep widget coordinates but omit the display layout and wallpaper information', () => {
  const details = {
    screens: [
      { id: '1', primary: true, x: 0, y: 0, w: 1920, h: 1080, dpi: 96 },
      { id: '2', primary: false, x: -1000, y: 0, w: 1000, h: 800, dpi: 144 },
    ],
    wallpapers: [
      {
        id: 'vid',
        display: '2',
        title: '<video>',
        kind: 'video',
        source: 'local',
        fit: 'contain',
        paused: true,
        volume: 25,
      },
    ],
    components: [
      {
        kind: 'clock',
        index: 0,
        style: '<a>',
        enabled: true,
        x: -900,
        y: 80,
        width: 200,
        height: 160,
      },
      { kind: 'clock', index: 1, enabled: true, paused: true, x: 30, y: 30 },
    ],
  };
  const message = { ...desktopTemplates, items: [{ ...item, details }] };
  assert.ok(validHostMessage(message));
  const html = detailContent(message.items[0]);
  assert.match(html, /组件与参数 · 1[\s\S]*X -900 · Y 80 px/);
  assert.doesNotMatch(
    html,
    /桌面布局与壁纸|template-displays|data-component-index|&lt;video&gt;|音量 25%/,
  );
  assert.match(html, /&lt;a&gt;/);
  details.screens[0].w = 0;
  assert.equal(validHostMessage(message), false);
});
test('template messages accept only known operations with typed fields', () => {
  const posted = [];
  const bridge = createBridge({ postMessage: (message) => posted.push(message) });
  assert.ok(bridge.desktopTemplates('save', { name: 'A', todos: false }));
  assert.ok(bridge.desktopTemplates('apply', { id }));
  assert.ok(bridge.desktopTemplates('delete', { id }));
  assert.ok(bridge.desktopTemplates('undo'));
  assert.equal(bridge.desktopTemplates('save', { name: ' ', todos: true }), false);
  assert.equal(bridge.desktopTemplates('apply', { id: 'undo' }), false);
  assert.equal(bridge.desktopTemplates('delete', { id: 'undo' }), false);
  assert.equal(bridge.desktopTemplates('delete', { id, path: 'a' }), false);
  assert.equal(bridge.desktopTemplates('export', { id, path: 'a' }), false);
  assert.equal(bridge.desktopTemplates('export', { id }), false);
  assert.equal(bridge.desktopTemplates('import'), false);
  assert.equal(bridge.desktopTemplates('import-apply'), false);
  assert.equal(bridge.desktopTemplates('import', { scope: 'different' }), false);
  assert.deepEqual(posted[0], {
    version: 1,
    scope: 'desktop-templates',
    action: 'save',
    name: 'A',
    todos: false,
  });
  assert.equal(posted.length, 4);
  assert.ok(validHostMessage(desktopTemplates));
  assert.equal(validHostMessage({ ...desktopTemplates, items: [{ ...item, count: -1 }] }), false);
  assert.equal(
    validHostMessage({ ...desktopTemplates, items: [{ ...item, todos: 'false' }] }),
    false,
  );
  assert.equal(validHostMessage({ ...desktopTemplates, activeId: id }), true);
  assert.equal(validHostMessage({ ...desktopTemplates, activeId: '' }), true);
  assert.equal(validHostMessage({ ...desktopTemplates, activeId: 'undo' }), false);
});
test('only the active desktop has a corner badge and delete is a separate button', () => {
  const other = { ...item, id: '73ca47a3-5345-4ac0-9a5f-6daa4f000100', name: 'Other' };
  const html = library({
    ...initialState(),
    view: 'wallpaperLocal',
    desktopTemplates: { ...desktopTemplates, items: [item, other], activeId: id },
  });
  assert.equal((html.match(/class="kd-template-active"/g) || []).length, 1);
  assert.match(html, new RegExp(`aria-describedby="template-active-${id}"`));
  assert.equal((html.match(/class="kd-template-delete"/g) || []).length, 2);
  for (const [, body] of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g))
    assert.doesNotMatch(body, /<button\b/);
  assert.match(html, /aria-label="删除「&lt;img/);
});
test('local template messages cannot inject publication history', () => {
  const published = {
    id,
    source: id,
    name: 'Published',
    author: 'Author',
    intro: 'Intro',
    price: 0,
    screens: 0,
    wallpapers: 0,
    assets: 0,
    components: [],
    details: { screens: [], wallpapers: [], components: [] },
  };
  assert.equal(validHostMessage({ ...desktopTemplates, published: [published] }), false);
  assert.equal(
    validHostMessage({ ...desktopTemplates, published: [{ ...published, details: {} }] }),
    false,
  );
});
test(
  'desktop library corner badge and safe deletion in Edge',
  {
    skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1',
    timeout: 90000,
  },
  async () => {
    await import('./desktop-library-browser.mjs');
  },
);
test(
  'adding local covers, library refresh and read-only template details in Edge',
  {
    skip: process.env.KONGDESKTOP_UI_BROWSER_TESTS !== '1',
    timeout: 120000,
  },
  async () => {
    await import('./desktop-templates-browser.mjs');
  },
);
