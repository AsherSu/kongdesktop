import { t } from './localization.js';
import { escapeHTML as h } from './dom.js';
import { widgets } from './performance.js';
import { showPluginLogs, refreshPluginLogs, openInternalLogs } from './plugin-logs.js';

const webview = globalThis.chrome?.webview;
const requestInventory = () =>
  webview?.postMessage({ version: 1, scope: 'plugin-options', action: 'inventory' });
let activePage;

function subscriptions(mask) {
  const fields = [
    ['CPU', 0],
    [t('内存', 'Memory'), 1],
    ['GPU', 2],
    [t('网络', 'Network'), 3],
    [t('媒体', 'Media'), 4],
    [t('天气', 'Weather'), 5],
    [t('日期', 'Date'), 6],
    [t('媒体控制', 'Media control'), 7],
    ['Docker', 8],
    [t('应用状态', 'App status'), 9],
    [t('磁盘容量', 'Disk capacity'), 10],
  ];
  if (mask & (1 << 30)) fields.push([t('时钟', 'Clock'), 30]);
  return (
    fields
      .filter(([, bit]) => mask & (1 << bit))
      .map(([name]) => name)
      .join(' · ') || '—'
  );
}

function renderDetails(render) {
  if (!render?.actualPath) return '';
  const labels = {
    'gpu-dcomp': 'GPU · DirectComposition',
    'gpu-acrylic': t('GPU · 亚克力', 'GPU · Acrylic'),
    'mixed-container': t('GPU 前景 · 混合合成', 'GPU foreground · Hybrid'),
    'software-device': t('软件 · 设备异常', 'Software · Device error'),
    'software-forced': t('软件 · 手动指定', 'Software · Forced'),
    'software-container': t('软件 · 容器兼容', 'Software · Container compatibility'),
    'software-acrylic': t('软件 · 亚克力兼容', 'Software · Acrylic compatibility'),
    'software-budget': t('软件 · 显存预算', 'Software · Memory budget'),
    'software-dynamic-alpha': t('软件 · 动态命中', 'Software · Dynamic hit testing'),
    'software-no-scene': t('软件 · 等待场景', 'Software · Waiting for scene'),
  };
  const details = [labels[render.actualPath] || render.actualPath];
  if (render.actualPath.startsWith('gpu-'))
    details.push(
      render.targetHz + ' Hz',
      t('提交 ', 'Submissions ') + render.submissions,
      t('缓存命中 ', 'Cache hits ') + render.cacheHits,
    );
  details.push('IPC ' + Math.round(render.ipcBytes / 1024) + ' KiB');
  return ' · ' + details.join(' · ');
}

function instanceList(items, instances, diagnostics) {
  const rows = [];
  for (const entry of items) {
    for (const instance of instances.filter((i) => i.pluginId === entry.id)) {
      const status = instance.overflow
        ? t('卡片已满', 'No space')
        : instance.failed
          ? t('运行异常', 'Error')
          : !instance.enabled
            ? t('已停用', 'Disabled')
            : !instance.visible
              ? t('已暂停', 'Paused')
              : t('运行中', 'Running');
      const title = instance.name || entry.name + ' · ' + instance.instance;
      const detail = diagnostics
        ? t('订阅字段', 'Subscriptions') +
          '  ' +
          subscriptions(instance.subscriptions) +
          renderDetails(instance.render)
        : (entry.slot || t('桌面组件', 'Desktop')) + '  /  ' + entry.name;
      rows.push(
        '<article class="pc-instance"><div><strong>' +
          h(title) +
          '</strong><small>' +
          h(detail) +
          '</small></div><span class="' +
          (instance.failed ? 'pc-failed' : '') +
          '">' +
          status +
          '</span>' +
          (diagnostics && !entry.slot?.includes('.theme@')
            ? '<button data-internal-logs="' +
              h(entry.id) +
              '">' +
              t('内部日志', 'Internal logs') +
              '</button>'
            : '') +
          '<button data-plugin-options="' +
          h(entry.id) +
          '" data-instance="' +
          instance.instance +
          '">' +
          t('管理', 'Manage') +
          '</button></article>',
      );
    }
  }
  return rows.join('');
}

