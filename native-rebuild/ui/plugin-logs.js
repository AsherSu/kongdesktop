import { t } from './localization.js';
import { escapeHTML as h } from './dom.js';

const webview = globalThis.chrome?.webview;
const capacity = 300;
const history = [];
const cleared = new Map();
let cursor = 0,
  timer,
  visible = false,
  view,
  pluginId = '';

const messages = {
  started: ['插件进程已启动', 'Plugin process started'],
  ready: ['首帧已渲染', 'First frame rendered'],
  paused: ['已暂停渲染', 'Rendering paused'],
  resumed: ['已恢复渲染', 'Rendering resumed'],
  stopped: ['插件进程已停止', 'Plugin process stopped'],
  'settings-saved': ['插件设置已保存', 'Plugin settings saved'],
  'settings-failed': ['未能保存插件设置', 'Could not save plugin settings'],
  subscriptions: ['订阅已更新', 'Subscriptions changed'],
  granted: ['已授予权限', 'Permission granted'],
  revoked: ['已撤销权限', 'Permission revoked'],
  recovered: ['已恢复到上一版本', 'Previous version restored'],
  'recovery-failed': ['无法恢复到上一版本', 'Failed to restore previous version'],
  'start-failed': ['无法启动插件进程', 'Could not start plugin process'],
  'load-failed': [
    '加载插件失败，请检查运行环境和版本',
    'Could not load plugin. Check runtime and version',
  ],
  'update-failed': ['处理插件更新失败', 'Failed to process plugin update'],
  'response-failed': ['插件进程退出或响应异常', 'Plugin exited or returned an invalid response'],
  'invalid-frame': ['渲染数据无效', 'Invalid render data'],
  'storage-failed': ['保存插件状态失败', 'Could not save plugin state'],
  'invalid-action': ['插件请求的操作无效', 'Invalid plugin action'],
  timeout: ['插件响应超时，进程已终止', 'Plugin timed out and was terminated'],
  PERMISSION_DENIED: ['缺少媒体控制权限', 'Media control permission denied'],
  INVALID_CONTEXT: ['媒体控制需要用户操作', 'Media control requires a user gesture'],
  PREVIEW_ONLY: ['预览中无法控制媒体', 'Media control unavailable in preview'],
  NO_SESSION: ['没有可控制的媒体会话', 'No active media session'],
};

function message(entry, subscriptions) {
  if (entry.event === 'console') return entry.text;
  const labels = messages[entry.event];
  const text = Array.isArray(labels) ? t(...labels) : entry.event;
  return entry.subscriptions || entry.event === 'subscriptions'
    ? text + ' · ' + subscriptions(entry.subscriptions)
    : text;
}

function poll() {
  if (!view?.root.isConnected) {
    syncPolling();
    return;
  }
  webview?.postMessage({
    version: 1,
    scope: 'plugin-options',
    action: 'logs',
    pluginId,
    after: cursor,
  });
}

function syncPolling() {
  const live = visible && view?.root.isConnected && view.expanded && !view.paused;
  if (live && !timer) {
    timer = setInterval(poll, 1000);
    poll();
  } else if (!live && timer) {
    clearInterval(timer);
    timer = undefined;
  }
}

export function setPluginLogsVisible(value) {
  visible = value;
  syncPolling();
}

export function refreshPluginLogs() {
  if (timer) poll();
}

export function openInternalLogs(id) {
  if (!view?.root.isConnected) return;
  view.select(id);
  view.root.scrollIntoView({ block: 'nearest' });
}

webview?.addEventListener('message', ({ data }) => {
  if (
    data?.type !== 'plugin-logs' ||
    (data.pluginId ?? '') !== pluginId ||
    !Array.isArray(data.entries) ||
    !timer
  )
    return;
  const added = [];
  for (const entry of data.entries) {
    if (
      pluginId
        ? entry.pluginId !== pluginId || entry.event !== 'console'
        : entry.event === 'console'
    )
      continue;
    if (!Number.isSafeInteger(entry.id) || entry.id <= cursor) continue;
    cursor = entry.id;
    added.push(entry);
  }
  if (!added.length) return;
  history.push(...added);
  if (history.length > capacity) history.splice(0, history.length - capacity);
  view.render(added);
  if (
    !pluginId &&
    added.some(
      (e) =>
        e.level === 'error' ||
        ['ready', 'paused', 'resumed', 'stopped', 'subscriptions', 'recovered'].includes(e.event),
    )
  ) {
    view.requestInventory();
  }
});

