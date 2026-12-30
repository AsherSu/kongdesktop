import { escapeHTML as escape } from './dom.js';
import { settingsGroup } from './settings-frame.js';
import { t } from './localization.js';

export function extensionSettings(state, surface) {
  const items = state.performance?.plugins?.items ?? [];
  const rows = items
    .filter((p) => p.slot?.startsWith(surface + '.'))
    .map((p) => {
      const button =
        '<button type="button" class="settings-reset-button" data-plugin-options="' +
        escape(p.id) +
        '">' +
        t('管理', 'Manage') +
        '</button>';
      return '<div class="setting-row"><label>' + escape(p.name) + '</label>' + button + '</div>';
    });
  return rows.length ? settingsGroup(rows.join(''), t('插件与主题', 'Plugins and themes')) : '';
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

const icons = {
  plugin: 'M4 4h6v6H4zM4 14h6v6H4zM14 14h6v6h-6zM17 3l4 4-4 4-4-4z',
  close: 'M6 6l12 12M18 6 6 18',
  add: 'M12 5v14M5 12h14',
  copy: 'M10 9h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2ZM15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9a1 1 0 0 0 1 1h1',
  rename: 'M15 5l4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15zM13 20h7',
  remove: 'M4 6h16M9 6V3h6v3M6 6l1 13q0 2 2 2h6q2 0 2-2l1-13M10 10v7M14 10v7',
  earlier: 'M12 20V4M5 11l7-7 7 7',
  later: 'M12 4v16m-7-7 7 7 7-7',
  reset: 'M4 5v6h6M4 11a8 8 0 1 1 2 7',
  down: 'M6 9l6 6 6-6',
};
function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[key]);
  svg.append(path);
  return svg;
}
function button(label, handler, key) {
  const node = element('button', label);
  node.type = 'button';
  node.onclick = handler;
  if (key) {
    node.dataset.optionAction = key;
    if (icons[key]) node.prepend(icon(key));
  }
  return node;
}
function dropdown(input) {
  const wrap = element('span');
  wrap.className = 'po-select';
  wrap.append(input, icon('down'));
  return wrap;
}
function fieldControl(field, value, change) {
  if (field.type === 'radio') {
    const choices = element('span');
    choices.className = 'plugin-radios';
    choices.setAttribute('role', 'radiogroup');
    choices.setAttribute('aria-label', field.label);
    for (const item of field.options) {
      const label = element('label');
      const choice = element('input');
      choice.type = 'radio';
      choice.name = 'plugin-field-' + field.key;
      choice.dataset.focusKey = choice.name + '-' + item.value;
      choice.value = item.value;
      choice.checked = item.value === value;
      choice.onchange = () => {
        if (choice.checked) change(choice.value);
      };
      label.append(choice, item.label);
      choices.append(label);
    }
    return choices;
  }
  const control = element(field.options ? 'select' : 'input');
  if (field.options) {
    for (const item of field.options) {
      const option = element('option', item.label);
      option.value = item.value;
      control.append(option);
    }
  } else {
    control.type = { boolean: 'checkbox', string: 'text' }[field.type] ?? field.type;
    for (const key of ['min', 'max', 'step', 'maxLength'])
      if (field[key] != null) control[key] = field[key];
  }
  if (field.type === 'boolean') control.checked = value;
  else control.value = value;
  control.onchange = () => {
    if (!control.reportValidity()) return;
    change(
      field.type === 'boolean'
        ? control.checked
        : ['range', 'number'].includes(field.type)
          ? control.valueAsNumber
          : control.value,
    );
  };
  return control;
}

