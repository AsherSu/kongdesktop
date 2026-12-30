import { escapeHTML as h } from './dom.js';
import { t } from './localization.js';
import { defaultTemplateCover, validCover } from './cover-image.js';
import { isActive } from './editor/preview.js';
import { hasStyle, styleChoices } from './editor/component-options.js';
import { animateDialog, closeDialog } from './page-motion.js';

const names = {
  clock: ['时钟', 'Clock'],
  calendar: ['日历', 'Calendar'],
  today: ['今日待办', "Today's tasks"],
  island: ['灵动岛', 'Dynamic Island'],
  weather: ['天气', 'Weather'],
  performance: ['性能监控', 'Performance'],
  spectrum: ['音频频谱', 'Spectrum'],
  taskbar: ['任务栏', 'Taskbar'],
  organizer: ['图标收纳', 'Organizer'],
  icons: ['桌面图标', 'Desktop icons'],
  music: ['音乐', 'Music'],
  moments: ['时光', 'Moments'],
  countdown: ['倒数日', 'Countdown'],
  pomodoro: ['番茄钟', 'Pomodoro'],
  almanac: ['黄历', 'Almanac'],
  dock: ['Dock', 'Dock'],
  'calendar-weather': ['日历与天气', 'Calendar & weather'],
  todos: ['待办', 'Tasks'],
  focus: ['专注', 'Focus'],
  system: ['系统', 'System'],
};
const fields = {
  style: ['样式', 'Style'],
  theme: ['主题', 'Theme'],
  material: ['材质', 'Material'],
  locked: ['锁定位置', 'Lock position'],
  scale: ['缩放', 'Scale'],
  alpha: ['不透明度', 'Opacity'],
  color: ['颜色', 'Color'],
  customColor: ['自定义颜色', 'Custom color'],
  textColor: ['文字颜色', 'Text color'],
  panelColor: ['面板颜色', 'Panel color'],
  highlightColor: ['高亮颜色', 'Highlight color'],
  boardView: ['看板视图', 'Board view'],
  city: ['城市', 'City'],
  barGap: ['柱间距', 'Bar gap'],
  barWidth: ['柱宽', 'Bar width'],
  size: ['规格', 'Size'],
  shape: ['形状', 'Shape'],
  hoverDelayMs: ['悬停延迟', 'Hover delay'],
  hoverExpand: ['悬停展开', 'Expand on hover'],
  autoHide: ['自动隐藏', 'Auto-hide'],
  animationSpeed: ['动画速度', 'Animation speed'],
  bounce: ['弹动幅度', 'Bounce amount'],
  expandedLayout: ['展开布局', 'Expanded layout'],
  iconScale: ['图标缩放', 'Icon scale'],
  iconSpacing: ['图标间距', 'Icon gap'],
  edge: ['停靠位置', 'Dock position'],
  bottomOffset: ['距屏幕边缘', 'Distance from edge'],
  showNames: ['显示名称', 'Show names'],
  reflection: ['图标倒影', 'Icon reflection'],
  reflectionRatio: ['倒影比例', 'Reflection ratio'],
  reflectionTransparency: ['倒影透明度', 'Reflection transparency'],
  animation: ['动画', 'Animation'],
  animationDuration: ['动画时长', 'Animation duration'],
  showRunning: ['运行区', 'Running apps'],
  launchpadEnabled: ['启用启动台', 'Enable launchpad'],
  launchpadScale: ['启动台大小', 'Launchpad size'],
  launchpadIconScale: ['启动台图标大小', 'Launchpad icon size'],
  frosted: ['磨砂', 'Frosted'],
  transparent: ['透明', 'Transparent'],
  acrylic: ['亚克力', 'Acrylic'],
  transparentTaskbar: ['透明任务栏', 'Transparent taskbar'],
  autoHideTaskbar: ['自动隐藏', 'Auto-hide'],
  hideBehavior: ['隐藏方式', 'Hide behavior'],
  mode: ['模式', 'Mode'],
  layout: ['布局', 'Layout'],
  enableAutoHide: ['自动隐藏', 'Auto-hide'],
  autoHideDelay: ['隐藏延迟', 'Hide delay'],
  showIconsOnAnyInput: ['输入时恢复', 'Restore on input'],
  manuallyHidden: ['手动隐藏', 'Manually hidden'],
  mediaCount: ['媒体数量', 'Media count'],
  focus: ['专注时长（分钟）', 'Focus (min)'],
  shortBreak: ['短休息（分钟）', 'Short break (min)'],
  longBreak: ['长休息（分钟）', 'Long break (min)'],
  rounds: ['轮数', 'Rounds'],
  autoStart: ['自动开始', 'Auto-start'],
  sound: ['提示音', 'Sound'],
  preset: ['预设', 'Preset'],
  yearly: ['每年重复', 'Repeat yearly'],
  countUp: ['正计时', 'Count up'],
  accent: ['强调色', 'Accent'],
  accentAlpha: ['强调色不透明度', 'Accent opacity'],
};
const choices = {
  none: ['无', 'None'],
  'liquid-glass': ['液态玻璃', 'Liquid glass'],
  'frosted-glass': ['磨砂玻璃', 'Frosted glass'],
  acrylic: ['亚克力', 'Acrylic'],
  capsule: ['胶囊', 'Capsule'],
  standard: ['标准', 'Standard'],
  small: ['小', 'Small'],
  large: ['大', 'Large'],
  solid: ['纯色', 'Solid'],
  expanded: ['展开', 'Expanded'],
  collapsed: ['折叠', 'Collapsed'],
  list: ['列表', 'List'],
  icons: ['图标', 'Icons'],
  all: ['全部', 'All'],
  day: ['日', 'Day'],
  week: ['周', 'Week'],
  month: ['月', 'Month'],
  'fully-hidden': ['完全隐藏', 'Completely hidden'],
  'auto-hide': ['自动隐藏', 'Auto-hide'],
  slow: ['非常慢', 'Very slow'],
  normal: ['常规', 'Normal'],
  fast: ['非常快', 'Very fast'],
  subtle: ['轻微', 'Subtle'],
  bouncy: ['弹动', 'Bouncy'],
  custom: ['自定义', 'Custom'],
  newYear: ['元旦', 'New Year’s Day'],
  springFestival: ['春节', 'Spring Festival'],
  labourDay: ['劳动节', 'Labour Day'],
  dragonBoat: ['端午节', 'Dragon Boat Festival'],
  midAutumn: ['中秋节', 'Mid-Autumn Festival'],
  nationalDay: ['国庆节', 'National Day'],
  christmas: ['圣诞节', 'Christmas'],
  bottom: ['底部', 'Bottom'],
  top: ['顶部', 'Top'],
  left: ['左侧', 'Left'],
  right: ['右侧', 'Right'],
  blue: ['蓝色', 'Blue'],
  green: ['绿色', 'Green'],
  amber: ['琥珀色', 'Amber'],
  rose: ['玫瑰色', 'Rose'],
  purple: ['紫色', 'Purple'],
};
const label = (map, key) => (Object.hasOwn(map, key) ? t(...map[key]) : String(key));
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const pluginSlots = {
  '': ['桌面', 'Desktop'],
  'dock.item@1': ['Dock', 'Dock'],
  'dock.theme@1': ['Dock 主题', 'Dock theme'],
  'island.compact@1': ['灵动岛收起态', 'Compact Island'],
  'island.expanded@1': ['灵动岛展开态', 'Expanded Island'],
  'island.notification@1': ['灵动岛通知', 'Island notifications'],
  'island.theme@1': ['灵动岛主题', 'Island theme'],
};
function validPlugin(p) {
  return (
    p &&
    [p.pluginId, p.packageName, p.name, p.slot].every((v) => typeof v === 'string') &&
    Object.hasOwn(pluginSlots, p.slot) &&
    positive(p.number) &&
    positive(p.order) &&
    (p.slot !== '' ||
      (typeof p.placed === 'boolean' && [p.x, p.y].every(Number.isSafeInteger) && size(p)))
  );
}
export function validDetails(d) {
  return (
    !!d &&
    Array.isArray(d.screens) &&
    d.screens.every(
      (s) =>
        s &&
        typeof s.id === 'string' &&
        typeof s.primary === 'boolean' &&
        [s.x, s.y].every(Number.isSafeInteger) &&
        [s.w, s.h, s.dpi].every(positive),
    ) &&
    Array.isArray(d.wallpapers) &&
    d.wallpapers.every(
      (p) =>
        p &&
        [p.display, p.id, p.title].every((v) => typeof v === 'string') &&
        ['image', 'video'].includes(p.kind) &&
        ['cover', 'contain'].includes(p.fit) &&
        ['local', 'official'].includes(p.source) &&
        Number.isSafeInteger(p.volume) &&
        typeof p.paused === 'boolean' &&
        (p.thumbnail === undefined ||
          (typeof p.thumbnail === 'string' && /^[a-zA-Z0-9+/]+=*$/.test(p.thumbnail))),
    ) &&
    (d.plugins === undefined ||
      (Array.isArray(d.plugins) && d.plugins.length <= 256 && d.plugins.every(validPlugin))) &&
    Array.isArray(d.components) &&
    d.components.every(
      (c) =>
        c &&
        Object.hasOwn(names, c.kind) &&
        Number.isSafeInteger(c.index) &&
        c.index >= 0 &&
        Object.values(c).every(
          (v) => typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v),
        ),
    )
  );
}