export function showPluginLogs(root, match, subscriptions, requestInventory, plugins) {
  if (!root) {
    view = null;
    syncPolling();
    return;
  }
  if (view?.root === root) {
    view.match = match;
    view.updatePlugins(plugins);
    view.render();
    return;
  }
  const levels = {
    all: t('全部', 'All'),
    debug: t('调试', 'Debug'),
    info: t('信息', 'Info'),
    warn: t('警告', 'Warning'),
    error: t('错误', 'Error'),
  };
  const title = t('实时日志', 'Live logs');
  const previous = view?.root.isConnected ? view : null;
  view = {
    root,
    match,
    requestInventory,
    expanded: previous?.expanded ?? false,
    paused: previous?.paused ?? false,
    level: previous?.level ?? 'all',
  };
  root.innerHTML =
    '<button class="pc-log-toggle" aria-controls="pc-log-panel"><strong>' +
    title +
    '</strong>' +
    '<span class="pc-log-source"></span><span class="pc-log-count"></span>' +
    '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>' +
    '<div id="pc-log-panel" hidden><div class="pc-log-tools"><select data-log-source aria-label="' +
    t('日志来源', 'Log source') +
    '"></select>' +
    '<div role="group" aria-label="' +
    t('日志级别', 'Log level') +
    '">' +
    Object.entries(levels)
      .map(([key, label]) => '<button data-log-level="' + key + '">' + label + '</button>')
      .join('') +
    '</div><button data-log-pause></button><button data-log-clear>' +
    t('清空视图', 'Clear view') +
    '</button></div><div class="pc-log-body" role="log" tabindex="0" aria-label="' +
    title +
    '"></div></div>';
  const toggle = root.querySelector('.pc-log-toggle');
  const panel = root.querySelector('#pc-log-panel');
  const selector = root.querySelector('[data-log-source]');
  const body = root.querySelector('.pc-log-body');
  const pause = root.querySelector('[data-log-pause]');
  const count = root.querySelector('.pc-log-count');
  const updatePause = () => {
    pause.textContent = view.paused ? t('继续', 'Resume') : t('暂停', 'Pause');
  };
  function selectStream(id) {
    if (id === pluginId) return;
    history.length = 0;
    pluginId = id;
    cursor = cleared.get(id) ?? 0;
    view.level = 'all';
    view.paused = false;
    updatePause();
    body.replaceChildren();
  }
  view.updatePlugins = (items) => {
    const choices = items.filter((item) => !item.slot?.includes('.theme@'));
    if (!choices.some((p) => p.id === pluginId)) selectStream('');
    const options =
      '<option value="">' +
      t('宿主日志', 'Host logs') +
      '</option>' +
      choices
        .map((p) => '<option value="' + h(p.id) + '">' + h(p.name + ' · ' + p.id) + '</option>')
        .join('');
    if (options !== view.options) {
      selector.innerHTML = options;
      view.options = options;
      selector.value = pluginId;
    }
    for (const id of cleared.keys())
      if (id && !choices.some((p) => p.id === id)) cleared.delete(id);
  };
  view.updatePlugins(plugins);
  view.select = (id) => {
    selector.value = id;
    if (selector.value !== id) return;
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  };
  selector.onchange = () => {
    const changed = selector.value !== pluginId;
    selectStream(selector.value);
    view.expanded = true;
    view.render();
    if (changed && timer) poll();
    else syncPolling();
  };
  toggle.onclick = () => {
    view.expanded = !view.expanded;
    view.render();
    syncPolling();
  };
  updatePause();
  pause.onclick = () => {
    view.paused = !view.paused;
    updatePause();
    syncPolling();
  };
  root.querySelector('[data-log-clear]').onclick = () => {
    cleared.set(pluginId, cursor);
    history.length = 0; // Keep the cursor so the next poll cannot replay cleared rows.
    view.render();
  };
  for (const button of root.querySelectorAll('[data-log-level]')) {
    button.onclick = () => {
      view.level = button.dataset.logLevel;
      view.render();
    };
  }
  view.render = (added) => {
    if (!added) {
      toggle.setAttribute('aria-expanded', String(view.expanded));
      panel.hidden = !view.expanded;
      count.hidden = panel.hidden;
      root.querySelector('.pc-log-source').textContent = pluginId
        ? t('插件内部日志', 'Plugin output') + ' · ' + pluginId
        : t('宿主日志', 'Host logs');
      root.querySelector('[data-log-level=debug]').hidden = !pluginId;
      if (panel.hidden) return;
    }
    const position = body.scrollTop;
    const follow = !body.children.length || body.scrollHeight - position - body.clientHeight < 8;
    if (!added) {
      for (const button of root.querySelectorAll('[data-log-level]')) {
        button.setAttribute('aria-pressed', String(button.dataset.logLevel === view.level));
      }
      body.replaceChildren();
    } else {
      body.querySelector('.pc-empty')?.remove();
      while (body.firstElementChild && Number(body.firstElementChild.dataset.logId) < history[0].id)
        body.firstElementChild.remove();
    }
    const rows = [];
    for (const entry of added ?? history) {
      if (view.level !== 'all' && entry.level !== view.level) continue;
      const source = view.match(entry);
      if (!source) continue;
      const time = new Date(entry.time).toTimeString().slice(0, 8);
      const identity = entry.pluginId + ' · ' + entry.version;
      rows.push(
        '<div data-log-id="' +
          entry.id +
          '" data-level="' +
          h(entry.level) +
          '"><time>' +
          h(time) +
          '</time><b>' +
          h(levels[entry.level]) +
          '</b><span title="' +
          h(identity) +
          '">' +
          h(source) +
          '</span><span>' +
          h(message(entry, subscriptions)) +
          '</span></div>',
      );
    }
    if (rows.length) body.insertAdjacentHTML('beforeend', rows.join(''));
    count.textContent = String(body.childElementCount);
    if (!body.childElementCount)
      body.innerHTML =
        '<p class="pc-empty">' +
        (history.length
          ? t('没有匹配的日志', 'No matching events')
          : pluginId
            ? t('此插件暂无 console 输出', 'No console output from this plugin yet')
            : t('等待插件运行事件…', 'Waiting for plugin events…')) +
        '</p>';
    if (follow) body.scrollTop = body.scrollHeight;
    else if (!added) body.scrollTop = position;
  };
  view.render();
  syncPolling();
}