export function mountPluginCenter(content, state, update = false) {
  if (update && activePage?.panel.isConnected) {
    activePage.performance = state.performance;
    activePage.refresh();
    requestInventory();
    return;
  }
  const tabs = [
    ['installed', t('已安装', 'Installed')],
    ['instances', t('运行实例', 'Instances')],
    ['themes', t('外观主题', 'Themes')],
    ['diagnostics', t('运行诊断', 'Diagnostics')],
  ];
  const panel = document.createElement('section');
  panel.className = 'plugin-center';
  const previous = activePage?.panel.isConnected ? activePage : null;
  const page = {
    panel,
    tab: previous?.tab ?? 'installed',
    instances: previous?.instances ?? [],
    query: previous?.query ?? '',
    filter: previous?.filter ?? 'all',
  };
  page.performance = state.performance;
  activePage = page;
  const filters = [
    ['all', t('全部容器', 'All containers')],
    ['desktop', t('桌面组件', 'Desktop')],
    ['dock', 'Dock'],
    ['island', t('灵动岛', 'Island')],
  ];
  const search = t('搜索名称或插件 ID', 'Search by name or ID');
  panel.innerHTML =
    '<header><h1>' +
    t('插件中心', 'Plugins') +
    '</h1><button class="pc-primary" data-action="performance-install">' +
    t('＋ 安装本地插件', '＋ Install local plugin') +
    '</button></header><nav>' +
    tabs
      .map(([key, label]) => '<button data-pc-tab="' + key + '">' + label + '</button>')
      .join('') +
    '</nav><div class="pc-filters"><input type="search" aria-label="' +
    search +
    '" placeholder="' +
    search +
    '"><select aria-label="' +
    t('按容器筛选', 'Filter by container') +
    '">' +
    filters.map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('') +
    '</select><button data-pc-refresh>' +
    t('刷新', 'Refresh') +
    '</button></div><section class="pc-logs" hidden></section><div class="pc-rows"></div>';
  content.replaceChildren(panel);
  const input = panel.querySelector('input');
  input.value = page.query;
  const filter = panel.querySelector('select');
  filter.value = page.filter;
  filter.onchange = () => {
    page.filter = filter.value;
    page.refresh();
  };
  const logs = panel.querySelector('.pc-logs');
  page.refresh = (updateLogs = true) => {
    const index = page.performance?.plugins?.items ?? [];
    for (const btn of panel.querySelectorAll('[data-pc-tab]'))
      btn.setAttribute('aria-pressed', String(btn.dataset.pcTab === page.tab));
    const query = page.query.toLowerCase().trim();
    const inContainer = (p) =>
      page.filter === 'all' ||
      page.filter ===
        (p.slot?.startsWith('dock.')
          ? 'dock'
          : p.slot?.startsWith('island.')
            ? 'island'
            : 'desktop');
    const match = (p) =>
      inContainer(p) &&
      [
        p.name,
        p.id,
        p.slot,
        ...page.instances.filter((i) => i.pluginId === p.id).map((i) => i.name),
      ].some((s) => s?.toLowerCase().includes(query));
    const themeOnly = page.tab === 'themes';
    logs.hidden = page.tab !== 'diagnostics';
    if (updateLogs)
      showPluginLogs(
        logs.hidden ? null : logs,
        (entry) => {
          if (!inContainer(entry)) return;
          const plugin = index.find((p) => p.id === entry.pluginId);
          const instance = page.instances.find(
            (i) => i.pluginId === entry.pluginId && i.instance === entry.instance,
          );
          if (
            query &&
            ![plugin?.name, entry.pluginId, instance?.name].some((s) =>
              s?.toLowerCase().includes(query),
            )
          )
            return;
          return (
            (instance?.name || plugin?.name || entry.pluginId) +
            (entry.instance ? ' #' + entry.instance : '')
          );
        },
        subscriptions,
        requestInventory,
        index,
      );
    const html =
      page.tab === 'installed' || themeOnly
        ? widgets(page.performance, (p) => match(p) && (!themeOnly || p.slot?.includes('.theme@')))
        : instanceList(
            index.filter(inContainer),
            page.instances.filter((i) =>
              [i.name, i.pluginId, index.find((p) => p.id === i.pluginId)?.name].some((s) =>
                s?.toLowerCase().includes(query),
              ),
            ),
            page.tab === 'diagnostics',
          );
    panel.querySelector('.pc-rows').innerHTML =
      html ||
      '<p class="pc-empty">' +
        (query
          ? t('没有匹配的插件', 'No matching plugins')
          : themeOnly
            ? t('暂无容器主题', 'No themes installed')
            : page.tab === 'installed'
              ? t('选择本地 .kong 文件安装插件', 'Choose a local .kong file to install a plugin')
              : t('暂无桌面、Dock 或灵动岛实例', 'No desktop, Dock or island instances')) +
        '</p>';
    for (const label of panel.querySelectorAll('.setting-row label[title]')) {
      const count = page.instances.filter((i) => i.pluginId === label.title).length;
      const detail = document.createElement('small');
      detail.textContent = label.title + '  ·  ' + count + t(' 个实例', ' instances');
      label.append(detail);
    }
  };
  input.oninput = () => {
    page.query = input.value;
    page.refresh();
  };
  panel.onclick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.internalLogs) openInternalLogs(button.dataset.internalLogs);
    if (button.dataset.pcTab) {
      page.tab = button.dataset.pcTab;
      page.refresh();
      requestInventory();
    }
    if (button.hasAttribute('data-pc-refresh')) {
      requestInventory();
      refreshPluginLogs();
    }
    if (button.dataset.action?.startsWith('widget-add-')) queueMicrotask(requestInventory);
  };
  page.refresh();
  requestInventory();
}

webview?.addEventListener('message', ({ data }) => {
  if (!activePage?.panel.isConnected) return;
  if (data?.type === 'plugin-inventory' && Array.isArray(data.instances)) {
    const namesChanged =
      data.instances.length !== activePage.instances.length ||
      data.instances.some((item, i) => {
        const old = activePage.instances[i];
        return (
          item.name !== old.name || item.pluginId !== old.pluginId || item.instance !== old.instance
        );
      });
    activePage.instances = data.instances;
    activePage.refresh(namesChanged);
  } else if (data?.type === 'plugin-options' && data.ok) requestInventory();
});