export function showOptions(view, model, selected, send) {
  const previous = view.querySelector('.po-body');
  const scroll = previous?.scrollTop ?? 0;
  const focus = view.contains(document.activeElement)
    ? document.activeElement.dataset.focusKey
    : null;
  const slots = {
    'dock.item@1': t('Dock 功能图标', 'Dock item'),
    'island.expanded@1': t('灵动岛展开卡片', 'Expanded card'),
    'island.compact@1': t('灵动岛收起内容', 'Compact item'),
    'dock.theme@1': t('Dock 主题', 'Dock theme'),
    'island.theme@1': t('灵动岛主题', 'Island theme'),
    'island.notification@1': t('灵动岛通知', 'Island notification'),
    'performance.content@1': t('性能组件', 'Performance widget'),
  };
  const title = model.name || t('插件设置', 'Plugin settings');
  const header = element('header');
  const meta = element('div');
  const slot = model.slot ? (slots[model.slot] ?? model.slot) : t('桌面组件', 'Desktop widget');
  meta.append(
    element('h2', title),
    element(
      'small',
      [slot, model.packageVersion && 'v' + model.packageVersion].filter(Boolean).join('  ·  '),
    ),
  );
  const dismiss = () => {
    if (view.tagName === 'DIALOG') view.oncancel?.();
    view.close();
  };
  const close = button('', dismiss, 'close');
  close.setAttribute('aria-label', t('关闭', 'Close'));
  close.title = t('关闭', 'Close');
  const badge = element('span');
  badge.className = 'po-badge';
  badge.append(icon('plugin'));
  header.append(badge, meta, close);
  const body = element('div');
  body.className = 'po-body';
  const footer = element('footer');
  view.setAttribute('aria-label', title);
  view.replaceChildren(header, body, footer);
  renderOptions(view, body, footer, model, selected, send);
  footer.append(button(t('完成', 'Done'), dismiss, 'done'));
  if (previous?.dataset.instance === body.dataset.instance) body.scrollTop = scroll;
  if (focus)
    Array.from(view.querySelectorAll('[data-focus-key]'))
      .find((el) => el.dataset.focusKey === focus)
      ?.focus({ preventScroll: true });
}

function renderOptions(view, body, footer, model, selected, send) {
  let pending, preview;
  function cancel() {
    clearTimeout(pending);
    pending = null;
    if (preview) send({ ...preview, action: 'cancel' });
    preview = null;
  }
  view.oncancel = cancel;
  const warning = (text) => {
    const notice = element('p', text);
    notice.setAttribute('role', 'alert');
    body.append(notice);
  };
  if (model.failed)
    warning(
      t(
        '扩展运行失败。可停用后重新启用，或回滚到上一版。',
        'Extension failed. Disable and enable to retry, or roll back.',
      ),
    );
  if (model.error === 'slot-full') {
    warning(
      model.slot === 'island.expanded@1'
        ? t(
            '展开卡片最多 5 张。请先在灵动岛设置中移除一张卡片，再添加。',
            'The island holds five cards. Remove one in island settings first.',
          )
        : t('当前位置已满，请先移除一个实例。', 'This slot is full. Remove an instance first.'),
    );
  } else if (!model.ok)
    warning(t('保存失败或配置已更新，请重试。', 'Save failed or settings changed. Try again.'));
  if (model.slot === 'island.notification@1')
    body.append(
      element('p', t('允许在 Codex 回复时展示此通知', 'Allow this notification on Codex replies')),
    );
  const add = () => send({ action: 'add', packageVersion: model.packageVersion });
  if (model.managed && !model.instances.length) {
    body.append(
      button(model.slot ? t('启用', 'Enable') : t('添加到桌面', 'Add to desktop'), add, 'add'),
    );
    return;
  }
  if (!model.instances?.length) {
    if (model.ok)
      body.append(element('p', t('请先添加并启用一个实例。', 'Add and enable an instance first.')));
    return;
  }
  const instance = model.instances.find((i) => i.instance === selected) ?? model.instances[0];
  body.dataset.instance = instance.instanceId ?? instance.instance;
  const panel = element('div');
  panel.className = 'po-instance';
  const top = element('div');
  top.className = 'po-instance-top';
  panel.append(top);
  const picker = element('select');
  picker.setAttribute('aria-label', t('组件实例', 'Instance'));
  for (const item of model.instances) {
    const option = element(
      'option',
      (item.name || t('实例 ', 'Instance ') + item.instance) +
        (item.enabled === false ? t(' · 已停用', ' · Disabled') : '') +
        (item.failed ? t(' · 异常', ' · Error') : ''),
    );
    option.value = item.instance;
    picker.append(option);
  }
  picker.value = instance.instance;
  picker.dataset.focusKey = 'instance';
  picker.onchange = () => {
    cancel();
    showOptions(view, model, Number(picker.value), send);
  };
  if (!model.slot || model.instances.length > 1 || (model.managed && !model.single))
    top.append(dropdown(picker));
  else if (model.managed)
    top.append(element('strong', instance.name || t('插件状态', 'Plugin status')));
  if (top.childElementCount) body.append(panel);
  const submit = (action, patch = {}) => {
    const request = {
      action,
      instance: instance.instance,
      revision: instance.revision,
      packageVersion: model.packageVersion,
      ...patch,
    };
    if (instance.instanceId) request.instanceId = instance.instanceId;
    if (action === 'preview') {
      preview = request;
      pending ??= setTimeout(() => {
        pending = null;
        send(preview);
      }, 32);
    } else {
      clearTimeout(pending);
      pending = null;
      preview = null;
      send(request);
    }
  };
  renderInstanceTools({
    model,
    instance,
    panel,
    top,
    submit,
    cancel,
    add,
    warning,
    restore: () => showOptions(view, model, instance.instance, send),
  });
  if (model.managed && (!instance.enabled || !instance.values || !model.schema.groups.length))
    return;
  renderPluginFields(body, model, instance, submit, cancel);
  if (model.schema.groups.length) {
    footer.append(
      button(t('恢复默认参数', 'Restore defaults'), () => submit('reset'), 'reset'),
      element('small', t('更改自动保存', 'Changes save automatically')),
    );
  }
}

