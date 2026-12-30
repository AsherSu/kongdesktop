import { compactWidgets } from '../compact-widgets.js';
import {
  expandedWidgets,
  encodeExpandedLayout,
  decodeExpandedLayout,
} from '../expanded-widgets.js';
import { createBridge } from '../bridge.js';
import { pluginDetail, instanceRequest } from './native-plugin.js';
import { createLibrary } from './native-library.js';
import { mountTodoBoards, todoBoardMarkup } from '../todo-board.js';
import { cornerComponents } from '../glass-settings-protocol.js';
import { shortcutLabel, shortcutFromEvent } from '../radial.js';
import { dockSummonShortcutFromEvent } from '../dock.js';

const scope = (id) => (id === 'island' ? 'dynamicIsland' : id);
const grants = [
  'cpu',
  'memory',
  'gpu',
  'network',
  'media',
  'weather',
  'calendar',
  'mediaControl',
  'docker',
  'app',
  'storage',
];
const keys = [
  'system.cpu.read',
  'system.memory.read',
  'system.gpu.read',
  'system.network.read',
  'media.read',
  'weather.read',
  'calendar.read',
  'media.control',
  'docker.read',
  'app.status.read',
  'system.storage.read',
];
const theme = (p) => ['dock.theme@1', 'island.theme@1'].includes(p.slot);
const renderer = (p) => p.slot === 'performance.content@1' || (!p.standalone && !p.slot);
const caps = {
  clock: 16,
  calendar: 16,
  performance: 16,
  weather: 16,
  todayTodo: 32,
  almanac: 16,
  moments: 16,
  countdown: 16,
  pomodoro: 16,
  spectrum: 16,
  organizer: 64,
};

// The offline design and UI test fixture never receive this capability.
export function attach(webview) {
  function handshake({ data }) {
    if (data?.version !== 1 || data.type !== 'hub-native') return;
    webview.removeEventListener('message', handshake);
    window.nativeLocal = connect(webview);
    if (page === 0) render();
  }
  webview.addEventListener('message', handshake);
}