function templateCover(item, card = false, coverUrl = '') {
  const custom = coverUrl || validCover(item.cover);
  const label = custom ? t('自选封面', 'Custom cover') : t('默认封面', 'Default cover');
  return `<span class="template-layout template-cover"${card ? ' aria-hidden="true"' : ''}>
    <img src="${h(coverUrl || (custom ? item.cover : defaultTemplateCover))}" alt="${label}" draggable="false" referrerpolicy="no-referrer" ${card ? 'loading="lazy"' : ''}>
  </span>`;
}
export function fallbackTemplateCover(event) {
  const img = event.target;
  if (!img.matches?.('.template-cover img') || img.getAttribute('src') === defaultTemplateCover)
    return;
  img.alt = t('默认封面', 'Default cover');
  img.src = defaultTemplateCover;
}
const positioned = (c) =>
  Number.isFinite(c.x) && Number.isFinite(c.y) && c.placed !== false && c.hasPosition !== false;
const size = (c) => positive(c.width) && positive(c.height);

const taskInfo = (item) =>
  item.todos
    ? t(`含 ${item.count} 条待办`, `Includes ${item.count} tasks`)
    : t('不含待办内容', 'No task data');
export function templateCards(state, { source, page, query, kind }) {
  if (source !== 'local' || page !== 1) return '';
  const term = query.trim().toLocaleLowerCase();
  return (state.desktopTemplates?.items || [])
    .map((item) => {
      const d = item.details;
      if (kind !== 'all' && !d?.wallpapers.some((p) => p.kind === kind)) return '';
      if (
        term &&
        ![item.name, ...(d?.wallpapers || []).map((p) => p.title)].some((v) =>
          v.toLocaleLowerCase().includes(term),
        )
      )
        return '';
      const count = d?.components.filter(isActive).length;
      const plugins = d?.plugins?.length;
      const inUse = state.desktopTemplates.activeId === item.id;
      const deleteLabel = t(`删除「${item.name}」`, `Delete “${item.name}”`);
      return `<article class="kd-template-entry" data-template-entry="${h(item.id)}">
      <button class="wallpaper-card template-card" type="button" data-template-action="details" data-template-id="${h(item.id)}"
      ${inUse ? `aria-describedby="template-active-${h(item.id)}"` : ''}
      aria-haspopup="dialog" title="${h(item.name)} · ${taskInfo(item)}">
      ${templateCover(item, true)}
      <span><strong>${h(item.name)}</strong><small>${t('桌面模板', 'Desktop template')}${d ? ` · ${t(`${count} 个组件`, `${count} widgets`)}` : ''}${plugins ? ` · ${t(`${plugins} 个插件`, `${plugins} plugins`)}` : ''}</small></span>
      </button>
      ${inUse ? `<span class="kd-template-active" id="template-active-${h(item.id)}">${t('正在使用', 'In use')}</span>` : ''}
      <button type="button" class="kd-template-delete" data-template-action="delete" data-template-id="${h(item.id)}"
        aria-label="${h(deleteLabel)}" title="${h(deleteLabel)}"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg></button>
    </article>`;
    })
    .join('');
}