export function renderInstanceTools({
  model,
  instance,
  panel,
  top,
  submit,
  cancel,
  add,
  warning,
  restore,
}) {
  if (model.managed) {
    const tools = element('div');
    tools.className = 'instance-tools';
    const enabled = instance.enabled;
    if (instance.overflow)
      warning(
        t(
          '展开区域已满，当前卡片暂停显示。请在灵动岛设置中减少卡片。',
          'The island is full. Remove a card in island settings to show this one.',
        ),
      );
    const act = (key, label) =>
      button(
        label,
        () => {
          cancel();
          submit(key);
        },
        key,
      );
    if (instance.failed) top.append(act('retry', t('重试', 'Retry')));
    const toggle = act(
      enabled ? 'disable' : 'enable',
      enabled ? t('已启用', 'Enabled') : t('已停用', 'Disabled'),
    );
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(enabled));
    toggle.setAttribute('aria-label', t('启用实例', 'Enable instance'));
    toggle.dataset.focusKey = 'enabled';
    top.append(toggle);
    if (!model.single) {
      tools.append(
        button(
          t('新增', 'Add'),
          () => {
            cancel();
            add();
          },
          'add',
        ),
        act('copy', t('复制', 'Duplicate')),
      );
      if (enabled && model.slot) {
        tools.append(act('earlier', t('前移', 'Earlier')), act('later', t('后移', 'Later')));
      }
      tools.append(
        button(
          t('重命名', 'Rename'),
          () => {
            const name = element('input');
            name.type = 'text';
            name.maxLength = 48;
            name.value = instance.name ?? '';
            name.placeholder = t('实例名称', 'Instance name');
            name.setAttribute('aria-label', name.placeholder);
            const save = () => submit('rename', { name: name.value.trim() });
            name.onkeydown = (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                save();
              }
            };
            tools.replaceChildren(
              name,
              button(t('保存', 'Save'), save, 'save'),
              button(t('取消', 'Cancel'), restore),
            );
            name.select();
          },
          'rename',
        ),
      );
      tools.append(
        button(
          t('删除', 'Delete'),
          () => {
            cancel();
            tools.replaceChildren(
              element(
                'p',
                t(
                  '删除此实例及其参数和运行记录？插件包与其他实例将保留。',
                  'Delete this instance, its settings and state? Other instances and the package will remain.',
                ),
              ),
              button(t('取消', 'Cancel'), restore),
              button(
                t('确认删除', 'Confirm deletion'),
                () => submit('remove', { confirmed: true }),
                'confirm-remove',
              ),
            );
          },
          'remove',
        ),
      );
      panel.append(tools);
    }
    if (instance.failed)
      warning(t('实例运行异常，可重试或停用。', 'The instance failed. Retry or disable it.'));
  }
}

