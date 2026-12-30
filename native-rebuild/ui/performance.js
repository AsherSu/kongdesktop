import './plugin-settings.js';
import { escapeHTML as h } from './dom.js';
import {
  settingsFrame,
  settingsGroup,
  settingsSelect,
  syncSettingsSelect,
  settingsReset,
  settingsColor,
  syncSettingsColor,
} from './settings-frame.js';
import { settingsWidgetSize, syncWidgetSize } from './settings-range.js';
import { glassSettingsSection } from './glass-settings.js';
import { t } from './localization.js';

const materials = () => [
  ['liquid-glass', t('液态玻璃', 'Liquid glass')],
  ['frosted-glass', t('磨砂玻璃', 'Frosted glass')],
  ['acrylic', t('亚克力材质', 'Acrylic')],
  ['none', t('无材质', 'No material')],
];
const renderers = (p) => [
  ['0', t('原生', 'Native')],
  ...(p.plugins?.items ?? []).flatMap((item, i) =>
    item.standalone || (item.slot && item.slot !== 'performance.content@1')
      ? []
      : [[String(i + 1), item.name + ' · ' + item.version]],
  ),
];
const category = (item) =>
  item.slot?.includes('.theme@')
    ? 'themes'
    : item.slot?.startsWith('dock.')
      ? 'dock'
      : item.slot?.startsWith('island.')
        ? 'island'
        : 'desktop';
export const widgets = (p, accept = () => true) => {
  const entries = p.plugins?.items ?? [];
  const rows = entries.map((item, i) => {
    if (item.id === 'kong.performance' || (!item.standalone && !item.extension) || !accept(item))
      return '';
    const action = (key, title) =>
      `<button type="button" class="settings-reset-button clock-position-button" data-action="widget-${key}-${i + 1}"><span class="settings-reset-button__label">${title}</span></button>`;
    const access = [
      ['cpu', 'CPU'],
      ['memory', t('内存', 'Memory')],
      ['gpu', 'GPU'],
      ['network', t('网络速率', 'Network rate')],
      ['media', t('媒体信息', 'Media')],
      ['weather', t('天气', 'Weather')],
      ['calendar', t('本地日期', 'Date')],
      ['mediaControl', t('播放控制', 'Playback control')],
      ['docker', t('本机 Docker 容器', 'Local Docker containers')],
      ['app', t('应用状态', 'App status')],
      ['storage', t('磁盘容量', 'Disk capacity')],
    ]
      .map(([key, label], field) => {
        if (!item[key]) return '';
        const enabled = !(item.denied & (1 << field));
        const code = field * 16 + i + 1;
        return `<button type="button" class="settings-reset-button clock-position-button" role="switch" aria-checked="${enabled}"
      title="${enabled ? t('点击撤销权限', 'Revoke access') : t('点击允许访问', 'Allow access')}"
      data-action="widget-${enabled ? 'revoke' : 'grant'}-${code}"><span class="settings-reset-button__label">${label} · ${enabled ? t('开', 'On') : t('关', 'Off')}</span></button>`;
      })
      .join('');
    return `<div class="setting-row"><label title="${h(item.id)}">${h(item.name)} · ${h(item.version)}</label>
    <div class="clock-position">${item.extension ? '' : action('add', t('添加到桌面', 'Add to desktop'))}${item.standalone || item.configurable || (item.slot && item.slot !== 'performance.content@1') ? '<button type="button" class="settings-reset-button" data-plugin-options="' + h(item.id) + '">' + (item.slot ? t('管理扩展', 'Manage') : item.configurable ? t('参数设置', 'Settings') : t('管理实例', 'Instances')) + '</button>' : ''}${action('rollback', t('回滚', 'Roll back'))}${action('uninstall', t('卸载', 'Uninstall'))}</div></div>
    ${access ? `<div class="setting-row"><label>${t('组件权限', 'Permissions')}</label><div class="clock-position">${access}</div></div>` : ''}`;
  });
  const sections = [
    ['desktop', t('桌面组件', 'Desktop widgets')],
    ['dock', t('Dock 扩展', 'Dock extensions')],
    ['island', t('灵动岛扩展', 'Island extensions')],
    ['themes', t('容器主题', 'Container themes')],
  ];
  return sections
    .map(([key, title]) => {
      const content = rows.filter((row, i) => category(entries[i]) === key).join('');
      return content
        ? '<section class="plugin-category"><h3>' + title + '</h3>' + content + '</section>'
        : '';
    })
    .join('');
};
const rendererLabel = (p) => String(p.plugins?.selected ?? 0);
const rendererInfo = (p) => {
  const item = p.plugins?.items[p.plugins.selected - 1];
  if (!item) return '';
  const sources = [item.cpu && 'CPU', item.memory && t('内存', 'Memory'), item.gpu && 'GPU'].filter(
    Boolean,
  );
  return item.id + (sources.length ? ' · ' + t('只读 ', 'Read only ') + sources.join(' / ') : '');
};
const pluginKey = (p) => JSON.stringify(p.plugins?.items ?? []);
const pluginTools = (p, disabled) => {
  const external = (p.plugins?.selected ?? 0) > 1;
  const button = (action, label) =>
    `<button type="button" class="settings-reset-button clock-position-button" data-action="performance-${action}" ${disabled ? 'disabled' : ''}><span class="settings-reset-button__label">${h(label)}</span></button>`;
  return (
    button('install', t('安装插件', 'Install')) +
    (external
      ? button('rollback', t('回滚', 'Roll back')) + button('uninstall', t('卸载', 'Uninstall'))
      : '')
  );
};
const styles = () => [
  ['1', t('样式一', 'Style 1')],
  ['2', t('样式二', 'Style 2')],
  ['3', t('样式三', 'Style 3')],
];
const performanceDefaultWidth = (style) => (style === '2' || style === '3' ? 190 : 400);
// 样式二 and 样式三 are drawn in one colour; 样式一 keeps its own palette.
const colorRow = (p, disabled) =>
  `<div data-performance-color${p.style === '1' || p.plugins?.selected ? ' hidden' : ''}>${settingsColor('performance-color', t('组件颜色', 'Component color'), p.color, disabled)}</div>`;