function parameter(kind, key, value) {
  if (typeof value === 'boolean') return value ? t('开启', 'On') : t('关闭', 'Off');
  if ((key === 'style' || key === 'theme') && hasStyle(kind, String(value)))
    return styleChoices(kind).find(([id]) => id === String(value))[1];
  if (key === 'material' && typeof value === 'number')
    value = ['none', 'liquid-glass', 'frosted-glass', 'acrylic'][value] ?? value;
  if (key === 'alpha' || key === 'accentAlpha') return Math.round((value * 100) / 255) + '%';
  if (key === 'edge' && typeof value === 'number')
    value = ['bottom', 'top', 'left', 'right'][value] ?? value;
  if (
    [
      'scale',
      'iconScale',
      'reflectionRatio',
      'reflectionTransparency',
      'launchpadScale',
      'launchpadIconScale',
    ].includes(key)
  )
    return value + '%';
  if (key === 'hoverDelayMs' || key === 'animationDuration') return value + ' ms';
  if (key === 'autoHideDelay') return value + t(' 秒', ' s');
  if (['barGap', 'barWidth', 'bottomOffset', 'iconSpacing'].includes(key)) return value + ' px';
  if (key === 'shape' && value === 'standard') return t('圆角矩形', 'Rounded');
  if (key === 'animationSpeed' && value === 'normal') return t('适中', 'Moderate');
  if (
    ['color', 'accent', 'textColor', 'highlightColor', 'panelColor'].includes(key) &&
    Number.isInteger(value)
  )
    return '#' + value.toString(16).padStart(6, '0').toUpperCase();
  if (key === 'expandedLayout')
    return value
      ? String(value)
          .split(',')
          .map((k) => label(names, k))
          .join(' · ')
      : t('无', 'None');
  return key === 'city' ? String(value) : label(choices, value);
}
export const templateComponentName = (kind) => label(names, kind);
export function templateParameters(c) {
  const rows = [];
  if (positioned(c)) rows.push([t('位置', 'Position'), `X ${c.x} · Y ${c.y} px`]);
  else if (size(c)) rows.push([t('位置', 'Position'), t('自动定位', 'Automatic')]);
  if (size(c)) rows.push([t('尺寸', 'Dimensions'), `${c.width} × ${c.height} DIP`]);
  for (const [key, title] of Object.entries(fields)) {
    if (Object.hasOwn(c, key)) rows.push([t(...title), parameter(c.kind, key, c[key])]);
  }
  return rows;
}
function component(c, i) {
  const rows = templateParameters(c);
  return `<details${!i ? ' open' : ''}><summary><b>${i + 1}</b>${h(label(names, c.kind))}${c.index ? ` · ${c.index + 1}` : ''}</summary>
    ${
      rows.length
        ? `<dl>${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>`
        : `<p>${t('未记录其他参数', 'No additional settings recorded')}</p>`
    }</details>`;
}
function pluginDetails(plugins) {
  if (!plugins?.length) return '';
  const rows = plugins
    .map((p, i) => {
      const name = p.name || p.packageName || p.pluginId;
      const location = p.slot
        ? `${label(pluginSlots, p.slot)} · ${p.order}`
        : positioned(p)
          ? `X ${p.x} · Y ${p.y} px`
          : t('自动定位', 'Automatic');
      return `<details${!i ? ' open' : ''}><summary><b>${i + 1}</b>${h(name)}${!p.name && p.number > 1 ? ` · ${p.number}` : ''}</summary>
      <dl><div><dt>${t('插件 ID', 'Plugin ID')}</dt><dd>${h(p.pluginId)}</dd></div>
      <div><dt>${t('位置', 'Position')}</dt><dd>${h(location)}</dd></div>
      ${size(p) ? `<div><dt>${t('尺寸', 'Dimensions')}</dt><dd>${p.width} × ${p.height} DIP</dd></div>` : ''}</dl></details>`;
    })
    .join('');
  return `<h3>${t('插件与位置', 'Plugins and positions')} · ${plugins.length}</h3>${rows}`;
}
export function detailContent(item, { coverUrl, author, intro, componentKinds } = {}) {
  const overview = `<div class="template-overview"><h3>${t('模板封面', 'Template cover')}</h3>
    ${templateCover(item, false, coverUrl)}
    ${author ? `<section><small>${t('作者', 'By')} · ${h(author)}</small>${h(intro)}</section>` : ''}</div>`;
  const components = item.details?.components.filter(isActive);
  if (!components && !componentKinds)
    return `${overview}<p>${t('此模板暂无详细配置。', 'Details are unavailable for this template.')}</p>`;
  const rows = components
    ? components.map(component).join('')
    : componentKinds
        .map(
          (kind, i) =>
            `<div class="template-component"><b>${i + 1}</b>${h(label(names, kind))}</div>`,
        )
        .join('');
  return `${overview}<div class="template-parameters"><h3>${t('组件与参数', 'Widgets and settings')} · ${(components || componentKinds).length}</h3>
    ${rows || `<p>${t('未启用组件', 'No active widgets')}</p>`}
    ${pluginDetails(item.details?.plugins)}
    ${!components && rows ? `<small>${t('获取后可查看组件参数。', 'Get this template to view widget settings.')}</small>` : ''}</div>`;
}

export function createTemplateDetailDialog(name, body) {
  const dialog = document.createElement('dialog');
  dialog.className = 'template-dialog template-detail';
  dialog.setAttribute('aria-labelledby', 'desktop-detail-title');
  dialog.innerHTML = `<header><div><small>${t('桌面详情 · 仅查看', 'Desktop details · Read only')}</small><h2 id="desktop-detail-title" title="${h(name)}">${h(name)}</h2></div>
    <button type="button" aria-label="${t('关闭', 'Close')}" autofocus>×</button></header>
    <div class="template-detail-body">${body}</div><footer class="template-bar"></footer>`;
  dialog.querySelector('header button').onclick = () => closeDialog(dialog);
  dialog.addEventListener('error', fallbackTemplateCover, true);
  return dialog;
}

export function showTemplateDetails(item, send) {
  if (!item) return;
  const dialog = createTemplateDetailDialog(item.name, detailContent(item));
  dialog.querySelector('footer').innerHTML =
    `<small>${taskInfo(item)}${item.todos ? t('，应用会替换本地待办', ', replaces local tasks on apply') : ''}</small>
    <button type="button" data-template-action="apply">${t('应用到桌面', 'Apply to desktop')}</button>`;
  dialog.querySelector('[data-template-action=apply]').onclick = () => {
    if (send('apply', { id: item.id })) dialog.close();
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  animateDialog(dialog);
}