function connect(webview) {
  const bridge = createBridge(webview);
  function selfCheck() {
    return new Promise((resolve) => {
      function finish(checks) {
        clearTimeout(timer);
        unsubscribe();
        resolve(checks);
      }
      const unsubscribe = bridge.subscribe((m) => {
        if (
          m.type === 'diagnostic-report-state' &&
          m.action === 'self-check' &&
          m.status !== 'working'
        )
          finish(m.status === 'done' ? m.checks : null);
      });
      const timer = setTimeout(() => finish(null), 30000);
      if (!bridge.diagnosticReport('self-check')) finish(null);
    });
  }
  const { fields, group, line, controls, select, range, toggle, action, material } =
    builtinSettings;
  const system = Object.keys(meta).filter(isSystemComponent);
  const state = new Map();
  let instances = [],
    limits = {},
    panel,
    glass = {},
    notifications,
    toolsState,
    frame;
  const packages = () =>
    (state.get('performance')?.plugins?.items || [])
      .map((p, i) => ({ ...p, index: i + 1 }))
      .filter((p) => !p.id.startsWith('kong.'));
  const installed = (id) => packages().find((p) => p.id === id);
  const list = (id) => instances.filter((i) => i.pluginId === id);
  const send = (payload) =>
    webview.postMessage({ version: 1, scope: 'plugin-options', ...payload });
  const inventory = () => send({ action: 'inventory' });
  const plugin = pluginDetail(send);
  const paused = new Map(),
    pending = new Set();
  const capacity = (id, p) => (p ? (limits[id] ?? (p.standalone ? 4 : 1)) : caps[id] || 1);
  const checked = (ok) => {
    if (!ok) toast('参数无效或客户端不可用');
  };
  const boards = mountTodoBoards(main, { bridge, notify: () => toast('待办事项未能保存') });
  for (const href of ['plugin-settings.css', 'todo-board.css']) {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = href;
    document.head.append(css);
  }
  function refresh() {
    if (frame || page !== 0) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      if (page !== 0) return;
      if (partDetail) {
        if (
          panel?.isConnected ||
          main.querySelector('[data-todo-board]') ||
          main.querySelector(':active:is(input[type=range])')
        )
          return;
        render();
      } else {
        const root = $('#local-results');
        if (root) root.innerHTML = results();
      }
    });
  }
  const library = createLibrary(bridge, packages, refresh);
  const name = (id) => installed(id)?.name || title(id);
  const art = (id) =>
    installed(id)
      ? '<span class="cover package-icon">' + icon('box') + '</span>'
      : skinTargets.includes(id)
        ? skinCover(id, 'base')
        : sample(id);
  function enabled(id) {
    const p = installed(id);
    return p
      ? renderer(p)
        ? state.get('performance').plugins.selected === p.index
        : list(id).some((i) => i.enabled)
      : !!state.get(id)?.enabled;
  }
  function instanceCount(id) {
    if (installed(id)) return list(id).filter((i) => i.enabled).length;
    return enabled(id) ? state.get(id).instances || 1 : 0;
  }
  function available() {
    return [
      ...system,
      ...packages()
        .filter((p) => !theme(p))
        .map((p) => p.id),
    ];
  }
  function components() {
    const matched = available().filter((id) =>
      matchesText(query, name(id), id, installed(id) ? '本地组件 功能组件' : '系统内置 系统组件'),
    );
    const { items, toolbar } = stockView(matched);
    const body = paged('stock', items, (ids) => {
      if (!ids.length) return '<div class="empty">当前筛选没有匹配的组件</div>';
      return (
        '<div class="stock head"><span>组件名称</span><span>实例数 / 上限</span><span>开关</span><span></span></div>' +
        ids
          .map((id) => {
            const label = esc(name(id)),
              on = enabled(id),
              p = installed(id),
              v = state.get(id);
            const count = instanceCount(id);
            const status = !p && !v ? '读取中' : on ? '已开启' : '已关闭';
            const max = capacity(id, p);
            const step = (delta, text, sign, blocked) =>
              `<button aria-label="${label}${text}一个实例" data-act="step:${id}:${delta}" ${blocked || pending.has(id) || (!p && !v) ? 'disabled' : ''}>${sign}</button>`;
            const counter =
              max === 1
                ? '<span class="alone">单实例</span>'
                : `<div class="counter">${step(-1, '减少', '−', !count)}<b>${count}<small> / ${max}</small></b>${step(1, '增加', '+', count >= max)}</div>`;
            const control = power(label + '开关', 'power:' + id, on).replace(
              '<button ',
              !p && !v ? '<button disabled ' : '<button ',
            );
            return `<div class="stock"><button class="pick" aria-label="查看${label}详情" data-act="pick:${id}">${art(id)}
          <span><b>${label}</b><small><span class="${on ? 'live' : 'idle'}">${status}</span><span class="source"> · ${p ? '功能组件' : '系统内置'}</span></small></span></button>
          ${counter}${control}${icon('go')}</div>`;
          })
          .join('')
      );
    });
    return localInventory(toolbar, body);
  }
  function skins() {
    const targets = skinFilter ? [skinTargets[skinFilter - 1]] : skinTargets;
    const items = targets
      .flatMap((target) => {
        const options = packages().filter((p) => p.slot === target + '.theme@1');
        return [{ id: 'base', name: '系统默认' }, ...options].map((p) => ({
          ...p,
          target,
          chosen: p.id === 'base' ? !options.some((t) => enabled(t.id)) : enabled(p.id),
        }));
      })
      .filter((p) => matchesText(query, p.name, p.id, cat(p.target), p.version));
    return skinInventory(
      items,
      (rows) =>
        `<div class="works skin-grid">${
          rows
            .map(({ name, id, target, chosen }) => {
              const command = 'dress:' + target + ':' + id;
              return `<article><button class="artwork" aria-label="应用${cat(target)} · ${esc(name)}" aria-pressed="${chosen}" data-act="${command}" ${chosen ? 'disabled' : ''}>${skinCover(target, 'base')}</button>
          <div class="work-heading"><div><h3>${esc(name)}</h3><small>${cat(target)} · ${id === 'base' ? '系统内置' : '本地安装'}</small></div>
          ${act((chosen ? tag('使用中', 'check') : btn('应用', command, 'mini')) + (id === 'base' ? '' : btn('卸载', 'uninstall:' + id, 'remove-action', 'trash')))}</div></article>`;
            })
            .join('') || '<div class="blank">没有匹配的皮肤</div>'
        }</div>`,
    );
  }
  function results() {
    return localTab === 2
      ? components()
      : localTab === 3
        ? skins()
        : library.results(localTab === 1);
  }
  function open(id, fromTray = false, tab = 0) {
    if (!available().includes(id)) return;
    if (fromTray) {
      query = '';
      selectStockPage(available(), id);
    }
    stockScroll = fromTray ? 0 : scrollY;
    plugin.clear();
    pick = id;
    slot = 0;
    section = tab;
    localTab = 2;
    partDetail = true;
    page = 0;
    render();
    window.scrollTo(0, 0);
    main.querySelector('h1')?.focus({ preventScroll: true });
  }
  function island(v) {
    if (section === 1) return todoBoardMarkup('island');
    if (section === 2) {
      if (!notifications) return '<small>正在读取通知设置…</small>';
      const labels = {
        waterEnabled: '喝水提醒',
        standEnabled: '久坐提醒',
        sleepEnabled: '睡眠提醒',
        offWorkEnabled: '下班提醒',
        weatherSevere: '恶劣天气',
        weatherRain: '降雨提醒',
        weatherTemperatureDrop: '降温提醒',
        messagesQQ: 'QQ',
        messagesWeChat: '微信',
        ideaEnabled: 'IDEA',
        clionEnabled: 'CLion',
        dockerEnabled: 'Docker',
        codexEnabled: 'Codex',
        updateEnabled: '版本更新',
      };
      return group(
        '通知与提醒',
        controls(
          Object.entries(labels).map(([k, l]) => toggle(k, l)),
          notifications,
        ) +
          controls(
            [
              range('waterIntervalMinutes', '喝水间隔', 15, 240, '分'),
              range('waterGoal', '每日目标', 1, 20, '杯'),
              range('standIntervalMinutes', '久坐间隔', 15, 240, '分'),
              range('temperatureDropDegrees', '降温幅度', 1, 15, '℃'),
              action('authorize', '授权通知'),
            ],
            notifications,
          ),
      );
    }
    if (section === 3)
      return toolsState
        ? group(
            '工具',
            controls(
              [
                toggle('clipboardEnabled', '剪贴板历史'),
                range('clipboardLimit', '保存条数', 1, 1000, '条'),
                toggle('stashEnabled', '暂存区'),
              ],
              toolsState.preferences,
            ) + line('暂存文件', toolsState.stashCount + ' 项'),
          )
        : '正在读取工具设置…';
    if (section === 0) {
      const options = Object.fromEntries(
        compactWidgets.flatMap((item, i) => (item ? [[i, item[1]]] : [])),
      );
      const active = decodeExpandedLayout(v.expandedLayout) ?? [0];
      const cards = [0, 1, 4, 5, 3, 6]
        .map((i) =>
          line(
            expandedWidgets[i][1],
            power(expandedWidgets[i][1], 'expandCard:' + i, active.includes(i)),
          ),
        )
        .join('');
      return (
        group(
          '收起时',
          controls(
            [select('leftWidget', '左侧内容', options), select('rightWidget', '右侧内容', options)],
            v,
          ),
        ) +
        group('展开时 · 最多 5 项', cards) +
        group(
          '显示样式',
          controls(
            [
              select('clockStyle', '时钟', {
                simple: '简约',
                progress: '进度',
                digital: '数字',
                date: '日期',
                flip: '翻页',
                pixel: '像素',
              }),
              select('calendarStyle', '日历', { default: '默认', 'chinese-almanac': '黄历' }),
              select('countdownStyle', '倒数日', { standard: '标准', violet: '紫罗兰' }),
              action(v.expanded ? 'collapse' : 'expand', v.expanded ? '收起灵动岛' : '展开灵动岛'),
            ],
            v,
          ),
        )
      );
    }
    return (
      group(
        '外观与布局',
        controls(
          [
            select('shape', '外形', { standard: '贴顶', capsule: '胶囊' }),
            material,
            select('size', '尺寸', { small: '小', standard: '标准', large: '大' }),
            select('screen', '显示器', {
              0: '全部屏幕',
              ...Object.fromEntries((v.screens || [1]).map((n) => [n, '屏幕 ' + n])),
            }),
            select('animationSpeed', '动画速度', { slow: '慢', normal: '适中', fast: '快' }),
            select('bounce', '弹动', { subtle: '轻微', normal: '常规', bouncy: '弹动' }),
          ],
          v,
        ),
      ) +
      group(
        '交互',
        controls(
          [
            toggle('hover', '悬停展开'),
            range('hoverDelayMs', '悬停延迟', 100, 1000, 'ms', 300),
            toggle('autoHide', '自动隐藏'),
            toggle('autoPopupEnabled', '自动弹出'),
            toggle('hideFullscreen', '全屏时隐藏'),
            toggle('topmost', '保持置顶'),
            toggle('locked', '锁定位置'),
          ],
          v,
        ),
      )
    );
  }
  function params(id, v) {
    if (id === 'island') return island(v);
    if (id === 'dock') return dockSettings();
    if (id === 'todayTodo' && section === 1) return todoBoardMarkup();
    const slots = v.instances > 1 ? line('当前实例', controlsForInstances(v)) : '';
    const values = {
      ...v,
      ...v[v.style],
      size: v.scale,
      transparent: v.transparentTaskbar,
      autoHide: id === 'icons' ? v.enableAutoHide : v.autoHideTaskbar,
      delay: v.autoHideDelay,
      restoreOnInput: v.showIconsOnAnyInput,
    };
    let rows = controls(fields[id], values);
    if (id === 'radial') rows += line('当前快捷键', esc(shortcutLabel(v.shortcutCode) || '未设置'));
    if (id === 'moments')
      rows += v.items
        .map((item, i) =>
          line(
            esc(item.name || item.title || '照片 ' + (i + 1)),
            btn('移除', 'photo:' + (i + 1), 'remove-action'),
          ),
        )
        .join('');
    if (id === 'notes') rows += line('便签数量', String(v.notes.length));
    if (id === 'performance')
      rows += controls(
        [
          select('renderer', '内容来源', {
            0: '系统默认',
            ...Object.fromEntries(
              packages()
                .filter(renderer)
                .map((p) => [p.index, p.name]),
            ),
          }),
        ],
        { renderer: v.plugins?.selected || 0 },
      );
    if (v.width && v.height) rows += line('当前尺寸', v.width + ' × ' + v.height);
    return group(name(id) + '设置', slots + rows);
  }
  function controlsForInstances(v) {
    return choices(
      Array.from({ length: v.instances }, (_, i) => '实例 ' + (i + 1)),
      v.instance - 1,
      'slot',
    );
  }
  function detail() {
    const id = pick,
      v = state.get(id),
      p = installed(id);
    const back = btn('返回组件列表', 'return', 'plain', 'back');
    if (p) {
      const on = enabled(id),
        n = list(id).filter((i) => i.enabled).length;
      return `<section class="inspect component-detail" aria-label="组件详情">
        ${row(back + act(btn('卸载', 'uninstall:' + id, 'remove-action', 'trash')), 'part-back')}
        <div class="part-summary">${art(id)}<div><h1 tabindex="-1">${esc(p.name)}</h1><small>功能组件 · v${esc(p.version)}</small></div>
        ${act(`<span class="${on ? 'live' : 'idle'}">${on ? (n || 1) + ' 个实例运行中' : '已关闭'}</span>` + power(esc(p.name) + '开关', 'power:' + id, on))}</div>
        ${choices(['组件参数', '运行诊断'], section, 'section', 'tabs')}
        <div class="part-settings" data-plugin-detail>正在读取组件参数…</div></section>`;
    }
    if (!v) return back + '<h1 tabindex="-1">正在读取组件设置…</h1>';
    const tabs =
      id === 'island'
        ? ['首页', '待办', '通知', '工具', '设置', '详情']
        : id === 'dock'
          ? ['外观与布局', '动画与启动台', '显示与唤出', '运行诊断']
          : id === 'todayTodo'
            ? ['组件参数', '待办', '运行诊断']
            : ['组件参数', '运行诊断'];
    const diagnostic = section === tabs.length - 1;
    const reset =
      !diagnostic &&
      !['music', 'notes'].includes(id) &&
      !(id === 'island' && [1, 3].includes(section))
        ? btn('重置参数', 'reset', 'plain', 'undo')
        : '';
    let body = diagnostic
      ? group(
          '运行诊断',
          line(
            '当前状态',
            v.error
              ? esc(v.error)
              : v.running === false
                ? '未运行'
                : v.enabled
                  ? '已开启'
                  : '已关闭',
          ) +
            line('实例数', String(v.enabled ? v.instances || 1 : 0)) +
            line('来源', '系统内置'),
        )
      : params(id, v);
    const g = glass[scope(id)];
    if (g && !section && id !== 'dock') {
      const list = cornerComponents.includes(scope(id))
        ? [range('cornerRadius', '圆角', 0, 48, 'px')]
        : [];
      if (v.material === 'acrylic')
        list.push(
          range('acrylicOpacity', '不透明度', 0, 100),
          range('acrylicBlur', '模糊', 0, 100),
          range('acrylicGrain', '颗粒', 0, 100),
        );
      if (v.material === 'frosted-glass')
        list.push(
          range('frostTint', '着色', 0, 100),
          range('frostBlur', '模糊', 0, 100),
          range('frostBrightness', '亮度', 0, 100),
        );
      if (v.material === 'liquid-glass')
        list.push(range('blurRadius', '模糊半径', 1, 200, 'px'), toggle('blurEdge', '模糊边缘'));
      if (list.length) body += group('外形与材质', controls(list, g));
    }
    return `<section class="inspect component-detail" aria-label="组件详情">${row(back + act(reset), 'part-back')}
      <div class="part-summary">${art(id)}<div><h1 tabindex="-1">${esc(name(id))}</h1><small>系统内置</small></div>
      ${act(`<span class="${v.enabled ? 'live' : 'idle'}">${v.enabled ? (caps[id] ? v.instances + ' 个实例运行中' : '已开启') : '已关闭'}</span>` + power(name(id) + '开关', 'power:' + id, v.enabled))}</div>
      ${choices(tabs, section, 'section', 'tabs')}<div class="part-settings">${body}</div></section>`;
  }
  function mounted() {
    bridge.send(
      'window',
      page === 0 && localTab === 1 && !partDetail ? 'dropzone-local' : 'dropzone-none',
    );
    if (panel && !panel.isConnected) {
      plugin.unmount();
      panel = null;
    }
    if (page !== 0 || !partDetail) return;
    panel = main.querySelector('[data-plugin-detail]');
    if (panel) plugin.mount(panel);
    if (pick === 'island' && section === 3 && !toolsState) bridge.islandTools('snapshot');
  }
  function set(key, value, id = pick) {
    if (['screen', 'instance', 'renderer', 'leftWidget', 'rightWidget'].includes(key))
      value = Number(value);
    if (key === 'runningPreview') value = value === 'preview';
    if (key === 'shortcut' && id === 'dock') {
      key = 'summonShortcut';
      value = value || 0;
    }
    if (id === 'radial' && key === 'shortcut') {
      const button = main.querySelector('[data-builtin="shortcut"]');
      button.focus();
      button.textContent = '请按下组合键';
      button.onblur = () => {
        bridge.send('radial', 'capture', false);
        button.textContent = '设置快捷键';
        button.onkeydown = null;
      };
      button.onkeydown = (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (e.key === 'Escape') return button.blur();
        const code = shortcutFromEvent(e);
        if (code !== null) {
          button.blur();
          checked(bridge.send('radial', 'shortcut', code));
        }
      };
      return checked(bridge.send('radial', 'capture', true));
    }
    if (id === 'music')
      return checked(
        bridge.musicDesktop(key === 'enabled' ? 'setEnabled' : 'setMaterial', { value }),
      );
    if (id === 'notes')
      return checked(key === 'enabled' ? bridge.notes('setActive', { value }) : bridge.notes(key));
    if (id === 'island' && key !== 'enabled') {
      if (section === 2)
        return checked(
          bridge.islandNotifications(
            ['reset', 'authorize'].includes(key) ? key : 'set',
            value === undefined ? {} : { key, value },
          ),
        );
      if (section === 3) return checked(bridge.islandTools('set', { key, value }));
    }
    const component = scope(id);
    if (Object.hasOwn(glass[component] || {}, key))
      return checked(bridge.glassSettings('set', { component, key, value, final: true }));
    if (id === 'spectrum' && ['barWidth', 'barGap'].includes(key))
      return checked(bridge.send(id, state.get(id).style, key, value));
    checked(value === undefined ? bridge.send(component, key) : bridge.send(component, key, value));
  }
  function dock() {
    const d = state.get('dock');
    if (!d) return null;
    const screens = Object.fromEntries(
      Array.from({ length: d.screenCount || 1 }, (_, i) => [i + 1, '屏幕 ' + (i + 1)]),
    );
    return {
      ...d,
      screen: String(d.screen || 0),
      screenOptions: { ...screens, 0: '全部屏幕' },
      runningPreview: d.runningPreview ? 'preview' : 'icon',
      cornerRadius: glass.dock?.cornerRadius ?? 22,
      shortcut: shortcutLabel(d.summonShortcutCode) || '',
    };
  }
  function changeInstances(p, delta) {
    const id = p.id;
    if (pending.has(id)) return;
    const rows = list(id),
      active = rows.filter((i) => i.enabled);
    const request = (item, action) =>
      send({
        id,
        packageVersion: p.version,
        ...(item ? instanceRequest(item, action) : { action: 'add' }),
      });
    if (delta) {
      if ((delta < 0 && !active.length) || (delta > 0 && active.length >= capacity(id, p))) return;
      pending.add(id);
      if (delta > 0)
        request(
          rows.find((i) => !i.enabled),
          'enable',
        );
      else request(active.at(-1), 'disable');
    } else if (active.length) {
      paused.set(id, new Set(active.map((i) => i.instanceId)));
      active.forEach((i) => request(i, 'disable'));
    } else {
      const last = paused.get(id);
      const restore = last ? rows.filter((i) => last.has(i.instanceId)) : rows;
      if (restore.length) restore.forEach((i) => request(i, 'enable'));
      else request(rows[0], 'enable');
    }
  }
  function togglePlugin(p) {
    if (renderer(p))
      return checked(bridge.send('performance', 'renderer', enabled(p.id) ? 0 : p.index));
    changeInstances(p, 0);
  }
  function handle(k, id, extra) {
    if (page !== 0) return false;
    if (library.handle(k, id, extra)) return true;
    switch (k) {
      case 'pick':
        open(id);
        break;
      case 'file':
        checked(bridge.send('performance', 'install'));
        break;
      case 'step': {
        const p = installed(id);
        if (p) changeInstances(p, Number(extra));
        else if (caps[id] && state.has(id)) checked(bridge.stepInstance(id, extra === '1'));
        break;
      }
      case 'slot':
        if (installed(pick)) plugin.choose(Number(id));
        else if (partDetail && caps[pick]) set('instance', Number(id) + 1);
        break;
      case 'power': {
        const p = installed(id);
        if (p) togglePlugin(p);
        else if (state.has(id)) set('enabled', !enabled(id), id);
        break;
      }
      case 'expandCard': {
        if (pick !== 'island' || !partDetail) break;
        const cards = decodeExpandedLayout(state.get('island').expandedLayout) ?? [0],
          index = Number(id);
        const updated = cards.includes(index)
          ? cards.filter((i) => i !== index)
          : [...cards, index];
        if (updated.length > 5) toast('最多选择 5 项');
        else set('expandedLayout', encodeExpandedLayout(updated));
        break;
      }
      case 'reset':
        if (partDetail && !installed(pick)) set('reset');
        break;
      case 'photo':
        if (pick === 'moments') checked(bridge.send('moments', 'remove', Number(id)));
        break;
      case 'uninstall': {
        const p = installed(id);
        if (p) checked(bridge.send('widget', 'uninstall', p.index));
        break;
      }
      case 'dress': {
        const p = packages().find(
          (p) =>
            p.slot === id + '.theme@1' &&
            (extra === 'base' ? enabled(p.id) : p.id === extra && !enabled(p.id)),
        );
        if (p) send({ id: p.id, action: 'toggle' });
        break;
      }
      default:
        return false;
    }
    return true;
  }
  function updatePermissions() {
    const input = $('#access-filter');
    if (input) input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function permission(id, key, allow) {
    const i = keys.indexOf(key),
      p = installed(id);
    if (p && i >= 0 && p[grants[i]])
      checked(bridge.send('widget', allow ? 'grant' : 'revoke', 16 * i + p.index));
  }
  webview.addEventListener('message', ({ data }) => {
    if (data?.type === 'plugin-inventory' && Array.isArray(data.instances)) {
      instances = data.instances;
      limits = data.limits ?? limits;
      if (!partDetail && localTab >= 2) refresh();
      updatePermissions();
    }
    if (data?.type !== 'plugin-options') return;
    if (data.id) pending.delete(data.id);
    else pending.clear();
    if (!data.ok)
      toast(data.error === 'slot-full' ? '实例数量已达上限' : '本地组件操作失败，请检查组件状态');
    if (!Array.isArray(data.instances)) {
      if (panel?.isConnected) panel.textContent = '无法读取组件参数';
      else refresh();
      return;
    }
    if (data.managed) {
      instances = instances
        .filter((i) => i.pluginId !== data.id)
        .concat(data.instances.map((i) => ({ ...i, pluginId: data.id })));
      if (!partDetail) refresh();
    }
    plugin.receive(data);
    inventory();
  });
  bridge.subscribe((m) => {
    if (m.type === 'visibility') {
      if (!m.visible) {
        library.end();
        if (m.generation) bridge.lifecycle('cleanup', m.generation);
      } else {
        inventory();
        bridge.desktopTemplates('list');
      }
      return;
    }
    if (m.type === 'navigate') {
      if (m.page === 'applicationSettings') {
        hub.settings();
        const index = { general: 0, performance: 1, support: 3, diagnostics: 3, about: 4 }[
          m.section
        ];
        if (index !== undefined)
          document.querySelector('#preferences [data-page-index="' + index + '"]')?.click();
      } else
        open(
          m.page === 'dynamicIsland' ? 'island' : m.page,
          true,
          m.section === 'notifications' ? 2 : 0,
        );
      return;
    }
    if (m.type === 'desktop-templates' || m.type === 'wallpaper-state') return library.receive(m);
    if (m.type === 'todo-board-state') return boards.receive(m);
    if (m.type === 'glass-settings-state') {
      glass = m.components;
      if (partDetail && glass[scope(pick)]) refresh();
      return;
    }
    if (m.type === 'island-notifications-state' || m.type === 'island-tools-state') {
      if (m.type === 'island-notifications-state') notifications = m.preferences;
      else toolsState = m;
      if (m.error) toast('设置未保存 · ' + m.error);
      if (partDetail && pick === 'island' && [2, 3].includes(section)) refresh();
      return;
    }
    const id =
      {
        settings: 'clock',
        'calendar-settings': 'calendar',
        'dynamicIsland-state': 'island',
        'music-desktop-state': 'music',
      }[m.type] || m.type.replace(/-state$/, '');
    if (!system.includes(id)) return;
    const old = state.get(id);
    const next = { ...m, ...m.clock, ...m.calendar };
    if (old && m.type === 'performance-state' && !m.plugins) next.plugins = old.plugins;
    state.set(id, next);
    if (old && m.error && m.result !== 'snapshot') toast('操作失败 · ' + m.error);
    if (id === 'performance' && JSON.stringify(old?.plugins) !== JSON.stringify(next.plugins)) {
      inventory();
      if (panel?.isConnected && installed(pick) && renderer(installed(pick)))
        send({ id: pick, action: 'get' });
      if (partDetail && !isSystemComponent(pick) && !installed(pick)) return returnToStock();
    }
    if (old?.enabled !== next.enabled) updatePermissions();
    if (partDetail && pick === id) {
      // The timer ticks once a second. A tick must not replace a focused editor.
      const changed = Object.keys(next).some(
        (key) =>
          !['remaining', 'result', 'saved'].includes(key) &&
          JSON.stringify(old?.[key]) !== JSON.stringify(next[key]),
      );
      if (changed) refresh();
    } else if (
      !partDetail &&
      localTab >= 2 &&
      (!old ||
        old.enabled !== next.enabled ||
        old.instances !== next.instances ||
        id === 'performance')
    )
      refresh();
  });
  bridge.desktopTemplates('list');
  bridge.wallpaper('snapshot');
  inventory();
  return {
    results,
    detail,
    mounted,
    handle,
    set,
    open,
    dock,
    dockSummonShortcutFromEvent,
    enabled,
    art,
    name,
    permission,
    selfCheck,
    openLogs: () => bridge.diagnosticReport('open-logs'),
    componentCounts: () =>
      available()
        .filter((id) => state.has(id) || installed(id))
        .map((id) => [name(id), instanceCount(id)]),
    ids: () => [...system, ...packages().map((p) => p.id)],
    keys: (id) => keys.filter((key, i) => installed(id)?.[grants[i]]),
    granted: (id, key) => !(installed(id)?.denied & (1 << keys.indexOf(key))),
  };
}