export function renderPluginFields(body, model, instance, submit, cancel) {
  for (const [index, group] of model.schema.groups.entries()) {
    const box = element('fieldset');
    const legend = element('legend');
    legend.append(
      element('span', group.title),
      button(t('恢复本组', 'Reset group'), () => submit('reset', { group: index }), 'reset'),
    );
    box.append(legend);
    for (const field of group.fields) {
      const row = element('div');
      row.className = 'po-field';
      row.dataset.type = field.type;
      if (field.type === 'radio') row.classList.add('plugin-radio-row');
      const label = element(field.type === 'radio' ? 'span' : 'label', field.label);
      const controls = element('div');
      controls.className = 'po-control';
      const input = fieldControl(field, instance.values[field.key], (value) =>
        submit('set', { key: field.key, value }),
      );
      if (field.type !== 'radio') {
        input.id = 'plugin-setting-' + field.key;
        input.dataset.focusKey = input.id;
        label.htmlFor = input.id;
      }
      if (field.type === 'string') {
        const hint = field.label.match(/^(.+)（(留空[^）]+)）$/);
        if (hint) {
          label.textContent = hint[1];
          input.placeholder = hint[2];
          input.setAttribute('aria-label', field.label);
        }
      }
      controls.append(field.type === 'select' ? dropdown(input) : input);
      if (field.type === 'range') {
        const output = element('output', input.value);
        const sync = () => {
          output.textContent = input.value;
          const percent = (100 * (input.valueAsNumber - field.min)) / (field.max - field.min || 1);
          input.style.setProperty('--po-fill', percent + '%');
        };
        sync();
        input.oninput = () => {
          sync();
          submit('preview', { key: field.key, value: input.valueAsNumber });
        };
        input.onpointercancel = () => {
          cancel();
          input.value = instance.values[field.key];
          sync();
        };
        controls.append(output);
      } else if (field.type === 'color') {
        const output = element('output', input.value.toUpperCase());
        input.oninput = () => {
          output.textContent = input.value.toUpperCase();
        };
        controls.prepend(output);
      }
      const restore = button('', () => submit('reset', { key: field.key }), 'reset');
      restore.dataset.focusKey = 'reset-' + field.key;
      restore.className = 'po-reset';
      if (instance.values[field.key] === field.default) restore.classList.add('po-default');
      restore.title = t('恢复默认值', 'Reset') + ' · ' + field.label;
      restore.setAttribute('aria-label', restore.title);
      row.append(label, controls, restore);
      box.append(row);
    }
    body.append(box);
  }
}

const webview = globalThis.chrome?.webview;
if (webview && typeof document !== 'undefined') {
  let view, id, selected, model, pendingEdit;
  function send(request) {
    selected = request.instance ?? selected;
    if (!['preview', 'cancel'].includes(request.action))
      pendingEdit = request.action === 'set' ? request : null;
    webview.postMessage({ version: 1, scope: 'plugin-options', id, ...request });
  }
  document.addEventListener('click', (event) => {
    const target = event.target.closest?.('[data-plugin-options]');
    if (!target) return;
    view?.oncancel?.();
    id = target.dataset.pluginOptions;
    selected = Number(target.dataset.instance) || undefined;
    view?.remove();
    view = element('dialog');
    view.className = 'plugin-options';
    view.onclose = (event) => event.target.remove();
    document.body.append(view);
    send({ action: 'get' });
  });
  webview.addEventListener('message', ({ data }) => {
    if (
      !view?.isConnected ||
      (!view.open && view.childElementCount) ||
      data?.type !== 'plugin-options' ||
      (data.id && data.id !== id)
    )
      return;
    // A text field commits on blur, before the next button receives its click.
    // Keep controls mounted when the host simply acknowledges that edit.
    const edit = pendingEdit;
    pendingEdit = null;
    if (edit && data.ok && model?.ok && model.packageVersion === data.packageVersion) {
      const matches = (item) =>
        item.instance === edit.instance && item.instanceId === edit.instanceId;
      const current = model.instances.find(matches);
      const saved = data.instances?.find(matches);
      if (current && saved?.values?.[edit.key] === edit.value) {
        Object.assign(current, saved);
        const field = model.schema.groups.flatMap((g) => g.fields).find((f) => f.key === edit.key);
        const row = view.querySelector('[data-focus-key="reset-' + edit.key + '"]');
        row?.classList.toggle('po-default', field?.default === edit.value);
        return;
      }
    }
    model = data;
    selected = data.selected ?? selected;
    showOptions(view, data, selected, send);
    if (!view.open) view.showModal();
  });
}