export function performanceStatus(state) {
  if (state.performanceStatus === 'saving') return '';
  if (state.performanceStatus === 'loading') return t('正在读取设置...', 'Loading settings...');
  if (state.performanceStatus === 'unavailable')
    return t(
      '桌面宿主未连接，性能设置未保存',
      'Desktop host disconnected. Performance settings were not saved.',
    );
  if (state.performanceStatus === 'error')
    return (
      {
        runtime: t(
          '性能组件启动失败，请检查安装文件',
          'Could not start the performance widget. Check the installation files.',
        ),
        layer: t(
          '无法把性能组件放到桌面层，可能有更高权限的覆盖窗口；请关闭后重试',
          'Could not place the performance widget on the desktop layer. A higher-privilege overlay may block it; close it and try again.',
        ),
        save: t(
          '性能设置保存失败，已恢复此前设置，请重试',
          'Could not save performance settings. Previous settings restored. Please try again.',
        ),
        rollback: t(
          '性能组件恢复失败，请重新启用组件',
          'Could not restore the performance widget. Enable it again.',
        ),
      }[state.performanceError] ||
      t(
        '性能配置读取失败，当前使用默认设置；尚未保存',
        'Could not load performance settings. Using defaults; not yet saved.',
      )
    );
  if (state.performance.plugins?.failed)
    return t(
      '插件缺失或运行失败，已使用原生样式。可切回原生后重新选择插件。',
      'The plugin is unavailable. Using the native style. Switch to Native and reselect to retry.',
    );
  if (state.performanceLoadStatus === 'recovered')
    return t(
      '已从备份恢复性能配置，尚未保存到主配置',
      'Performance settings restored from backup; not yet saved to the main configuration.',
    );
  if (state.performanceMaterialStatus === 'transparent-fallback')
    return t('当前使用兼容材质', 'Using a compatible material.');
  return '';
}
export function performanceNotice(state, { previousStatus, hasInlineStatus = false } = {}) {
  if (hasInlineStatus) return null;
  if (['error', 'unavailable', 'recovered'].includes(state.performanceStatus))
    return performanceStatus(state);
  if (state.performanceStatus === 'saved' && previousStatus === 'saving')
    return t('性能设置已应用并保存', 'Performance settings applied and saved');
  return null;
}
export function performancePage(state, tab = 'settings') {
  const description = t(
    '在桌面查看 CPU、GPU、内存与网络状态。',
    'View CPU, GPU, memory and network status on your desktop.',
  );
  const disabled = state.performanceStatus === 'saving',
    p = state.performance;
  const defaultWidth = performanceDefaultWidth(p.style || '1');
  const body =
    tab === 'settings'
      ? settingsGroup(
          `<div data-performance-renderer data-catalog="${h(pluginKey(p))}" ${p.plugins?.items.length ? '' : 'hidden'}>
        <div class="setting-row"><label for="performance-renderer">${t('渲染方式', 'Renderer')}</label>${settingsSelect('performance-renderer', t('渲染方式', 'Renderer'), rendererLabel(p), renderers(p), disabled)}</div>
        <div class="setting-row"><label>${t('本地插件中心', 'Local plugins')}</label><div class="clock-position" data-plugin-tools>${pluginTools(p, disabled)}</div></div>
        <div data-independent-widgets>${widgets(p)}</div>
        <div class="settings-details" data-performance-plugin-info ${p.plugins?.selected ? '' : 'hidden'}>${h(rendererInfo(p))}</div>
      </div>` +
            `<div class="setting-row" data-performance-native ${p.plugins?.selected ? 'hidden' : ''}><label for="performance-style">${t('性能样式', 'Style')}</label>${settingsSelect('performance-style', t('性能样式', 'Style'), p.style || '1', styles(), disabled)}</div>` +
            `<div class="setting-row">${settingsWidgetSize('performance-size', p.width ?? defaultWidth, defaultWidth, disabled, 'performance')}</div>` +
            colorRow(p, disabled) +
            `<div class="setting-row"><label for="performance-material">${t('材质设置', 'Material')}</label>${settingsSelect('performance-material', t('材质设置', 'Material'), p.material, materials(), disabled)}</div>`,
          t('外观', 'Appearance'),
        ) +
        glassSettingsSection('performance') +
        `${settingsReset('performance-reset', disabled)}`
      : `<div class="settings-details"><h3>${t('功能说明', 'About this widget')}</h3><p>${h(description)}</p><p>${t('启用后每秒更新。组件可拖动、调整大小或锁定；关闭后停止采样。暂时无法获取的数据以 -- 显示。', 'Updates once per second while enabled. Drag, resize or lock the widget. Sampling stops when disabled. Unavailable readings are shown as --.')}</p></div>`;
  return settingsFrame({
    title: t('性能', 'Performance'),
    description,
    tab,
    body,
    status: performanceStatus(state),
    error: state.performanceStatus === 'error',
    scope: 'performance',
  });
}
export function syncPerformanceControls(root, state) {
  const disabled = state.performanceStatus === 'saving';
  root.querySelectorAll('[data-action="performance-toggle"]').forEach((button) => {
    button.classList.toggle('checked', state.performance.enabled);
    button.setAttribute('aria-checked', String(state.performance.enabled));
    button.disabled = disabled;
  });
  syncSettingsSelect(
    root,
    'performance-material',
    state.performance.material,
    materials(),
    disabled,
  );
  const p = state.performance;
  const chooser = root.querySelector('[data-performance-renderer]');
  if (chooser) {
    chooser.hidden = !p.plugins?.items.length;
    const options = renderers(p);
    const tools = chooser.querySelector('[data-plugin-tools]');
    const controls = pluginTools(p, disabled);
    if (tools.dataset.controls !== controls) {
      tools.innerHTML = controls;
      tools.dataset.controls = controls;
    }
    if (chooser.dataset.catalog !== pluginKey(p)) {
      chooser.dataset.catalog = pluginKey(p);
      chooser.querySelector('[data-independent-widgets]').innerHTML = widgets(p);
      chooser.querySelector('.setting-select').outerHTML = settingsSelect(
        'performance-renderer',
        t('渲染方式', 'Renderer'),
        rendererLabel(p),
        options,
        disabled,
      );
    }
    syncSettingsSelect(root, 'performance-renderer', rendererLabel(p), options, disabled);
    const info = chooser.querySelector('[data-performance-plugin-info]');
    info.hidden = !p.plugins?.selected;
    info.textContent = rendererInfo(p);
  }
  const native = root.querySelector('[data-performance-native]');
  if (native) native.hidden = !!p.plugins?.selected;
  syncSettingsSelect(root, 'performance-style', state.performance.style || '1', styles(), disabled);
  const defaultWidth = performanceDefaultWidth(state.performance.style || '1');
  syncWidgetSize(
    root,
    'performance-size',
    state.performance.width ?? defaultWidth,
    defaultWidth,
    disabled,
  );
  const color = root.querySelector('[data-performance-color]');
  if (color) color.hidden = state.performance.style === '1' || !!p.plugins?.selected;
  syncSettingsColor(root, 'performance-color', state.performance.color, disabled);
  const reset = root.querySelector('[data-action="performance-reset"]');
  if (reset) reset.disabled = disabled;
  const status = root.querySelector('[data-settings-scope="performance"] .status');
  if (status) {
    status.textContent = performanceStatus(state);
    status.hidden = !status.textContent;
    status.setAttribute('role', state.performanceStatus === 'error' ? 'alert' : 'status');
    status.classList.toggle('error', state.performanceStatus === 'error');
  }
}
